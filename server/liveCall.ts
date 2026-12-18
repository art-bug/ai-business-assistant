import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import WebSocket, { WebSocketServer } from 'ws';
import {
  DEFAULT_CALL_MODEL,
  detectApiProvider,
  normalizeCallModelId,
} from '../src/models.ts';
import type { CallModelId } from '../src/types.ts';
import {
  createOpenAiClient,
  DEFAULT_OPENAI_BASE_URL,
  validateOpenAiBaseUrl,
} from './integrations.ts';
import { roundDurationSec } from './pricing.ts';
import { store } from './storage.ts';

const GEMINI_LIVE_ENV_KEY = process.env.GEMINI_API_KEY?.trim() || '';

function normalizeGoogleLiveBaseUrl(baseUrl?: string): string | undefined {
  const clean = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!clean || clean === DEFAULT_OPENAI_BASE_URL) return undefined;
  if (/^https:\/\/generativelanguage\.googleapis\.com/i.test(clean)) {
    return undefined;
  }
  return clean.replace(/\/v1(?:beta)?\/openai$/i, '');
}

function buildGeminiLiveClient(
  apiKeyOverride?: string,
  baseUrlOverride?: string,
): { client: GoogleGenAI; effectiveBaseUrl: string } | null {
  const mode = store.getCallEndpointMode('gemini-4-live');
  const generalKey = store.getOpenAiKey().trim();
  const generalBaseUrl = store.getOpenAiBaseUrl().trim();
  const generalProvider = detectApiProvider(generalBaseUrl);

  const dedicatedKey = (
    apiKeyOverride || store.getDedicatedCallApiKey('gemini-4-live')
  ).trim();
  const dedicatedBaseUrl =
    typeof baseUrlOverride === 'string'
      ? baseUrlOverride.trim()
      : store.getDedicatedCallBaseUrl('gemini-4-live').trim();

  let apiKeyToUse = '';
  let customHttpBaseUrl: string | undefined;

  if (mode === 'default' && !apiKeyOverride && typeof baseUrlOverride !== 'string') {
    if (generalProvider === 'google' && generalKey) {
      apiKeyToUse = generalKey;
      customHttpBaseUrl = normalizeGoogleLiveBaseUrl(generalBaseUrl);
    } else if (GEMINI_LIVE_ENV_KEY) {
      apiKeyToUse = GEMINI_LIVE_ENV_KEY;
      customHttpBaseUrl = undefined;
    } else if (generalKey && generalProvider === 'custom') {
      apiKeyToUse = generalKey;
      customHttpBaseUrl = normalizeGoogleLiveBaseUrl(generalBaseUrl);
    }
  } else if (mode === 'provider') {
    customHttpBaseUrl = undefined;
    apiKeyToUse = dedicatedKey;
  } else {
    const effectiveBaseUrl = dedicatedBaseUrl
      ? validateOpenAiBaseUrl(dedicatedBaseUrl)
      : '';
    if (dedicatedKey && effectiveBaseUrl) {
      apiKeyToUse = dedicatedKey;
      customHttpBaseUrl = normalizeGoogleLiveBaseUrl(effectiveBaseUrl);
    }
  }

  if (!apiKeyToUse) return null;

  const httpOptions: { baseUrl?: string; headers: Record<string, string> } = {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  };
  if (customHttpBaseUrl) {
    httpOptions.baseUrl = customHttpBaseUrl;
  }

  return {
    client: new GoogleGenAI({
      apiKey: apiKeyToUse,
      apiVersion: 'v1beta',
      httpOptions,
    }),
    effectiveBaseUrl: customHttpBaseUrl || 'https://generativelanguage.googleapis.com',
  };
}

function resolveUpstreamGptLiveModel(): string {
  const available = store.getDb().settings.openaiAvailableModels || [];
  if (available.includes('gpt-live-1.1')) return 'gpt-live-1.1';
  if (available.includes('gpt-realtime-2.1')) return 'gpt-realtime-2.1';
  if (available.includes('gpt-live-1')) return 'gpt-live-1';
  if (available.includes('gpt-live')) return 'gpt-live';
  return 'gpt-live-1.1';
}

export async function verifyCallConnection(params?: {
  callModelOverride?: unknown;
  apiKeyOverride?: string;
  baseUrlOverride?: string;
}): Promise<{ ok: boolean; message: string; durationSec: number }> {
  const started = Date.now();
  const callModel: CallModelId =
    normalizeCallModelId(params?.callModelOverride) ||
    normalizeCallModelId(store.getDb().settings.callModel) ||
    DEFAULT_CALL_MODEL;

  const callMode = store.getCallEndpointMode(callModel);
  const rawBaseOverride = params?.baseUrlOverride;
  let effectiveBaseUrl = store.getCallBaseUrl(callModel).trim();
  if (typeof rawBaseOverride === 'string' && rawBaseOverride.trim()) {
    effectiveBaseUrl = validateOpenAiBaseUrl(rawBaseOverride);
  }
  const effectiveKey = (
    params?.apiKeyOverride?.trim() || store.getCallApiKey(callModel)
  ).trim();

  if (callModel === 'gpt-live-1.1') {
    if (callMode === 'custom' && !effectiveBaseUrl) {
      return {
        ok: false,
        message: 'Укажите кастомный Base URL для модели звонка',
        durationSec: 0,
      };
    }
    if (!effectiveKey) {
      return {
        ok: false,
        message:
          callMode === 'default'
            ? 'Задайте общий API-токен в блоке «Доступы»'
            : 'Укажите отдельный токен для звонка (общий токен в этом режиме не используется)',
        durationSec: 0,
      };
    }
    const client = createOpenAiClient(effectiveKey, effectiveBaseUrl);
    const candidates = ['gpt-live-1.1', 'gpt-realtime-2.1', 'gpt-live-1', 'gpt-live'];
    let verifiedModel = '';
    try {
      let lastLookupErr: unknown = null;
      for (const candidate of candidates) {
        try {
          await client.models.retrieve(candidate);
          verifiedModel = candidate;
          lastLookupErr = null;
          break;
        } catch (err) {
          lastLookupErr = err;
          const status = (err as { status?: number })?.status;
          if (status !== 400 && status !== 404) {
            throw err;
          }
        }
      }

      if (!verifiedModel) {
        const list = await client.models.list();
        const matched = list.data.find((m) =>
          /(gpt-live|gpt-realtime)/i.test(m.id),
        );
        verifiedModel = matched?.id || candidates[0];
        if (!list.data.length && lastLookupErr) {
          throw lastLookupErr;
        }
      }

      const durationSec = roundDurationSec(Date.now() - started);
      store.addLog({
        module: 'settings',
        actionType: 'Проверка модели звонка (GPT Live 1.1)',
        decisionSummary: `Подключение подтверждено (${verifiedModel}, ${effectiveBaseUrl})`,
        reasoningSummary: `Проверен доступ к голосовой модели ${verifiedModel} по адресу ${effectiveBaseUrl}.`,
        toolsCalledRu: ['Проверка доступа звонка'],
        status: 'success',
        model: verifiedModel,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec,
        costUsd: 0,
      });
      return {
        ok: true,
        message: `Подключение подтверждено (${effectiveBaseUrl}), доступна модель ${verifiedModel}`,
        durationSec,
      };
    } catch (err) {
      const durationSec = roundDurationSec(Date.now() - started);
      const errMsg = err instanceof Error ? err.message : String(err);
      store.addLog({
        module: 'settings',
        actionType: 'Проверка модели звонка (GPT Live 1.1)',
        decisionSummary: `Ошибка проверки звонка (${effectiveBaseUrl})`,
        reasoningSummary: errMsg,
        toolsCalledRu: ['Проверка доступа звонка'],
        status: 'error',
        model: 'gpt-live-1.1',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec,
        costUsd: 0,
      });
      return { ok: false, message: errMsg, durationSec };
    }
  }

  // gemini-4-live verification
  const geminiResolved = buildGeminiLiveClient(
    params?.apiKeyOverride,
    params?.baseUrlOverride,
  );
  if (!geminiResolved) {
    return {
      ok: false,
      message:
        callMode === 'default'
          ? 'Задайте Google API-ключ в общих настройках или GEMINI_API_KEY на сервере'
          : callMode === 'custom' && !effectiveBaseUrl
            ? 'Укажите кастомный Base URL и отдельный токен для звонка'
            : 'Укажите отдельный токен для модели звонка (общий токен в этом режиме не используется)',
      durationSec: 0,
    };
  }

  try {
    try {
      await geminiResolved.client.models.get({ model: 'gemini-4-live' });
    } catch (firstErr) {
      const status = (firstErr as { status?: number })?.status;
      if (status !== 400 && status !== 404) {
        throw firstErr;
      }
      if (
        detectApiProvider(effectiveBaseUrl) !== 'google' &&
        effectiveBaseUrl !== DEFAULT_OPENAI_BASE_URL &&
        effectiveKey
      ) {
        const oaClient = createOpenAiClient(effectiveKey, effectiveBaseUrl);
        await oaClient.models.list();
      } else {
        await geminiResolved.client.models.list({ config: { pageSize: 5 } });
      }
    }

    const durationSec = roundDurationSec(Date.now() - started);
    store.addLog({
      module: 'settings',
      actionType: 'Проверка модели звонка (Gemini 4 Live)',
      decisionSummary: `Подключение Gemini 4 Live подтверждено (${geminiResolved.effectiveBaseUrl})`,
      reasoningSummary: `Проверен доступ к Gemini Live API по адресу ${geminiResolved.effectiveBaseUrl}.`,
      toolsCalledRu: ['Проверка доступа звонка'],
      status: 'success',
      model: 'gemini-4-live',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec,
      costUsd: 0,
    });
    return {
      ok: true,
      message: `Подключение Gemini 4 Live подтверждено (${geminiResolved.effectiveBaseUrl})`,
      durationSec,
    };
  } catch (err) {
    const durationSec = roundDurationSec(Date.now() - started);
    const errMsg = err instanceof Error ? err.message : String(err);
    store.addLog({
      module: 'settings',
      actionType: 'Проверка модели звонка (Gemini 4 Live)',
      decisionSummary: `Ошибка проверки Gemini 4 Live (${geminiResolved.effectiveBaseUrl})`,
      reasoningSummary: errMsg,
      toolsCalledRu: ['Проверка доступа звонка'],
      status: 'error',
      model: 'gemini-4-live',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec,
      costUsd: 0,
    });
    return { ok: false, message: errMsg, durationSec };
  }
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
    const callModel: CallModelId =
      normalizeCallModelId(queryModel) ||
      normalizeCallModelId(settingsCallModel) ||
      DEFAULT_CALL_MODEL;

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
      const callMode = store.getCallEndpointMode('gemini-4-live');
      const geminiResolved = buildGeminiLiveClient();
      const client = geminiResolved?.client || null;
      if (!client) {
        sendJson({
          type: 'error',
          message:
            callMode === 'default'
              ? language === 'en'
                ? 'Gemini Live API key is not configured (set GEMINI_API_KEY or select Google provider with key in Settings).'
                : 'Ключ Gemini Live API не настроен (задайте GEMINI_API_KEY на сервере или выберите Google с ключом в Настройках).'
              : language === 'en'
                ? 'A dedicated token is required for this Call Model mode (the shared token is not used).'
                : 'Укажите отдельный токен для модели звонка (общий токен в этом режиме не используется).',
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

    // GPT Live 1.1 path
    const callMode = store.getCallEndpointMode('gpt-live-1.1');
    const callApiKey = store.getCallApiKey('gpt-live-1.1').trim();
    const callBaseUrl = store.getCallBaseUrl('gpt-live-1.1').trim();
    if (!callApiKey || (callMode === 'custom' && !callBaseUrl)) {
      sendJson({
        type: 'error',
        message:
          callMode === 'default'
            ? language === 'en'
              ? 'API key is not configured for GPT Live 1.1 (configure in Settings -> Access credentials).'
              : 'Задайте общий API-токен в разделе «Настройки -> Доступы» для звонков через GPT Live 1.1.'
            : language === 'en'
              ? 'A dedicated token is required for GPT Live 1.1 in this connection mode (shared token is not used).'
              : 'Укажите отдельный токен в разделе «Настройки -> Модель для звонка» (общий токен в этом режиме не используется).',
      });
      safeCloseClient(1008, 'Missing Call API key');
      return;
    }

    const upstreamGptModel = resolveUpstreamGptLiveModel();
    const upstreamUrl = buildOpenAiRealtimeWsUrl(callBaseUrl, upstreamGptModel);
    let closed = false;
    const upstreamWs = new WebSocket(upstreamUrl, {
      headers: {
        Authorization: `Bearer ${callApiKey}`,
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
      sendJson({ type: 'ready', model: upstreamGptModel });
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
            message: ev.error?.message || 'Ошибка GPT Live 1.1',
          });
        }
      } catch {
        // ignore unparseable event
      }
    });

    upstreamWs.on('error', (err) => {
      sendJson({
        type: 'error',
        message: err instanceof Error ? err.message : 'Ошибка подключения к GPT Live 1.1',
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
        actionType: 'Голосовой звонок (GPT Live 1.1)',
        decisionSummary: `Голосовой сеанс завершён (${durationSec} с)`,
        reasoningSummary: `Двусторонний голосовой поток через ${upstreamGptModel} (${callBaseUrl}).`,
        toolsCalledRu: ['Голосовой звонок (GPT Live 1.1)'],
        status: 'success',
        model: upstreamGptModel,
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
