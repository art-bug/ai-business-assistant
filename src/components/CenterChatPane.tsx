import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mic,
  Send,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatRub, formatSec, I18N } from '../i18n';
import type {
  ChatMessage,
  ChatSession,
  InteractiveFormSpec,
  Language,
} from '../types';

interface CenterChatPaneProps {
  language: Language;
  widthPercent: number;
  chat: ChatSession | undefined;
  messages: ChatMessage[];
  sending: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onSubmitForm: (
    formId: string,
    action: 'submit' | 'cancel',
    values?: Record<string, string | number | boolean>,
  ) => Promise<void>;
}

function AgentFormWidget({
  form,
  onSubmit,
}: {
  form: InteractiveFormSpec;
  onSubmit: (
    action: 'submit' | 'cancel',
    values?: Record<string, string | number | boolean>,
  ) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string | number | boolean>>(() => {
    const init: Record<string, string | number | boolean> = {};
    for (const f of form.fields) {
      if (f.defaultValue !== undefined) {
        init[f.name] = f.defaultValue;
      } else if (f.type === 'checkbox') {
        init[f.name] = false;
      } else if (f.type === 'slider') {
        init[f.name] = f.min ?? 1;
      } else if (f.type === 'select' && f.options?.[0]) {
        init[f.name] = f.options[0].value;
      } else {
        init[f.name] = '';
      }
    }
    return init;
  });
  const [busy, setBusy] = useState(false);

  if (form.submitted) {
    return (
      <div className="mt-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
        <Check className="w-3.5 h-3.5 shrink-0" />
        <span>Подтверждено: {form.title}</span>
      </div>
    );
  }

  if (form.cancelled) {
    return (
      <div className="mt-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 p-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
        <X className="w-3.5 h-3.5 shrink-0" />
        <span>Отменено: {form.title}</span>
      </div>
    );
  }

  const handleAction = async (action: 'submit' | 'cancel') => {
    setBusy(true);
    try {
      await onSubmit(action, values);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/40 dark:bg-slate-800/90 p-3 space-y-2.5">
      <div>
        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          {form.title}
        </div>
        {form.description && (
          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
            {form.description}
          </p>
        )}
      </div>

      <div className="space-y-2">
        {form.fields.map((field) => {
          const val = values[field.name];
          return (
            <div key={field.name} className="space-y-1">
              {field.type !== 'checkbox' && (
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {field.label}
                </label>
              )}

              {field.type === 'text' && (
                <input
                  type="text"
                  value={String(val ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                />
              )}

              {field.type === 'textarea' && (
                <textarea
                  rows={3}
                  value={String(val ?? '')}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 resize-y"
                />
              )}

              {field.type === 'select' && (
                <select
                  value={String(val ?? '')}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                >
                  {(field.options || []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              {(field.type === 'date' || field.type === 'datetime') && (
                <input
                  type={field.type === 'datetime' ? 'datetime-local' : 'date'}
                  value={String(val ?? '')}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                />
              )}

              {field.type === 'slider' && (
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={field.min ?? 1}
                    max={field.max ?? 10}
                    step={field.step ?? 1}
                    value={Number(val ?? field.min ?? 1)}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.name]: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-blue-600"
                  />
                  <span className="font-mono text-xs text-slate-700 dark:text-slate-300 w-8 text-right">
                    {String(val ?? field.min ?? 1)}
                  </span>
                </div>
              )}

              {field.type === 'checkbox' && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) =>
                      setValues((prev) => ({
                        ...prev,
                        [field.name]: e.target.checked,
                      }))
                    }
                    className="rounded border-slate-300 accent-blue-600"
                  />
                  <span>{field.label}</span>
                </label>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          disabled={busy}
          onClick={() => handleAction('submit')}
          className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium transition-colors cursor-pointer"
        >
          {busy ? '...' : form.submitLabel}
        </button>
        {form.cancelLabel && (
          <button
            type="button"
            disabled={busy}
            onClick={() => handleAction('cancel')}
            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs transition-colors cursor-pointer"
          >
            {form.cancelLabel}
          </button>
        )}
      </div>
    </div>
  );
}

export function CenterChatPane({
  language,
  widthPercent,
  chat,
  messages,
  sending,
  onSendMessage,
  onSubmitForm,
}: CenterChatPaneProps) {
  const t = I18N[language];
  const [input, setInput] = useState('');
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const autoSendAfterStopRef = useRef(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, chat?.id]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, []);

  const uploadAndTranscribe = async (blob: Blob, shouldAutoSend: boolean) => {
    setTranscribing(true);
    setVoiceError(null);
    try {
      const formData = new FormData();
      formData.append('audio', blob, 'dictation.webm');
      const res = await fetch('/api/voice/transcribe', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Ошибка расшифровки аудио');
      }
      const text = (data.text || '').trim();
      if (!text) {
        setVoiceError(
          language === 'ru' ? 'Речь не распознана' : 'No speech detected',
        );
        return;
      }
      if (shouldAutoSend) {
        const combined = input.trim() ? `${input.trim()} ${text}` : text;
        setInput('');
        await onSendMessage(combined);
      } else {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
        textareaRef.current?.focus();
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : String(err));
    } finally {
      setTranscribing(false);
    }
  };

  const startRecording = async () => {
    setVoiceError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      autoSendAfterStopRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (timerRef.current) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        setRecording(false);
        setRecordingSec(0);

        const blob = new Blob(chunksRef.current, { type: mimeType });
        const sendNow = autoSendAfterStopRef.current;
        autoSendAfterStopRef.current = false;
        if (blob.size > 0) {
          await uploadAndTranscribe(blob, sendNow);
        }
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setRecording(true);
      setRecordingSec(0);
      timerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setVoiceError(
        language === 'ru'
          ? 'Нет доступа к микрофону в браузере'
          : 'Microphone permission denied',
      );
    }
  };

  const stopRecording = (sendImmediately = false) => {
    autoSendAfterStopRef.current = sendImmediately;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSendClick = async () => {
    if (recording) {
      stopRecording(true);
      return;
    }
    const text = input.trim();
    if (!text || sending || transcribing) return;
    setInput('');
    await onSendMessage(text);
  };

  return (
    <section
      style={{ width: `${widthPercent}%` }}
      className="h-full shrink-0 flex flex-col bg-slate-50 dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Chat Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
            {chat?.title || 'Чат'}
          </h3>
        </div>
        <span className="text-[11px] text-slate-400 font-mono shrink-0">
          {messages.length}
        </span>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 && (
          <div className="h-full flex items-center justify-center text-center px-3">
            <p className="text-xs text-slate-400 dark:text-slate-500 leading-relaxed">
              {language === 'ru'
                ? 'Задайте вопрос текстом или голосом. Ассистент имеет доступ ко всем инструментам и базе знаний.'
                : 'Ask a question by text or voice. The assistant has access to all tools and the knowledge base.'}
            </p>
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          const isReasonOpen = Boolean(expandedReasoning[msg.id]);

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[94%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                  isUser
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>

                {/* Interactive Agent Form */}
                {!isUser && msg.form && (
                  <AgentFormWidget
                    form={msg.form}
                    onSubmit={(action, values) =>
                      onSubmitForm(msg.form!.formId, action, values)
                    }
                  />
                )}

                {/* Collapsible Russian Reasoning */}
                {!isUser && msg.reasoningSteps && msg.reasoningSteps.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedReasoning((prev) => ({
                          ...prev,
                          [msg.id]: !prev[msg.id],
                        }))
                      }
                      className="w-full flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                    >
                      <span>
                        {t.reasoningTitle} ({msg.reasoningSteps.length})
                      </span>
                      {isReasonOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isReasonOpen && (
                      <div className="mt-2 space-y-2">
                        {msg.reasoningSteps.map((step, idx) => (
                          <div
                            key={step.id || idx}
                            className="rounded-md bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-2 text-[11px] space-y-0.5"
                          >
                            <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2">
                              <span>
                                {idx + 1}. {step.stepTitle}
                              </span>
                              {step.durationMs !== undefined && (
                                <span className="font-mono text-[10px] text-slate-400">
                                  {(step.durationMs / 1000).toFixed(1)} {t.secUnit}
                                </span>
                              )}
                            </div>
                            {step.toolNameRu && (
                              <div className="text-[10px] text-orange-600 dark:text-orange-400 font-medium">
                                Инструмент: {step.toolNameRu}
                              </div>
                            )}
                            <div className="text-slate-600 dark:text-slate-400">
                              {step.thought}
                            </div>
                            {step.outcome && (
                              <div className="text-blue-600 dark:text-blue-400">
                                Итог: {step.outcome}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Per-message telemetry: Tokens · Time (0.1s) · Cost (RUB 0.00) */}
                {!isUser && msg.metrics && (
                  <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono text-slate-400 dark:text-slate-500">
                    <span>
                      {msg.metrics.totalTokens.toLocaleString('ru-RU')} {t.tokensUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatSec(msg.metrics.durationSec)} {t.secUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      {formatRub(msg.metrics.costRub)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
            <span>
              {language === 'ru' ? 'Ассистент думает...' : 'Assistant thinking...'}
            </span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer with Microphone -> Stop + Direct Send */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
        {voiceError && (
          <div className="text-[11px] text-red-600 dark:text-red-400 px-1">
            {voiceError}
          </div>
        )}

        {transcribing && (
          <div className="flex items-center gap-1.5 text-[11px] text-orange-600 dark:text-orange-400 px-1">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>{t.transcribing}</span>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 focus-within:border-blue-500 transition-colors">
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendClick();
              }
            }}
            placeholder={recording ? t.recordingPlaceholder : t.chatPlaceholder}
            className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none resize-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2 pt-1.5">
            <div className="flex items-center gap-2">
              {recording ? (
                <button
                  type="button"
                  onClick={() => stopRecording(false)}
                  title={t.micStop}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span className="font-mono">{recordingSec}s</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={transcribing}
                  onClick={startRecording}
                  title={t.micStart}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-orange-600 dark:hover:text-orange-400 hover:border-orange-300 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={(!input.trim() && !recording) || sending || transcribing}
              onClick={handleSendClick}
              title={t.send}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t.send}</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
