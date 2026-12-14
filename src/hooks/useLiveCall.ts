import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallModelId, Language } from '../types';

export type LiveCallState = 'idle' | 'connecting' | 'active';

function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(len / 2);
  const view = new DataView(bytes.buffer);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

export function useLiveCall(params: { callModel: CallModelId; language: Language }) {
  const { callModel, language } = params;
  const [callState, setCallState] = useState<LiveCallState>('idle');
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [callError, setCallError] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const timerRef = useRef<number | null>(null);
  const callActiveRef = useRef(false);

  const stopScheduledAudio = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const cleanupCall = useCallback(() => {
    callActiveRef.current = false;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    stopScheduledAudio();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }

    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }

    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }

    setCallState('idle');
    setCallDurationSec(0);
  }, [stopScheduledAudio]);

  const schedulePlaybackChunk = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    const samples = pcm16Base64ToFloat32(base64Audio);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
    };
    source.start(startAt);
  }, []);

  const startCall = useCallback(async () => {
    if (callActiveRef.current) return;
    setCallError('');
    setCallDurationSec(0);
    setCallState('connecting');
    callActiveRef.current = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!callActiveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;

      if (inputCtx.state === 'suspended') await inputCtx.resume();
      if (outputCtx.state === 'suspended') await outputCtx.resume();

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/call/live?model=${encodeURIComponent(callModel)}&lang=${encodeURIComponent(language)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      // Mute self-monitoring through zero-gain sink so onaudioprocess fires cleanly
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      processor.onaudioprocess = (ev) => {
        if (!callActiveRef.current) return;
        const activeWs = wsRef.current;
        if (!activeWs || activeWs.readyState !== WebSocket.OPEN) return;
        const channel = ev.inputBuffer.getChannelData(0);
        const base64 = float32ToPcm16Base64(channel);
        activeWs.send(JSON.stringify({ audio: base64 }));
      };

      ws.onopen = () => {
        if (!callActiveRef.current) return;
        setCallState('active');
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
        }
        timerRef.current = window.setInterval(() => {
          setCallDurationSec((s) => s + 1);
        }, 1000);
      };

      ws.onmessage = (event) => {
        if (!callActiveRef.current) return;
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            audio?: string;
            interrupted?: boolean;
            message?: string;
          };
          if (msg.audio) {
            schedulePlaybackChunk(msg.audio);
          } else if (msg.interrupted) {
            stopScheduledAudio();
          } else if (msg.type === 'error' && msg.message) {
            setCallError(msg.message);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        if (callActiveRef.current) {
          setCallError(
            language === 'ru'
              ? 'Не удалось установить голосовой звонок с сервером'
              : 'Failed to establish voice call connection',
          );
        }
      };

      ws.onclose = () => {
        cleanupCall();
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? language === 'ru'
            ? 'Нет доступа к микрофону в браузере'
            : 'Microphone permission denied'
          : err instanceof Error
            ? err.message
            : language === 'ru'
              ? 'Не удалось начать звонок'
              : 'Failed to start call';
      setCallError(msg);
      cleanupCall();
    }
  }, [callModel, language, cleanupCall, schedulePlaybackChunk, stopScheduledAudio]);

  const toggleCall = useCallback(() => {
    if (callState === 'idle') {
      void startCall();
    } else {
      cleanupCall();
    }
  }, [callState, startCall, cleanupCall]);

  useEffect(() => {
    return () => {
      cleanupCall();
    };
  }, [cleanupCall]);

  return {
    callState,
    callDurationSec,
    callError,
    clearCallError: () => setCallError(''),
    toggleCall,
    endCall: cleanupCall,
  };
}
