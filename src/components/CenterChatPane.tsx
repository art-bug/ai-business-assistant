import {
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cpu,
  Loader2,
  Mic,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDurationSec, formatRub, I18N } from '../i18n';
import {
  getDialogModelLabel,
  getModelReasoningSpec,
  getReasoningLabel,
  normalizeReasoningForModel,
  REASONING_LEVELS,
} from '../models';
import type { DialogModelMeta } from '../models';
import type {
  ChatMessage,
  ChatSession,
  DialogModelId,
  InteractiveFormSpec,
  Language,
  ReasoningEffort,
  ReasoningStep,
} from '../types';

interface CenterChatPaneProps {
  language: Language;
  widthPercent: number;
  collapsed?: boolean;
  isResizing?: boolean;
  chat: ChatSession | undefined;
  messages: ChatMessage[];
  draft: string;
  draftsByChatId: Record<string, string>;
  onDraftChange: (chatId: string, value: string) => void;
  availableModels: DialogModelMeta[];
  selectedModel: DialogModelId;
  onSelectModel: (model: DialogModelId) => void;
  apiBaseUrl?: string;
  reasoningEffort: ReasoningEffort;
  onReasoningChange: (effort: ReasoningEffort) => void;
  sending: boolean;
  streamingMessageId?: string | null;
  streamStatusText?: string;
  onSendMessage: (text: string, targetChatId?: string) => Promise<void>;
  onSubmitForm: (
    formId: string,
    action: 'submit' | 'cancel',
    values?: Record<string, string | number | boolean>,
  ) => Promise<void>;
}

function detectReasoningLoopIndices(steps?: ReasoningStep[]): Set<number> {
  const loopIndices = new Set<number>();
  if (!steps || steps.length === 0) return loopIndices;

  const seenFull = new Set<string>();
  const seenOutcome = new Set<string>();
  const stepNames: string[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const nameKey = (step.toolNameRu || step.stepTitle || '').trim().toLowerCase();
    const thoughtKey = (step.thought || '').trim().toLowerCase();
    const outcomeKey = (step.outcome || '').trim().toLowerCase();

    stepNames.push(nameKey);

    if (step.isLoop) {
      loopIndices.add(i);
    }

    const fullSig = `${nameKey}|${thoughtKey}`;
    if (nameKey && seenFull.has(fullSig)) {
      loopIndices.add(i);
    }
    if (nameKey) {
      seenFull.add(fullSig);
    }

    if (nameKey && outcomeKey) {
      const outSig = `${nameKey}|${outcomeKey}`;
      if (seenOutcome.has(outSig)) {
        loopIndices.add(i);
      }
      seenOutcome.add(outSig);
    }

    // A -> B -> A oscillation
    if (i >= 2 && nameKey && stepNames[i - 2] === nameKey && stepNames[i - 1] !== nameKey) {
      loopIndices.add(i);
    }
  }

  return loopIndices;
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

const EN_SEED_WELCOME_MESSAGES: Record<string, string> = {
  'msg-tool-tasks-1':
    'This is the isolated Tasks chat. Once you connect your Todoist token in Settings, I can sync projects, create, and complete tasks. In the "Suggested tasks" tab, tasks extracted from uploaded meetings are already waiting — you can ask me to create or dismiss any of them by text or voice.',
  'msg-tool-cal-1':
    'This is the Calendar chat. Connect Google Calendar (Client ID, Client Secret, and Redirect URI) in Settings so I can view your live weekly schedule and help you plan meetings.',
  'msg-tool-docs-1':
    'This is the Documents chat. Starter documents are already indexed in the knowledge base. You can upload PDF, DOCX, TXT, public Google Docs/Sheets/Slides links, or ask me to create a new document right here.',
  'msg-tool-telegram-1':
    'This is the Telegram chat. Connect your bot in Settings and select a group on the right — I can search group history via the knowledge base, send messages to the selected group, detect action items, and propose Todoist tasks right inside Telegram with approval buttons.',
};

function AgentFormWidget({
  language,
  form,
  onSubmit,
}: {
  language: Language;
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
        <span>
          {language === 'ru' ? 'Подтверждено:' : 'Confirmed:'} {form.title}
        </span>
      </div>
    );
  }

  if (form.cancelled) {
    return (
      <div className="mt-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 p-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
        <X className="w-3.5 h-3.5 shrink-0" />
        <span>
          {language === 'ru' ? 'Отменено:' : 'Cancelled:'} {form.title}
        </span>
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

      <div className="flex flex-wrap items-center gap-2 pt-1">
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
  collapsed = false,
  isResizing = false,
  chat,
  messages,
  draft,
  draftsByChatId,
  onDraftChange,
  availableModels,
  selectedModel,
  onSelectModel,
  apiBaseUrl,
  reasoningEffort,
  onReasoningChange,
  sending,
  streamingMessageId,
  streamStatusText,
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
  const [modelSearch, setModelSearch] = useState('');
  const [expandedModelGroups, setExpandedModelGroups] = useState<Record<string, boolean>>({});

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

  const lastMessageContentLen = messages[messages.length - 1]?.content?.length || 0;
  useEffect(() => {
    if (messages.length === 0 && !sending) return;
    bottomRef.current?.scrollIntoView({
      behavior: streamingMessageId ? 'auto' : 'smooth',
    });
  }, [messages.length, lastMessageContentLen, sending, chat?.id, streamingMessageId]);

  useEffect(() => {
    if (openMenu !== 'model') {
      setModelSearch('');
      return;
    }
    const activeModelMeta = availableModels.find((m) => m.id === selectedModel);
    const activeGroup = activeModelMeta?.providerLabel || availableModels[0]?.providerLabel;
    if (activeGroup) {
      setExpandedModelGroups({ [activeGroup]: true });
    }
  }, [openMenu, availableModels, selectedModel]);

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
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Ошибка расшифровки аудио'
              : 'Audio transcription error'),
        );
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

  const reasoningSpec = useMemo(
    () => getModelReasoningSpec(selectedModel, apiBaseUrl),
    [selectedModel, apiBaseUrl],
  );
  const activeReasoning = useMemo(
    () => normalizeReasoningForModel(reasoningEffort, selectedModel, apiBaseUrl),
    [reasoningEffort, selectedModel, apiBaseUrl],
  );

  useEffect(() => {
    if (!reasoningSpec.supported && openMenu === 'reasoning') {
      setOpenMenu(null);
    }
  }, [reasoningSpec.supported, openMenu]);

  const reasoningIndex = Math.max(
    0,
    REASONING_LEVELS.findIndex((item) => item.id === activeReasoning),
  );
  const currentReasoningMeta =
    reasoningSpec.options.find((item) => item.id === activeReasoning) ||
    reasoningSpec.options[0] ||
    REASONING_LEVELS[1];

  const groupedFilteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const filtered = q
      ? availableModels.filter((m) => {
          const label = (language === 'en' ? m.labelEn : m.labelRu).toLowerCase();
          return (
            label.includes(q) ||
            m.id.toLowerCase().includes(q) ||
            m.providerLabel.toLowerCase().includes(q)
          );
        })
      : availableModels;

    const map = new Map<string, DialogModelMeta[]>();
    for (const m of filtered) {
      const key = m.providerLabel || 'Other';
      const bucket = map.get(key);
      if (bucket) bucket.push(m);
      else map.set(key, [m]);
    }
    const entries = Array.from(map.entries());
    const showGroupHeaders = entries.length > 1;
    return entries.map(([providerTitle, items]) => ({
      key: providerTitle,
      title: showGroupHeaders ? providerTitle : '',
      items,
    }));
  }, [availableModels, modelSearch, language]);

  const hasActiveStreamingBubble = Boolean(
    streamingMessageId && messages.some((m) => m.id === streamingMessageId),
  );

  return (
    <section
      aria-hidden={collapsed}
      style={{ width: collapsed ? '0%' : `${widthPercent}%` }}
      className={`h-full shrink-0 flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden ${
        collapsed
          ? 'border-r-0 pointer-events-none'
          : 'border-r border-slate-200 dark:border-slate-800'
      } ${
        isResizing
          ? ''
          : 'transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
      }`}
    >
      <div
        className={`@container flex-1 min-h-0 flex flex-col transition-opacity duration-200 ${
          collapsed ? 'min-w-[220px] opacity-0' : 'w-full min-w-0 opacity-100'
        }`}
      >
      {/* Chat Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
            {chat?.kind === 'tool' && chat.toolId
              ? t.tools[chat.toolId]
              : chat?.title || (language === 'ru' ? 'Чат' : 'Chat')}
          </h3>
        </div>
        <span className="text-[11px] text-slate-400 font-mono shrink-0">
          {messages.length}
        </span>
      </div>

      {/* Messages Feed */}
      <div
        className={`flex-1 min-h-0 px-3 py-3 ${
          messages.length === 0 && !sending
            ? 'flex flex-col overflow-hidden'
            : 'overflow-y-auto space-y-3'
        }`}
      >
        {messages.length === 0 && !sending && (
          <div className="flex-1 min-h-0 flex items-center justify-center text-center px-3">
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
          const isStreamingThis = Boolean(streamingMessageId && msg.id === streamingMessageId);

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
                {msg.content ? (
                  <div className="whitespace-pre-wrap break-words">
                    {language === 'en' && EN_SEED_WELCOME_MESSAGES[msg.id]
                      ? EN_SEED_WELCOME_MESSAGES[msg.id]
                      : msg.content}
                    {isStreamingThis && (
                      <span
                        aria-hidden="true"
                        className="inline-block w-1.5 h-3.5 ml-0.5 align-middle rounded-[1px] bg-blue-600 dark:bg-blue-400 animate-pulse"
                      />
                    )}
                  </div>
                ) : isStreamingThis ? (
                  <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 py-0.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                    <span>
                      {streamStatusText ||
                        (language === 'ru'
                          ? 'Ассистент формирует ответ...'
                          : 'Assistant is responding...')}
                    </span>
                  </div>
                ) : null}

                {isStreamingThis && msg.content && streamStatusText && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-3 h-3 animate-spin text-blue-600 shrink-0" />
                    <span className="truncate">{streamStatusText}</span>
                  </div>
                )}

                {/* Interactive Agent Form */}
                {!isUser && msg.form && (
                  <AgentFormWidget
                    language={language}
                    form={msg.form}
                    onSubmit={(action, values) =>
                      onSubmitForm(msg.form!.formId, action, values)
                    }
                  />
                )}

                {/* Collapsible Russian Reasoning with red underline on loops */}
                {!isUser && msg.reasoningSteps && msg.reasoningSteps.length > 0 && (() => {
                  const loopIndices = detectReasoningLoopIndices(msg.reasoningSteps);
                  const hasLoops = loopIndices.size > 0;
                  return (
                    <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReasoning((prev) => ({
                            ...prev,
                            [msg.id]: !prev[msg.id],
                          }))
                        }
                        className={`w-full flex items-center justify-between text-[11px] font-medium transition-colors cursor-pointer ${
                          hasLoops
                            ? 'text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300'
                            : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400'
                        }`}
                      >
                        <span
                          className={
                            hasLoops
                              ? 'underline decoration-red-500 decoration-2 underline-offset-2'
                              : ''
                          }
                        >
                          {t.reasoningTitle} ({msg.reasoningSteps.length})
                          {hasLoops
                            ? language === 'ru'
                              ? ' · повтор'
                              : ' · loop'
                            : ''}
                        </span>
                        {isReasonOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {isReasonOpen && (
                        <div className="mt-2 space-y-2">
                          {msg.reasoningSteps.map((step, idx) => {
                            const isStepLoop = loopIndices.has(idx);
                            return (
                              <div
                                key={step.id || idx}
                                data-loop={isStepLoop ? 'true' : undefined}
                                className="rounded-md bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 p-2 text-[11px] space-y-0.5"
                              >
                                <div className="font-medium text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2">
                                  <span
                                    className={
                                      isStepLoop
                                        ? 'underline decoration-red-500 decoration-2 underline-offset-2 text-red-700 dark:text-red-400'
                                        : ''
                                    }
                                  >
                                    {idx + 1}. {step.stepTitle}
                                  </span>
                                  {step.durationMs !== undefined && (
                                    <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                                      {formatDurationSec(step.durationMs / 1000, language)}
                                    </span>
                                  )}
                                </div>
                                {step.toolNameRu && (
                                  <div
                                    className={`text-[10px] font-medium ${
                                      isStepLoop
                                        ? 'underline decoration-red-500 decoration-2 underline-offset-2 text-red-600 dark:text-red-400'
                                        : 'text-orange-600 dark:text-orange-400'
                                    }`}
                                  >
                                    {language === 'ru' ? 'Инструмент:' : 'Tool:'} {step.toolNameRu}
                                  </div>
                                )}
                                <div
                                  className={
                                    isStepLoop
                                      ? 'underline decoration-red-500 decoration-2 underline-offset-2 text-red-700 dark:text-red-400'
                                      : 'text-slate-600 dark:text-slate-400'
                                  }
                                >
                                  {step.thought}
                                </div>
                                {step.outcome && (
                                  <div
                                    className={
                                      isStepLoop
                                        ? 'underline decoration-red-500 decoration-2 underline-offset-2 text-red-600 dark:text-red-400'
                                        : 'text-blue-600 dark:text-blue-400'
                                    }
                                  >
                                    {language === 'ru' ? 'Итог:' : 'Outcome:'} {step.outcome}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Per-message telemetry */}
                {!isUser && msg.metrics && (
                  <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-400 dark:text-slate-500">
                    <span className="font-medium text-slate-500 dark:text-slate-400">
                      {getDialogModelLabel(msg.metrics.model, language)}
                    </span>
                    {msg.metrics.reasoningEffort && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {getReasoningLabel(
                            msg.metrics.reasoningEffort,
                            language,
                            msg.metrics.model,
                            apiBaseUrl,
                          )}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {msg.metrics.totalTokens.toLocaleString(
                        language === 'ru' ? 'ru-RU' : 'en-US',
                      )}{' '}
                      {t.tokensUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDurationSec(msg.metrics.durationSec, language)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300 font-medium">
                      {formatRub(msg.metrics.costRub)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {sending && !hasActiveStreamingBubble && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
            <span>
              {language === 'ru' ? 'Ассистент думает...' : 'Assistant thinking...'}
            </span>
          </div>
        )}
        {(messages.length > 0 || sending) && <div ref={bottomRef} />}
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
          {/* Upward Popover: Unrestricted Searchable Model Selector */}
          {openMenu === 'model' && (
            <div
              ref={popoverRef}
              role="listbox"
              aria-label={language === 'ru' ? 'Модель диалога' : 'Dialog model'}
              className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-2xl py-1.5 z-40"
            >
              <div className="px-3 py-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {language === 'ru' ? 'Модель для диалога' : 'Dialog model'}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                  {availableModels.length}
                </span>
              </div>

              {availableModels.length > 10 && (
                <div className="px-2 pb-1.5">
                  <div className="relative">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      data-testid="chat-model-search"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={
                        language === 'ru' ? 'Поиск модели...' : 'Search model...'
                      }
                      className="w-full pl-7 pr-2.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}

              <div className="max-h-64 overflow-y-auto px-1 space-y-1">
                {groupedFilteredModels.length === 0 ? (
                  <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                    {language === 'ru' ? 'Модели не найдены' : 'No models found'}
                  </div>
                ) : (
                  groupedFilteredModels.map((group) => {
                    const isCollapsible = Boolean(group.title);
                    const isSearching = modelSearch.trim().length > 0;
                    const isExpanded = !isCollapsible || isSearching || Boolean(expandedModelGroups[group.key]);
                    const hasActiveInGroup = group.items.some((m) => m.id === selectedModel);

                    return (
                      <div
                        key={group.key}
                        className={
                          isCollapsible
                            ? 'rounded-lg overflow-hidden'
                            : 'space-y-0.5'
                        }
                      >
                        {isCollapsible && (
                          <button
                            type="button"
                            data-testid={`model-group-toggle-${group.key.toLowerCase()}`}
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedModelGroups((prev) => ({
                                ...prev,
                                [group.key]: !prev[group.key],
                              }))
                            }
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left bg-slate-50/80 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="w-3 h-3 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="w-3 h-3 shrink-0 text-slate-400" />
                              )}
                              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                                {group.title}
                              </span>
                              {hasActiveInGroup && (
                                <span
                                  aria-hidden="true"
                                  className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0"
                                />
                              )}
                            </span>
                            <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                              {group.items.length}
                            </span>
                          </button>
                        )}

                        {isExpanded && (
                          <div className={isCollapsible ? 'p-1 space-y-0.5 bg-white dark:bg-slate-900' : 'space-y-0.5'}>
                            {group.items.map((model) => {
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
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Provider-Adaptive Upward Popover: Reasoning / Thinking Selector */}
          {openMenu === 'reasoning' && reasoningSpec.supported && (
            <div
              ref={popoverRef}
              role="dialog"
              data-testid="chat-reasoning-popover"
              aria-label={language === 'en' ? reasoningSpec.titleEn : reasoningSpec.titleRu}
              className="absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-2xl p-3 z-40 space-y-2.5"
            >
              {/* 1. OpenAI: preserve exact existing Codex slider style */}
              {reasoningSpec.uiStyle === 'openai_codex' && (
                <>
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
                        language === 'ru'
                          ? 'Ползунок глубины рассуждений'
                          : 'Reasoning slider'
                      }
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        const target = REASONING_LEVELS[idx];
                        if (target) onReasoningChange(target.id);
                      }}
                      className="w-full h-1.5 rounded-lg accent-blue-600 cursor-pointer"
                    />

                    <div className="grid grid-cols-2 @[220px]:grid-cols-4 gap-1">
                      {REASONING_LEVELS.map((level) => {
                        const active = level.id === activeReasoning;
                        return (
                          <button
                            key={level.id}
                            type="button"
                            onClick={() => onReasoningChange(level.id)}
                            className={`min-w-0 px-1 py-1 rounded-md text-[10px] font-medium transition-colors cursor-pointer text-center truncate ${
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
                </>
              )}

              {/* 2. Google Gemini: Thinking Mode & Budget Rows */}
              {reasoningSpec.uiStyle === 'google_thinking' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {language === 'en' ? reasoningSpec.titleEn : reasoningSpec.titleRu}
                    </span>
                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                      {language === 'en'
                        ? currentReasoningMeta.labelEn
                        : currentReasoningMeta.labelRu}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {reasoningSpec.options.map((opt) => {
                      const active = opt.id === activeReasoning;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onReasoningChange(opt.id)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
                          }`}
                        >
                          <span className="text-xs font-medium">
                            {language === 'en' ? opt.labelEn : opt.labelRu}
                          </span>
                          <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500">
                            {language === 'en' ? opt.hintEn : opt.hintRu}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5 border-t border-slate-100 dark:border-slate-800">
                    {language === 'en'
                      ? currentReasoningMeta.descEn
                      : currentReasoningMeta.descRu}
                  </p>
                </>
              )}

              {/* 3. Anthropic Claude: Extended Thinking Switch + Token Budget */}
              {reasoningSpec.uiStyle === 'anthropic_thinking' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Extended Thinking
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeReasoning !== 'off'}
                      onClick={() =>
                        onReasoningChange(activeReasoning === 'off' ? 'medium' : 'off')
                      }
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                        activeReasoning !== 'off'
                          ? 'bg-blue-600'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                          activeReasoning !== 'off' ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {activeReasoning !== 'off' && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] text-slate-400 dark:text-slate-500">
                        {language === 'ru' ? 'Бюджет мышления' : 'Thinking budget'}
                      </div>
                      <div className="grid grid-cols-2 @[210px]:grid-cols-4 gap-1">
                        {reasoningSpec.options
                          .filter((o) => o.id !== 'off')
                          .map((opt) => {
                            const active = opt.id === activeReasoning;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => onReasoningChange(opt.id)}
                                className={`min-w-0 px-1 py-1.5 rounded-md text-[10px] font-mono tabular-nums font-medium transition-colors cursor-pointer text-center truncate ${
                                  active
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                                }`}
                              >
                                {language === 'en' ? opt.shortEn : opt.shortRu}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5 border-t border-slate-100 dark:border-slate-800">
                    {language === 'en'
                      ? currentReasoningMeta.descEn
                      : currentReasoningMeta.descRu}
                  </p>
                </>
              )}

              {/* 4. xAI Grok: 3-Segment Think Level */}
              {reasoningSpec.uiStyle === 'xai_levels' && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {language === 'en' ? reasoningSpec.titleEn : reasoningSpec.titleRu}
                    </span>
                    <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                      {language === 'en'
                        ? currentReasoningMeta.labelEn
                        : currentReasoningMeta.labelRu}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 @[190px]:grid-cols-3 gap-1">
                    {reasoningSpec.options.map((opt) => {
                      const active = opt.id === activeReasoning;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onReasoningChange(opt.id)}
                          className={`min-w-0 px-1.5 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer text-center truncate ${
                            active
                              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                          }`}
                        >
                          {language === 'en' ? opt.labelEn : opt.labelRu}
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5 border-t border-slate-100 dark:border-slate-800">
                    {language === 'en'
                      ? currentReasoningMeta.descEn
                      : currentReasoningMeta.descRu}
                  </p>
                </>
              )}

              {/* 5. DeepSeek / Qwen / Generic Thinking Toggle */}
              {(reasoningSpec.uiStyle === 'deepseek_toggle' ||
                reasoningSpec.uiStyle === 'qwen_toggle' ||
                reasoningSpec.uiStyle === 'generic_toggle') && (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {language === 'en' ? reasoningSpec.titleEn : reasoningSpec.titleRu}
                    </span>
                    {reasoningSpec.options.length > 1 ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={activeReasoning !== 'off'}
                        onClick={() =>
                          onReasoningChange(activeReasoning === 'off' ? 'high' : 'off')
                        }
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                          activeReasoning !== 'off'
                            ? 'bg-blue-600'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            activeReasoning !== 'off' ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    ) : (
                      <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                        {language === 'ru' ? 'Всегда вкл.' : 'Always on'}
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug pt-0.5 border-t border-slate-100 dark:border-slate-800">
                    {language === 'en'
                      ? currentReasoningMeta.descEn
                      : currentReasoningMeta.descRu}
                  </p>
                </>
              )}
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

          {/* Compact composer toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 mt-1">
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

              {reasoningSpec.supported && (
                <button
                  type="button"
                  data-testid="chat-reasoning-selector"
                  aria-expanded={openMenu === 'reasoning'}
                  onClick={() =>
                    setOpenMenu((cur) => (cur === 'reasoning' ? null : 'reasoning'))
                  }
                  title={
                    language === 'en' ? reasoningSpec.titleEn : reasoningSpec.titleRu
                  }
                  className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer min-w-0 ${
                    openMenu === 'reasoning'
                      ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {reasoningSpec.uiStyle === 'openai_codex' ? (
                    <>
                      <ReasoningSignalBars effort={activeReasoning} />
                      <span className="truncate">
                        {getReasoningLabel(
                          activeReasoning,
                          language,
                          selectedModel,
                          apiBaseUrl,
                        )}
                      </span>
                    </>
                  ) : reasoningSpec.uiStyle === 'google_thinking' ? (
                    <>
                      <BrainCircuit
                        className={`w-3.5 h-3.5 shrink-0 ${
                          activeReasoning === 'off'
                            ? 'text-slate-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      />
                      <span className="truncate">
                        {language === 'en'
                          ? currentReasoningMeta.labelEn
                          : currentReasoningMeta.labelRu}
                      </span>
                    </>
                  ) : reasoningSpec.uiStyle === 'anthropic_thinking' ? (
                    <>
                      <BrainCircuit
                        className={`w-3.5 h-3.5 shrink-0 ${
                          activeReasoning === 'off'
                            ? 'text-slate-400'
                            : 'text-orange-500 dark:text-orange-400'
                        }`}
                      />
                      <span className="truncate">
                        {activeReasoning === 'off'
                          ? language === 'ru'
                            ? 'Thinking: Выкл.'
                            : 'Thinking: Off'
                          : `Thinking: ${
                              language === 'en'
                                ? currentReasoningMeta.shortEn
                                : currentReasoningMeta.shortRu
                            }`}
                      </span>
                    </>
                  ) : reasoningSpec.uiStyle === 'xai_levels' ? (
                    <>
                      <SlidersHorizontal
                        className={`w-3 h-3 shrink-0 ${
                          activeReasoning === 'off'
                            ? 'text-slate-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      />
                      <span className="truncate">
                        Think:{' '}
                        {language === 'en'
                          ? currentReasoningMeta.shortEn
                          : currentReasoningMeta.shortRu}
                      </span>
                    </>
                  ) : (
                    <>
                      <BrainCircuit
                        className={`w-3.5 h-3.5 shrink-0 ${
                          activeReasoning === 'off'
                            ? 'text-slate-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      />
                      <span className="truncate">
                        {language === 'en'
                          ? currentReasoningMeta.labelEn
                          : currentReasoningMeta.labelRu}
                      </span>
                    </>
                  )}
                  <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
                </button>
              )}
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
                  <span className="font-mono">
                    {formatDurationSec(recordingSec, language, 0)}
                  </span>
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
      </div>
    </section>
  );
}
