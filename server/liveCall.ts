import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import WebSocket, { WebSocketServer } from 'ws';
import { DEFAULT_CALL_MODEL, detectApiProvider, isCallModelId } from '../src/models.ts';
import type { CallModelId } from '../src/types.ts';
import { roundDurationSec } from './pricing.ts';
import { store } from './storage.ts';

const GEMINI_LIVE_ENV_KEY = process.env.GEMINI_API_KEY?.trim() || '';

// Module-scope Google GenAI Live client with v1beta (required for BidiGenerateContent)
export const liveAi = GEMINI_LIVE_ENV_KEY
  ? new GoogleGenAI({
      apiKey: GEMINI_LIVE_ENV_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

function getGeminiLiveClient(): GoogleGenAI | null {
  if (liveAi) return liveAi;
  const provider = detectApiProvider(store.getOpenAiBaseUrl());
  const configuredKey = store.getOpenAiKey().trim();
  if (provider === 'google' && configuredKey) {
    return new GoogleGenAI({
      apiKey: configuredKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return null;
}

function upsamplePcm16From16kTo24kBase64(base64Pcm16: string): string {
  const inBuf = Buffer.from(base64Pcm16, 'base64');
  const inSamples = Math.floor(inBuf.length / 2);
  if (inSamples === 0) return base64Pcm16;
  const outSamples = Math.floor((inSamples * 3) / 2);
  const outBuf = Buffer.allocUnsafe(outSamples * 2);

  for (let i = 0; i < outSamples; i++) {
    const srcPos = (i * 2) / 3;
    const idx0 = Math.min(Math.floor(srcPos), inSamples - 1);
    const idx1 = Math.min(idx0 + 1, inSamples - 1);
    const frac = srcPos - idx0;
    const s0 = inBuf.readInt16LE(idx0 * 2);
    const s1 = inBuf.readInt16LE(idx1 * 2);
    const interpolated = Math.max(-32768, Math.min(32767, Math.round(s0 + (s1 - s0) * frac)));
    outBuf.writeInt16LE(interpolated, i * 2);
  }
  return outBuf.toString('base64');
}

function buildLiveSystemInstruction(language: 'ru' | 'en'): string {
  return language === 'en'
    ? 'You are FocusDesk, a concise, helpful real-time AI business assistant. Speak naturally, clearly, and stay focused on tasks, calendar, meetings, documents, and team workflows.'
    : 'Ты — FocusDesk, лаконичный и полезный голосовой AI бизнес-ассистент. Отвечай естественно, чётко и по делу на языке собеседника (помогай с задачами, календарём, встречами и документами).';
}

function buildOpenAiRealtimeWsUrl(baseUrl: string, model: string): string {
  const clean = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const wsBase = clean.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  return `${wsBase}/realtime?model=${encodeURIComponent(model)}`;
}

export function attachLiveCallWebSocket(
  httpServer: {
    on: (
      event: 'upgrade',
      listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void,
    ) => unknown;
  },
): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url || '';
    let pathname = reqUrl;
    try {
      pathname = new URL(reqUrl, 'http://localhost').pathname;
    } catch {
      pathname = reqUrl.split('?')[0];
    }
    if (pathname !== '/api/call/live') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (clientWs, req) => {
    const startedAt = Date.now();
    let reqUrlObj: URL;
    try {
      reqUrlObj = new URL(req.url || '/api/call/live', 'http://localhost');
    } catch {
      reqUrlObj = new URL('http://localhost/api/call/live');
    }
    const queryModel = reqUrlObj.searchParams.get('model');
    const language = reqUrlObj.searchParams.get('lang') === 'en' ? 'en' : 'ru';
    const settingsCallModel = store.getDb().settings.callModel;
    const callModel: CallModelId = isCallModelId(queryModel)
      ? queryModel
      : isCallModelId(settingsCallModel)
        ? settingsCallModel
        : DEFAULT_CALL_MODEL;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const safeCloseClient = (code = 1000, reason = '') => {
      if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
        clientWs.close(code, reason);
      }
    };

    if (callModel === 'gemini-4-live') {
      const client = getGeminiLiveClient();
      if (!client) {
        sendJson({
          type: 'error',
          message:
            language === 'en'
              ? 'Gemini Live API key is not configured (set GEMINI_API_KEY or select Google provider with key in Settings).'
              : 'Ключ Gemini Live API не настроен (задайте GEMINI_API_KEY на сервере или выберите Google с ключом в Настройках).',
        });
        safeCloseClient(1008, 'Missing Gemini Live API key');
        return;
      }

      let closed = false;
      let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;

      try {
        session = await client.live.connect({
          model: 'gemini-4-live',
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Zephyr' },
              },
            },
            systemInstruction: buildLiveSystemInstruction(language),
          },
          callbacks: {
            onopen: () => {
              sendJson({ type: 'ready', model: 'gemini-4-live' });
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed) return;
              const sc = message.serverContent;
              if (sc?.inputTranscription?.text) {
                sendJson({ inputTranscript: sc.inputTranscription.text });
              }
              if (sc?.outputTranscription?.text) {
                sendJson({ outputTranscript: sc.outputTranscription.text });
              }
              for (const part of sc?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson({ audio: part.inlineData.data });
                }
              }
              if (sc?.interrupted) {
                sendJson({ interrupted: true });
              }
            },
            onerror: (errEv) => {
              const msg =
                errEv && typeof errEv === 'object' && 'message' in errEv
                  ? String((errEv as { message?: unknown }).message)
                  : 'Ошибка соединения Gemini 4 Live';
              sendJson({ type: 'error', message: msg });
            },
            onclose: () => {
              if (!closed) {
                closed = true;
                safeCloseClient(1000, 'Upstream closed');
              }
            },
          },
        });

        sendJson({ type: 'ready', model: 'gemini-4-live' });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendJson({ type: 'error', message: msg });
        store.addLog({
          module: 'chat',
          actionType: 'Ошибка звонка (Gemini 4 Live)',
          decisionSummary: 'Не удалось установить голосовой звонок',
          reasoningSummary: msg,
          toolsCalledRu: ['Голосовой звонок (Gemini 4 Live)'],
          status: 'error',
          model: 'gemini-4-live',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          durationSec: roundDurationSec(Date.now() - startedAt),
          costUsd: 0,
        });
        safeCloseClient(1011, 'Connect failed');
        return;
      }

      clientWs.on('message', (raw) => {
        if (closed || !session) return;
        try {
          const parsed = JSON.parse(raw.toString()) as { audio?: string; text?: string };
          if (parsed.audio) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (parsed.text) {
            session.sendRealtimeInput({ text: parsed.text });
          }
        } catch {
          // ignore malformed frames
        }
      });

      clientWs.on('close', () => {
        if (!closed) {
          closed = true;
        }
        try {
          session?.close();
        } catch {
          // ignore close error
        }
        const durationSec = roundDurationSec(Date.now() - startedAt);
        store.addLog({
          module: 'chat',
          actionType: 'Голосовой звонок (Gemini 4 Live)',
          decisionSummary: `Голосовой сеанс завершён (${durationSec} с)`,
          reasoningSummary: 'Двусторонний голосовой поток через Gemini 4 Live.',
          toolsCalledRu: ['Голосовой звонок (Gemini 4 Live)'],
          status: 'success',
          model: 'gemini-4-live',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          durationSec,
          costUsd: 0,
        });
      });
      return;
    }

    // GPT Realtime 1.5 path
    const openAiKey = store.getOpenAiKey().trim();
    if (!openAiKey) {
      sendJson({
        type: 'error',
        message:
          language === 'en'
            ? 'API key is not configured in Settings -> Access for GPT Realtime 1.5.'
            : 'Укажите API-ключ в разделе «Настройки -> Доступы» для звонков через GPT Realtime 1.5.',
      });
      safeCloseClient(1008, 'Missing OpenAI API key');
      return;
    }

    const upstreamUrl = buildOpenAiRealtimeWsUrl(store.getOpenAiBaseUrl(), 'gpt-realtime-1.5');
    let closed = false;
    const upstreamWs = new WebSocket(upstreamUrl, {
      headers: {
        Authorization: `Bearer ${openAiKey}`,
        'OpenAI-Beta': 'realtime=v1',
      },
    });

    upstreamWs.on('open', () => {
      if (closed) return;
      upstreamWs.send(
        JSON.stringify({
          type: 'session.update',
          session: {
            modalities: ['audio', 'text'],
            instructions: buildLiveSystemInstruction(language),
            input_audio_format: 'pcm16',
            output_audio_format: 'pcm16',
            turn_detection: { type: 'server_vad' },
          },
        }),
      );
      sendJson({ type: 'ready', model: 'gpt-realtime-1.5' });
    });

    upstreamWs.on('message', (data) => {
      if (closed) return;
      try {
        const ev = JSON.parse(data.toString()) as {
          type?: string;
          delta?: string;
          transcript?: string;
          error?: { message?: string };
        };
        if (ev.type === 'response.audio.delta' && ev.delta) {
          sendJson({ audio: ev.delta });
        } else if (ev.type === 'response.audio_transcript.delta' && ev.delta) {
          sendJson({ outputTranscript: ev.delta });
        } else if (
          ev.type === 'conversation.item.input_audio_transcription.completed' &&
          ev.transcript
        ) {
          sendJson({ inputTranscript: ev.transcript });
        } else if (ev.type === 'input_audio_buffer.speech_started') {
          sendJson({ interrupted: true });
        } else if (ev.type === 'error') {
          sendJson({
            type: 'error',
            message: ev.error?.message || 'Ошибка GPT Realtime 1.5',
          });
        }
      } catch {
        // ignore unparseable event
      }
    });

    upstreamWs.on('error', (err) => {
      sendJson({
        type: 'error',
        message: err instanceof Error ? err.message : 'Ошибка подключения к GPT Realtime 1.5',
      });
    });

    upstreamWs.on('close', () => {
      if (!closed) {
        closed = true;
        safeCloseClient(1000, 'Upstream closed');
      }
    });

    clientWs.on('message', (raw) => {
      if (closed || upstreamWs.readyState !== WebSocket.OPEN) return;
      try {
        const parsed = JSON.parse(raw.toString()) as { audio?: string; text?: string };
        if (parsed.audio) {
          upstreamWs.send(
            JSON.stringify({
              type: 'input_audio_buffer.append',
              audio: upsamplePcm16From16kTo24kBase64(parsed.audio),
            }),
          );
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      if (!closed) {
        closed = true;
      }
      try {
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.close();
        }
      } catch {
        // ignore close error
      }
      const durationSec = roundDurationSec(Date.now() - startedAt);
      store.addLog({
        module: 'chat',
        actionType: 'Голосовой звонок (GPT Realtime 1.5)',
        decisionSummary: `Голосовой сеанс завершён (${durationSec} с)`,
        reasoningSummary: 'Двусторонний голосовой поток через GPT Realtime 1.5.',
        toolsCalledRu: ['Голосовой звонок (GPT Realtime 1.5)'],
        status: 'success',
        model: 'gpt-realtime-1.5',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec,
        costUsd: 0,
      });
    });
  });

  return wss;
}
