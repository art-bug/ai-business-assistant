import {
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Loader2,
  Mic,
  Send,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatRub, formatSec, I18N } from '../i18n';
import {
  DIALOG_MODELS,
  getDialogModelLabel,
  getReasoningLabel,
  REASONING_LEVELS,
} from '../models';
import type {
  ChatMessage,
  ChatSession,
  DialogModelId,
  InteractiveFormSpec,
  Language,
  ReasoningEffort,
} from '../types';

interface CenterChatPaneProps {
  language: Language;
  widthPercent: number;
  chat: ChatSession | undefined;
  messages: ChatMessage[];
  draft: string;
  draftsByChatId: Record<string, string>;
  onDraftChange: (chatId: string, value: string) => void;
  selectedModel: DialogModelId;
  onSelectModel: (model: DialogModelId) => void;
  reasoningEffort: ReasoningEffort;
  onReasoningChange: (effort: ReasoningEffort) => void;
  sending: boolean;
  onSendMessage: (text: string, targetChatId?: string) => Promise<void>;
  onSubmitForm: (
    formId: string,
    action: 'submit' | 'cancel',
    values?: Record<string, string | number | boolean>,
  ) => Promise<void>;
}

function ReasoningSignalBars({ effort }: { effort: ReasoningEffort }) {
  const activeCount =
    effort === 'low' ? 1 : effort === 'medium' ? 2 : effort === 'high' ? 3 : 4;
  const bars = [
    { level: 1, x: 1.5, y: 9, height: 3.5 },
    { level: 2, x: 4.75, y: 6.75, height: 5.75 },
    { level: 3, x: 8, y: 4.25, height: 8.25 },
    { level: 4, x: 11.25, y: 1.75, height: 10.75 },
  ];
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-slate-600 dark:text-slate-300"
    >
      {bars.map((bar) => (
        <rect
          key={bar.level}
          x={bar.x}
          y={bar.y}
          width="1.8"
          height={bar.height}
          rx="0.9"
          fill="currentColor"
          opacity={bar.level <= activeCount ? 1 : 0.25}
        />
      ))}
    </svg>
  );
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
  draft,
  draftsByChatId,
  onDraftChange,
  selectedModel,
  onSelectModel,
  reasoningEffort,
  onReasoningChange,
  sending,
  onSendMessage,
  onSubmitForm,
}: CenterChatPaneProps) {
  const t = I18N[language];
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<'model' | 'reasoning' | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggersRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const autoSendAfterStopRef = useRef(false);
  const recordingChatIdRef = useRef<string>('');
  const draftsRef = useRef(draftsByChatId);

  useEffect(() => {
    draftsRef.current = draftsByChatId;
  }, [draftsByChatId]);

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

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      const inPopover = Boolean(popoverRef.current?.contains(target));
      const inTriggers = Boolean(triggersRef.current?.contains(target));
      if (!inPopover && !inTriggers) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const uploadAndTranscribe = async (
    blob: Blob,
    shouldAutoSend: boolean,
    targetChatId: string,
  ) => {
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
      const existingDraft = (draftsRef.current[targetChatId] || '').trim();
      const combined = existingDraft ? `${existingDraft} ${text}` : text;
      if (shouldAutoSend && targetChatId) {
        onDraftChange(targetChatId, '');
        await onSendMessage(combined, targetChatId);
      } else if (targetChatId) {
        onDraftChange(targetChatId, combined);
        textareaRef.current?.focus();
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : String(err));
    } finally {
      setTranscribing(false);
    }
  };

  const startRecording = async () => {
    if (!chat?.id) return;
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
      recordingChatIdRef.current = chat.id;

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
        const targetChatId = recordingChatIdRef.current || chat?.id || '';
        autoSendAfterStopRef.current = false;
        recordingChatIdRef.current = '';
        if (blob.size > 0 && targetChatId) {
          await uploadAndTranscribe(blob, sendNow, targetChatId);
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
    if (!chat?.id) return;
    if (recording) {
      stopRecording(true);
      return;
    }
    const text = draft.trim();
    if (!text || sending || transcribing) return;
    onDraftChange(chat.id, '');
    await onSendMessage(text, chat.id);
  };

  const reasoningIndex = Math.max(
    0,
    REASONING_LEVELS.findIndex((item) => item.id === reasoningEffort),
  );
  const currentReasoningMeta = REASONING_LEVELS[reasoningIndex] || REASONING_LEVELS[1];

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
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 min-h-0">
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

                {/* Per-message telemetry */}
                {!isUser && msg.metrics && (
                  <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      {getDialogModelLabel(msg.metrics.model, language)}
                    </span>
                    {msg.metrics.reasoningEffort && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{getReasoningLabel(msg.metrics.reasoningEffort, language)}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {msg.metrics.totalTokens.toLocaleString('ru-RU')} {t.tokensUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {formatSec(msg.metrics.durationSec)} {t.secUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300 font-medium">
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

      {/* Composer with Codex-style Model & Reasoning Selectors, Mic, Send */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5 shrink-0">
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

        <div className="relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 focus-within:border-blue-500 transition-colors">
          {/* Codex-style Upward Popover: Model Selector */}
          {openMenu === 'model' && (
            <div
              ref={popoverRef}
              role="listbox"
              aria-label={language === 'ru' ? 'Модель диалога' : 'Dialog model'}
              className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-2xl py-1.5 z-40"
            >
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {language === 'ru' ? 'Модель для диалога' : 'Dialog model'}
              </div>
              <div className="max-h-60 overflow-y-auto px-1 space-y-0.5">
                {DIALOG_MODELS.map((model) => {
                  const active = model.id === selectedModel;
                  const label = language === 'en' ? model.labelEn : model.labelRu;
                  const tier = language === 'en' ? model.tierEn : model.tierRu;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onSelectModel(model.id);
                        setOpenMenu(null);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">{label}</div>
                        <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                          {tier}
                        </div>
                      </div>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Codex-style Upward Popover: Reasoning Effort Slider */}
          {openMenu === 'reasoning' && (
            <div
              ref={popoverRef}
              role="dialog"
              aria-label={language === 'ru' ? 'Глубина рассуждений' : 'Reasoning effort'}
              className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-2xl p-3 z-40 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  {language === 'ru' ? 'Глубина рассуждений' : 'Reasoning depth'}
                </span>
                <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  {language === 'en'
                    ? currentReasoningMeta.labelEn
                    : currentReasoningMeta.labelRu}
                </span>
              </div>

              <div className="space-y-2">
                <input
                  type="range"
                  min={0}
                  max={REASONING_LEVELS.length - 1}
                  step={1}
                  value={reasoningIndex}
                  aria-label={
                    language === 'ru' ? 'Ползунок глубины рассуждений' : 'Reasoning slider'
                  }
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    const target = REASONING_LEVELS[idx];
                    if (target) onReasoningChange(target.id);
                  }}
                  className="w-full h-1.5 rounded-lg accent-blue-600 cursor-pointer"
                />

                <div className="grid grid-cols-4 gap-1">
                  {REASONING_LEVELS.map((level) => {
                    const active = level.id === reasoningEffort;
                    return (
                      <button
                        key={level.id}
                        type="button"
                        onClick={() => onReasoningChange(level.id)}
                        className={`px-1 py-1 rounded-md text-[10px] font-medium transition-colors cursor-pointer text-center truncate ${
                          active
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {language === 'en' ? level.shortEn : level.shortRu}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5 border-t border-slate-100 dark:border-slate-800">
                {language === 'en'
                  ? currentReasoningMeta.descEn
                  : currentReasoningMeta.descRu}
              </p>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={2}
            value={draft}
            disabled={!chat?.id}
            onMouseDown={() => setOpenMenu(null)}
            onFocus={() => setOpenMenu(null)}
            onChange={(e) => {
              if (chat?.id) onDraftChange(chat.id, e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendClick();
              }
            }}
            placeholder={recording ? t.recordingPlaceholder : t.chatPlaceholder}
            className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none resize-none leading-relaxed"
          />

          {/* Codex-style compact composer toolbar */}
          <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 mt-1">
            <div ref={triggersRef} className="flex items-center gap-0.5 min-w-0 flex-1 flex-wrap">
              <button
                type="button"
                data-testid="chat-model-selector"
                aria-expanded={openMenu === 'model'}
                onClick={() => setOpenMenu((cur) => (cur === 'model' ? null : 'model'))}
                title={
                  language === 'ru'
                    ? 'Выбрать модель для диалога'
                    : 'Choose dialog model'
                }
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer min-w-0 max-w-full ${
                  openMenu === 'model'
                    ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Cpu className="w-3 h-3 shrink-0 text-slate-400" />
                <span className="truncate">
                  {getDialogModelLabel(selectedModel, language)}
                </span>
                <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
              </button>

              <button
                type="button"
                data-testid="chat-reasoning-selector"
                aria-expanded={openMenu === 'reasoning'}
                onClick={() =>
                  setOpenMenu((cur) => (cur === 'reasoning' ? null : 'reasoning'))
                }
                title={
                  language === 'ru'
                    ? 'Глубина рассуждений (ползунок)'
                    : 'Reasoning effort slider'
                }
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer min-w-0 ${
                  openMenu === 'reasoning'
                    ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <ReasoningSignalBars effort={reasoningEffort} />
                <span className="truncate">
                  {getReasoningLabel(reasoningEffort, language)}
                </span>
                <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {recording ? (
                <button
                  type="button"
                  onClick={() => stopRecording(false)}
                  title={t.micStop}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span className="font-mono">{recordingSec}s</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={transcribing || !chat?.id}
                  onClick={startRecording}
                  title={t.micStart}
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-500 dark:text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                disabled={(!draft.trim() && !recording) || sending || transcribing || !chat?.id}
                onClick={handleSendClick}
                title={t.send}
                aria-label={t.send}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
