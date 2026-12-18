import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminLogsView } from './components/AdminLogsView';
import { CenterChatPane } from './components/CenterChatPane';
import { HeaderBar } from './components/HeaderBar';
import { ICON_RAIL_WIDTH_PX, LeftSidebar } from './components/LeftSidebar';
import { SettingsView } from './components/SettingsView';
import { CalendarWorkspace } from './components/workspaces/CalendarWorkspace';
import { DocumentsWorkspace } from './components/workspaces/DocumentsWorkspace';
import { GeneralArtifactsView } from './components/workspaces/GeneralArtifactsView';
import { MeetingsWorkspace } from './components/workspaces/MeetingsWorkspace';
import { TasksWorkspace } from './components/workspaces/TasksWorkspace';
import { TelegramWorkspace } from './components/workspaces/TelegramWorkspace';
import { useLiveCall } from './hooks/useLiveCall';
import { I18N } from './i18n';
import {
  CALL_MODELS,
  DEFAULT_CALL_MODEL,
  DIALOG_MODELS,
  getAvailableDialogModels,
  getModelReasoningSpec,
  isCallModelId,
  isDialogModelId,
  isReasoningEffort,
  matchDefaultModelId,
  normalizeReasoningForModel,
} from './models';
import type {
  ActiveViewMode,
  ChatMessage,
  ChatSession,
  DecisionCostLogEntry,
  DialogModelId,
  DocumentItem,
  Language,
  LeftTab,
  MeetingItem,
  ReasoningEffort,
  ReasoningStep,
  SettingsStatus,
  SuggestedTask,
  ThemeMode,
  ToolContextId,
} from './types';

interface BootstrapResponse {
  settings: SettingsStatus;
  chats: ChatSession[];
  messages: Record<string, ChatMessage[]>;
  suggestedTasks: SuggestedTask[];
  documents: DocumentItem[];
  meetings: MeetingItem[];
  logs: DecisionCostLogEntry[];
  ragChunkCount: number;
}

const REASONING_BY_MODEL_STORAGE_KEY = 'focusdesk_reasoning_by_model_v2';

function loadLocalReasoningByModel(): Record<string, ReasoningEffort> {
  try {
    window.localStorage.removeItem('focusdesk_reasoning_by_model_v1');
    const raw = window.localStorage.getItem(REASONING_BY_MODEL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, ReasoningEffort> = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (isDialogModelId(k) && isReasoningEffort(v)) {
        clean[k.trim()] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveLocalReasoningByModel(map: Record<string, ReasoningEffort>): void {
  try {
    window.localStorage.setItem(REASONING_BY_MODEL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function resolveReasoningForModel(
  modelId: string,
  map: Record<string, ReasoningEffort>,
  baseUrl?: string,
): ReasoningEffort {
  const direct = map[modelId];
  if (isReasoningEffort(direct)) {
    return normalizeReasoningForModel(direct, modelId, baseUrl);
  }
  const canonical = matchDefaultModelId(modelId);
  if (canonical) {
    if (isReasoningEffort(map[canonical])) {
      return normalizeReasoningForModel(map[canonical], modelId, baseUrl);
    }
    for (const [k, v] of Object.entries(map)) {
      if (matchDefaultModelId(k) === canonical && isReasoningEffort(v)) {
        return normalizeReasoningForModel(v, modelId, baseUrl);
      }
    }
  }
  return getModelReasoningSpec(modelId, baseUrl).defaultEffort;
}

export default function App() {
  const [language, setLanguage] = useState<Language>('ru');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [viewMode, setViewMode] = useState<ActiveViewMode>('workspace');
  const [leftTab, setLeftTab] = useState<LeftTab>('chats');

  // Dynamic column widths: 18% left, 20% center, ~62% right + collapsible panes
  const [leftWidthPct, setLeftWidthPct] = useState(18);
  const [centerWidthPct, setCenterWidthPct] = useState(20);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [centerCollapsed, setCenterCollapsed] = useState(false);
  const [isActivelyWorking, setIsActivelyWorking] = useState(false);
  const [leftHovered, setLeftHovered] = useState(false);
  const [leftHoldOpen, setLeftHoldOpen] = useState(false);
  const [containerWidthPx, setContainerWidthPx] = useState(0);
  const [isResizing, setIsResizing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingDivider = useRef<'left' | 'center' | null>(null);
  const lastGeneralChatIdRef = useRef<string>('');
  const lastToolChatIdRef = useRef<string>('tool-tasks');

  const markActivelyWorking = useCallback(() => {
    setIsActivelyWorking(true);
  }, []);

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<SettingsStatus | null>(null);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [messagesMap, setMessagesMap] = useState<Record<string, ChatMessage[]>>({});
  const [activeChatId, setActiveChatId] = useState<string>('');
  const [suggestedTasks, setSuggestedTasks] = useState<SuggestedTask[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [meetings, setMeetings] = useState<MeetingItem[]>([]);
  const [logs, setLogs] = useState<DecisionCostLogEntry[]>([]);
  const [ragChunkCount, setRagChunkCount] = useState(0);
  const [sending, setSending] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [streamStatusText, setStreamStatusText] = useState<string>('');
  const [workspaceRefreshSignal, setWorkspaceRefreshSignal] = useState(0);
  const [draftsByChatId, setDraftsByChatId] = useState<Record<string, string>>({});
  const [selectedModel, setSelectedModel] = useState<DialogModelId>('gpt-6-luna');
  const [reasoningByModel, setReasoningByModel] = useState<Record<string, ReasoningEffort>>(() =>
    loadLocalReasoningByModel(),
  );
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(() =>
    resolveReasoningForModel('gpt-6-luna', loadLocalReasoningByModel()),
  );
  const [selectedTelegramChatId, setSelectedTelegramChatId] = useState<number | undefined>(
    undefined,
  );
  const modelPrefsTouchedRef = useRef(false);
  const reasoningByModelRef = useRef(reasoningByModel);
  useEffect(() => {
    reasoningByModelRef.current = reasoningByModel;
  }, [reasoningByModel]);

  const availableDialogModels = useMemo(() => {
    if (!settings) {
      return DIALOG_MODELS.filter((m) => m.provider === 'openai');
    }
    return getAvailableDialogModels(settings.openaiBaseUrl, settings.availableModels);
  }, [settings]);

  useEffect(() => {
    if (availableDialogModels.length === 0) return;
    if (availableDialogModels.some((m) => m.id === selectedModel)) return;
    const canonical = matchDefaultModelId(selectedModel);
    if (canonical) {
      const matched = availableDialogModels.find(
        (m) => matchDefaultModelId(m.id) === canonical,
      );
      if (matched) {
        setSelectedModel(matched.id);
        setReasoningEffort(
          resolveReasoningForModel(
            matched.id,
            reasoningByModelRef.current,
            settings?.openaiBaseUrl,
          ),
        );
        return;
      }
    }
    const fallbackId = availableDialogModels[0].id;
    setSelectedModel(fallbackId);
    setReasoningEffort(
      resolveReasoningForModel(
        fallbackId,
        reasoningByModelRef.current,
        settings?.openaiBaseUrl,
      ),
    );
  }, [availableDialogModels, selectedModel, settings?.openaiBaseUrl]);

  // Sync Tailwind .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const fetchBootstrap = useCallback(async (preserveActive = true) => {
    try {
      const res = await fetch('/api/bootstrap');
      const data = (await res.json()) as BootstrapResponse;
      setSettings(data.settings);
      const serverMap = data.settings.reasoningByModel || {};
      const mergedMap: Record<string, ReasoningEffort> = {
        ...serverMap,
        ...reasoningByModelRef.current,
      };
      if (Object.keys(serverMap).length > 0) {
        setReasoningByModel(mergedMap);
        saveLocalReasoningByModel(mergedMap);
      }
      if (!modelPrefsTouchedRef.current) {
        const nextModel = isDialogModelId(data.settings.openaiModel)
          ? data.settings.openaiModel
          : selectedModel;
        setSelectedModel(nextModel);
        const restored = resolveReasoningForModel(
          nextModel,
          mergedMap,
          data.settings.openaiBaseUrl,
        );
        setReasoningEffort(restored);
      }
      setChats(data.chats);
      setMessagesMap(data.messages);
      setSuggestedTasks(data.suggestedTasks);
      setDocuments(data.documents);
      setMeetings(data.meetings);
      setLogs(data.logs);
      setRagChunkCount(data.ragChunkCount);
      setActiveChatId((prev) => {
        const nextId =
          preserveActive && prev && data.chats.some((c) => c.id === prev)
            ? prev
            : data.chats.find((c) => c.kind === 'general')?.id || data.chats[0]?.id || '';
        const selected = data.chats.find((c) => c.id === nextId);
        if (selected?.kind === 'general') {
          lastGeneralChatIdRef.current = selected.id;
        } else if (selected?.kind === 'tool') {
          lastToolChatIdRef.current = selected.id;
        } else if (!lastGeneralChatIdRef.current) {
          const firstGeneral = data.chats.find((c) => c.kind === 'general');
          if (firstGeneral) lastGeneralChatIdRef.current = firstGeneral.id;
        }
        return nextId;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBootstrap(false);
  }, [fetchBootstrap]);

  const refreshLogsOnly = useCallback(async () => {
    try {
      const res = await fetch('/api/logs');
      const data = (await res.json()) as { logs: DecisionCostLogEntry[] };
      if (data.logs) setLogs(data.logs);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      setContainerWidthPx(el.clientWidth);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateWidth);
      return () => window.removeEventListener('resize', updateWidth);
    }
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  // Column Resizing Handlers
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (!draggingDivider.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const xPct = ((e.clientX - rect.left) / rect.width) * 100;

      if (draggingDivider.current === 'left') {
        const clamped = Math.max(12, Math.min(30, xPct));
        setLeftWidthPct(Number(clamped.toFixed(2)));
      } else if (draggingDivider.current === 'center') {
        const railMode = isActivelyWorking && !leftCollapsed;
        const effectiveLeftPct = leftCollapsed
          ? 0
          : railMode
            ? rect.width > 0
              ? (ICON_RAIL_WIDTH_PX / rect.width) * 100
              : 4
            : leftWidthPct;
        const nextCenter = xPct - effectiveLeftPct;
        const clamped = Math.max(15, Math.min(42, nextCenter));
        setCenterWidthPct(Number(clamped.toFixed(2)));
      }
    };

    const onPointerUp = () => {
      draggingDivider.current = null;
      setIsResizing(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onPointerUp);
    };
  }, [leftWidthPct, leftCollapsed, isActivelyWorking]);

  const railActive = isActivelyWorking && !leftCollapsed;
  const overlayOpen = railActive && (leftHovered || leftHoldOpen);

  const leftExpandedWidthPx =
    containerWidthPx > 0
      ? Math.max(210, Math.round((containerWidthPx * leftWidthPct) / 100))
      : null;

  const startDrag = (which: 'left' | 'center') => {
    if (which === 'left' && (leftCollapsed || railActive)) return;
    if (which === 'center' && centerCollapsed) return;
    draggingDivider.current = which;
    setIsResizing(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleViewModeChange = (mode: ActiveViewMode) => {
    markActivelyWorking();
    setViewMode(mode);
  };

  const handleLeftTabChange = (tab: LeftTab) => {
    markActivelyWorking();
    setLeftTab(tab);
    setViewMode('workspace');
    if (tab === 'chats') {
      const current = chats.find((c) => c.id === activeChatId);
      if (current?.kind !== 'general') {
        const preferred =
          chats.find((c) => c.id === lastGeneralChatIdRef.current && c.kind === 'general') ||
          chats.find((c) => c.kind === 'general');
        if (preferred) {
          lastGeneralChatIdRef.current = preferred.id;
          setActiveChatId(preferred.id);
        }
      }
    } else {
      const current = chats.find((c) => c.id === activeChatId);
      if (current?.kind !== 'tool') {
        const preferred =
          chats.find((c) => c.id === lastToolChatIdRef.current && c.kind === 'tool') ||
          chats.find((c) => c.kind === 'tool');
        const targetId = preferred?.id || 'tool-tasks';
        lastToolChatIdRef.current = targetId;
        setActiveChatId(targetId);
      }
    }
  };

  const handleSelectChat = (chatId: string) => {
    markActivelyWorking();
    lastGeneralChatIdRef.current = chatId;
    setActiveChatId(chatId);
    setLeftTab('chats');
    setViewMode('workspace');
  };

  const handleSelectTool = (toolId: ToolContextId) => {
    markActivelyWorking();
    const targetId = `tool-${toolId}`;
    lastToolChatIdRef.current = targetId;
    setActiveChatId(targetId);
    setLeftTab('tools');
    setViewMode('workspace');
  };

  const handleCreateChat = async () => {
    markActivelyWorking();
    const res = await fetch('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: language === 'ru' ? 'Новый чат' : 'New chat',
      }),
    });
    const data = (await res.json()) as { chat: ChatSession };
    setChats((prev) => [data.chat, ...prev]);
    setMessagesMap((prev) => ({ ...prev, [data.chat.id]: [] }));
    lastGeneralChatIdRef.current = data.chat.id;
    setActiveChatId(data.chat.id);
    setLeftTab('chats');
    setViewMode('workspace');
  };

  const handleRenameChat = async (chatId: string, title: string) => {
    const res = await fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    const data = (await res.json()) as { chat?: ChatSession };
    if (data.chat) {
      setChats((prev) => prev.map((c) => (c.id === chatId ? data.chat! : c)));
    }
  };

  const handleDeleteChat = async (chatId: string) => {
    await fetch(`/api/chats/${encodeURIComponent(chatId)}`, { method: 'DELETE' });
    const remaining = chats.filter((c) => c.id !== chatId);
    setChats(remaining);
    setMessagesMap((prev) => {
      const copy = { ...prev };
      delete copy[chatId];
      return copy;
    });
    setDraftsByChatId((prev) => {
      if (!(chatId in prev)) return prev;
      const copy = { ...prev };
      delete copy[chatId];
      return copy;
    });
    if (lastGeneralChatIdRef.current === chatId) {
      const nextGen = remaining.find((c) => c.kind === 'general');
      lastGeneralChatIdRef.current = nextGen?.id || '';
    }
    if (activeChatId === chatId) {
      const next = remaining.find((c) => c.kind === 'general') || remaining[0];
      setActiveChatId(next?.id || '');
    }
  };

  const handleDraftChange = useCallback(
    (chatId: string, value: string) => {
      if (value.trim().length > 0) {
        markActivelyWorking();
      }
      setDraftsByChatId((prev) => {
        if (prev[chatId] === value) return prev;
        return { ...prev, [chatId]: value };
      });
    },
    [markActivelyWorking],
  );

  const persistModelPreference = useCallback(
    (model: DialogModelId, effort?: ReasoningEffort) => {
      const payload: { model: DialogModelId; reasoningEffort?: ReasoningEffort } = { model };
      if (effort) {
        payload.reasoningEffort = effort;
      }
      void fetch('/api/settings/model-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => {
        // ignore transient network errors
      });
    },
    [],
  );

  const handleSelectModel = (model: DialogModelId) => {
    markActivelyWorking();
    modelPrefsTouchedRef.current = true;
    const restoredEffort = resolveReasoningForModel(
      model,
      reasoningByModelRef.current,
      settings?.openaiBaseUrl,
    );
    setSelectedModel(model);
    setReasoningEffort(restoredEffort);
    persistModelPreference(model);
  };

  const handleReasoningChange = (effort: ReasoningEffort) => {
    markActivelyWorking();
    modelPrefsTouchedRef.current = true;
    const normalized = normalizeReasoningForModel(
      effort,
      selectedModel,
      settings?.openaiBaseUrl,
    );
    setReasoningEffort(normalized);
    setReasoningByModel((prev) => {
      const next = { ...prev, [selectedModel]: normalized };
      reasoningByModelRef.current = next;
      saveLocalReasoningByModel(next);
      return next;
    });
    persistModelPreference(selectedModel, normalized);
  };

  const handleSendMessage = async (text: string, targetChatId?: string) => {
    const resolvedChatId = targetChatId || activeChatId;
    if (!resolvedChatId) return;
    markActivelyWorking();
    const tempUserId = `temp-user-${Date.now()}`;
    const tempAssistantId = `temp-stream-${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: tempUserId,
      chatId: resolvedChatId,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const optimisticAssistant: ChatMessage = {
      id: tempAssistantId,
      chatId: resolvedChatId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      reasoningSteps: [],
    };
    setMessagesMap((prev) => ({
      ...prev,
      [resolvedChatId]: [
        ...(prev[resolvedChatId] || []),
        optimisticMsg,
        optimisticAssistant,
      ],
    }));
    setSending(true);
    setStreamingMessageId(tempAssistantId);
    setStreamStatusText('');

    const payloadBody = JSON.stringify({
      text,
      language,
      model: selectedModel,
      reasoningEffort,
      ...(resolvedChatId === 'tool-telegram' && selectedTelegramChatId !== undefined
        ? { selectedTelegramChatId }
        : {}),
    });

    try {
      const res = await fetch(
        `/api/chats/${encodeURIComponent(resolvedChatId)}/messages/stream`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: payloadBody,
        },
      );

      if (!res.ok || !res.body) {
        let errText =
          language === 'ru'
            ? 'Не удалось получить потоковый ответ от сервера'
            : 'Failed to receive streaming response from server';
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson.error) errText = errJson.error;
        } catch {
          // ignore
        }
        setMessagesMap((prev) => ({
          ...prev,
          [resolvedChatId]: (prev[resolvedChatId] || []).map((m) =>
            m.id === tempAssistantId ? { ...m, content: errText } : m,
          ),
        }));
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentUserMsgId = tempUserId;
      let currentAssistantId = tempAssistantId;
      let finalMutatedState = false;
      let gotTerminalEvent = false;

      const handleSsePayload = (rawJson: string) => {
        if (!rawJson.trim()) return;
        let ev: {
          type?: string;
          userMessage?: ChatMessage;
          assistantMessage?: ChatMessage;
          chat?: ChatSession;
          mutatedState?: boolean;
          streamMessageId?: string;
          delta?: string;
          content?: string;
          text?: string;
          step?: ReasoningStep;
        };
        try {
          ev = JSON.parse(rawJson);
        } catch {
          return;
        }

        if (ev.type === 'start' && ev.userMessage) {
          const savedUser = ev.userMessage;
          const nextStreamId = ev.streamMessageId || currentAssistantId;
          const prevUserId = currentUserMsgId;
          const prevAsstId = currentAssistantId;
          currentUserMsgId = savedUser.id;
          currentAssistantId = nextStreamId;
          setStreamingMessageId(nextStreamId);
          setMessagesMap((prev) => ({
            ...prev,
            [resolvedChatId]: (prev[resolvedChatId] || []).map((m) => {
              if (m.id === prevUserId) return savedUser;
              if (m.id === prevAsstId) return { ...m, id: nextStreamId };
              return m;
            }),
          }));
          return;
        }

        if (ev.type === 'status' && typeof ev.text === 'string') {
          setStreamStatusText(ev.text);
          return;
        }

        if (ev.type === 'step' && ev.step) {
          const nextStep = ev.step;
          setStreamStatusText('');
          setMessagesMap((prev) => ({
            ...prev,
            [resolvedChatId]: (prev[resolvedChatId] || []).map((m) =>
              m.id === currentAssistantId
                ? {
                    ...m,
                    reasoningSteps: [...(m.reasoningSteps || []), nextStep],
                  }
                : m,
            ),
          }));
          return;
        }

        if (ev.type === 'delta' && typeof ev.delta === 'string') {
          const piece = ev.delta;
          setStreamStatusText('');
          setMessagesMap((prev) => ({
            ...prev,
            [resolvedChatId]: (prev[resolvedChatId] || []).map((m) =>
              m.id === currentAssistantId
                ? { ...m, content: `${m.content}${piece}` }
                : m,
            ),
          }));
          return;
        }

        if (ev.type === 'replace' && typeof ev.content === 'string') {
          const nextContent = ev.content;
          setMessagesMap((prev) => ({
            ...prev,
            [resolvedChatId]: (prev[resolvedChatId] || []).map((m) =>
              m.id === currentAssistantId ? { ...m, content: nextContent } : m,
            ),
          }));
          return;
        }

        if ((ev.type === 'done' || ev.type === 'error') && ev.assistantMessage) {
          gotTerminalEvent = true;
          finalMutatedState = Boolean(ev.mutatedState);
          const finalUser = ev.userMessage;
          const finalAssistant = ev.assistantMessage;
          setMessagesMap((prev) => {
            const list = prev[resolvedChatId] || [];
            let replacedAssistant = false;
            const nextList = list.map((m) => {
              if (finalUser && (m.id === currentUserMsgId || m.id === tempUserId)) {
                return finalUser;
              }
              if (m.id === currentAssistantId || m.id === tempAssistantId) {
                replacedAssistant = true;
                return finalAssistant;
              }
              return m;
            });
            if (!replacedAssistant) {
              nextList.push(finalAssistant);
            }
            return { ...prev, [resolvedChatId]: nextList };
          });
          if (ev.chat) {
            const updatedChat = ev.chat;
            setChats((prev) =>
              prev.map((c) => (c.id === updatedChat.id ? updatedChat : c)),
            );
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          const dataLines = chunk
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart());
          if (dataLines.length > 0) {
            handleSsePayload(dataLines.join('\n'));
          }
        }
      }

      if (buffer.trim()) {
        const dataLines = buffer
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart());
        if (dataLines.length > 0) {
          handleSsePayload(dataLines.join('\n'));
        }
      }

      if (!gotTerminalEvent) {
        await fetchBootstrap(true);
      } else if (finalMutatedState) {
        await fetchBootstrap(true);
        setWorkspaceRefreshSignal((n) => n + 1);
      } else {
        await refreshLogsOnly();
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setMessagesMap((prev) => ({
        ...prev,
        [resolvedChatId]: (prev[resolvedChatId] || []).map((m) =>
          m.id === tempAssistantId || m.id.startsWith('stream-')
            ? {
                ...m,
                content:
                  m.content ||
                  (language === 'ru'
                    ? `Ошибка соединения: ${errMsg}`
                    : `Connection error: ${errMsg}`),
              }
            : m,
        ),
      }));
    } finally {
      setSending(false);
      setStreamingMessageId(null);
      setStreamStatusText('');
    }
  };

  const handleSubmitForm = async (
    formId: string,
    action: 'submit' | 'cancel',
    values?: Record<string, string | number | boolean>,
  ) => {
    if (!activeChatId) return;
    markActivelyWorking();
    const res = await fetch(
      `/api/chats/${encodeURIComponent(activeChatId)}/forms/${encodeURIComponent(formId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, values }),
      },
    );
    const data = (await res.json()) as {
      updatedMessage?: ChatMessage;
      replyMessage?: ChatMessage;
      mutatedState?: boolean;
    };
    setMessagesMap((prev) => {
      const list = (prev[activeChatId] || []).map((m) =>
        m.id === data.updatedMessage?.id ? data.updatedMessage : m,
      );
      if (data.replyMessage) list.push(data.replyMessage);
      return { ...prev, [activeChatId]: list };
    });
    if (data.mutatedState) {
      await fetchBootstrap(true);
      setWorkspaceRefreshSignal((n) => n + 1);
    } else {
      await refreshLogsOnly();
    }
  };

  const handleClearLogs = async () => {
    const res = await fetch('/api/logs', { method: 'DELETE' });
    const data = (await res.json()) as { logs: DecisionCostLogEntry[] };
    setLogs(data.logs || []);
  };

  const activeChat = chats.find((c) => c.id === activeChatId);
  const activeMessages = messagesMap[activeChatId] || [];

  const activeContextLabel = activeChat
    ? activeChat.kind === 'tool' && activeChat.toolId
      ? I18N[language].tools[activeChat.toolId]
      : activeChat.title
    : '';

  const activeCallModel =
    settings && isCallModelId(settings.callModel)
      ? settings.callModel
      : DEFAULT_CALL_MODEL;
  const activeCallModelMeta =
    CALL_MODELS.find((m) => m.id === activeCallModel) || CALL_MODELS[0];
  const activeCallModelLabel =
    language === 'en' ? activeCallModelMeta.labelEn : activeCallModelMeta.labelRu;

  const {
    callState,
    callDurationSec,
    callError,
    clearCallError,
    toggleCall,
  } = useLiveCall({ callModel: activeCallModel, language });

  useEffect(() => {
    if (callState !== 'idle') {
      markActivelyWorking();
    }
  }, [callState, markActivelyWorking]);

  if (loading || !settings) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        <span>
          {language === 'ru'
            ? 'Загрузка рабочего пространства...'
            : 'Loading workspace...'}
        </span>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <HeaderBar
        language={language}
        onLanguageChange={setLanguage}
        theme={theme}
        onThemeToggle={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        viewMode={viewMode}
        activeContextLabel={activeContextLabel}
        callState={callState}
        callDurationSec={callDurationSec}
        callModelLabel={activeCallModelLabel}
        onCallToggle={toggleCall}
      />

      {callError && (
        <div
          role="alert"
          className="px-4 py-1.5 bg-red-50 dark:bg-red-950/70 border-b border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="truncate">{callError}</span>
          <button
            type="button"
            onClick={clearCallError}
            aria-label={language === 'ru' ? 'Закрыть' : 'Dismiss'}
            className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/60 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div ref={containerRef} className="relative flex-1 flex overflow-hidden min-h-0">
        {/* Left Navigation Column (18% initial, 64px clickable icon rail during active work + smooth left-edge drawer) */}
        <LeftSidebar
          language={language}
          widthPercent={leftWidthPct}
          expandedWidthPx={leftExpandedWidthPx}
          collapsed={leftCollapsed}
          railActive={railActive}
          overlayOpen={overlayOpen}
          isResizing={isResizing}
          onHoverChange={setLeftHovered}
          onHoldOpenChange={setLeftHoldOpen}
          leftTab={leftTab}
          onLeftTabChange={handleLeftTabChange}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          chats={chats}
          activeChatId={activeChatId}
          onSelectChat={handleSelectChat}
          onSelectTool={handleSelectTool}
          onCreateChat={handleCreateChat}
          onRenameChat={handleRenameChat}
          onDeleteChat={handleDeleteChat}
        />

        {/* Dynamic Resizer 1 + Curved Bulge Collapse Button */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={() => startDrag('left')}
          className={`relative w-1 shrink-0 overflow-visible bg-transparent transition-colors ${
            leftCollapsed || railActive
              ? 'cursor-default'
              : 'cursor-col-resize hover:bg-blue-500/40 active:bg-blue-600'
          }`}
        >
          <button
            type="button"
            data-testid="collapse-left-btn"
            aria-label={
              leftCollapsed
                ? language === 'ru'
                  ? 'Развернуть список чатов'
                  : 'Expand chat list'
                : language === 'ru'
                  ? 'Свернуть список чатов'
                  : 'Collapse chat list'
            }
            title={
              leftCollapsed
                ? language === 'ru'
                  ? 'Развернуть список чатов'
                  : 'Expand chat list'
                : language === 'ru'
                  ? 'Свернуть список чатов'
                  : 'Collapse chat list'
            }
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setLeftCollapsed((prev) => !prev);
            }}
            className="absolute left-full top-1/2 -translate-y-1/2 z-30 h-10 w-5 rounded-r-full border border-l-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 shadow-sm flex items-center justify-center transition-colors cursor-pointer"
          >
            {leftCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5" />
            ) : (
              <ChevronLeft className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {viewMode === 'admin' ? (
          <AdminLogsView
            language={language}
            logs={logs}
            onRefresh={refreshLogsOnly}
            onClearLogs={handleClearLogs}
            onBack={() => setViewMode('workspace')}
          />
        ) : viewMode === 'settings' ? (
          <SettingsView
            language={language}
            settings={settings}
            onSettingsUpdated={(next) => {
              setSettings(next);
              setWorkspaceRefreshSignal((n) => n + 1);
            }}
            onLogRefresh={refreshLogsOnly}
            onBack={() => setViewMode('workspace')}
          />
        ) : (
          <>
            {/* Center Chat Column (20% initial, resizable + smoothly collapsible) */}
            <CenterChatPane
              language={language}
              widthPercent={centerWidthPct}
              collapsed={centerCollapsed}
              isResizing={isResizing}
              chat={activeChat}
              messages={activeMessages}
              draft={activeChatId ? draftsByChatId[activeChatId] || '' : ''}
              draftsByChatId={draftsByChatId}
              onDraftChange={handleDraftChange}
              availableModels={availableDialogModels}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              apiBaseUrl={settings.openaiBaseUrl}
              reasoningEffort={reasoningEffort}
              onReasoningChange={handleReasoningChange}
              sending={sending}
              streamingMessageId={streamingMessageId}
              streamStatusText={streamStatusText}
              onSendMessage={handleSendMessage}
              onSubmitForm={handleSubmitForm}
            />

            {/* Dynamic Resizer 2 + Curved Bulge Collapse Button */}
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={() => startDrag('center')}
              className={`relative w-1 shrink-0 overflow-visible bg-transparent transition-colors ${
                centerCollapsed
                  ? 'cursor-default'
                  : 'cursor-col-resize hover:bg-blue-500/40 active:bg-blue-600'
              }`}
            >
              <button
                type="button"
                data-testid="collapse-center-btn"
                aria-label={
                  centerCollapsed
                    ? language === 'ru'
                      ? 'Развернуть чат'
                      : 'Expand chat'
                    : language === 'ru'
                      ? 'Свернуть чат'
                      : 'Collapse chat'
                }
                title={
                  centerCollapsed
                    ? language === 'ru'
                      ? 'Развернуть чат'
                      : 'Expand chat'
                    : language === 'ru'
                      ? 'Свернуть чат'
                      : 'Collapse chat'
                }
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setCenterCollapsed((prev) => !prev);
                }}
                className="absolute left-full top-1/2 -translate-y-1/2 z-30 h-10 w-5 rounded-r-full border border-l-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 shadow-sm flex items-center justify-center transition-colors cursor-pointer"
              >
                {centerCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Right Workspace Column (~62% remaining) */}
            <main
              onPointerDown={markActivelyWorking}
              onFocusCapture={markActivelyWorking}
              className="flex-1 min-w-0 h-full overflow-hidden bg-white dark:bg-slate-900"
            >
              {activeChat?.kind === 'tool' && activeChat.toolId === 'tasks' ? (
                <TasksWorkspace
                  language={language}
                  todoistConfigured={settings.hasTodoistToken}
                  suggestedTasks={suggestedTasks}
                  refreshSignal={workspaceRefreshSignal}
                  onOpenSettings={() => setViewMode('settings')}
                  onSuggestedUpdated={setSuggestedTasks}
                  onLogRefresh={refreshLogsOnly}
                />
              ) : activeChat?.kind === 'tool' && activeChat.toolId === 'calendar' ? (
                <CalendarWorkspace
                  language={language}
                  googleConnected={settings.googleConnected}
                  refreshSignal={workspaceRefreshSignal}
                  onOpenSettings={() => setViewMode('settings')}
                  onLogRefresh={refreshLogsOnly}
                />
              ) : activeChat?.kind === 'tool' && activeChat.toolId === 'documents' ? (
                <DocumentsWorkspace
                  language={language}
                  documents={documents}
                  ragChunkCount={ragChunkCount}
                  onDocumentsChange={(nextDocs, nextChunks) => {
                    setDocuments(nextDocs);
                    setRagChunkCount(nextChunks);
                  }}
                  onLogRefresh={refreshLogsOnly}
                />
              ) : activeChat?.kind === 'tool' && activeChat.toolId === 'meetings' ? (
                <MeetingsWorkspace
                  language={language}
                  meetings={meetings}
                  onMeetingsUpdated={(payload) => {
                    setMeetings(payload.meetings);
                    if (payload.suggestedTasks) {
                      setSuggestedTasks(payload.suggestedTasks);
                    }
                    if (payload.meetingsChatMessages) {
                      setMessagesMap((prev) => ({
                        ...prev,
                        'tool-meetings': payload.meetingsChatMessages!,
                      }));
                    }
                    if (payload.ragChunkCount !== undefined) {
                      setRagChunkCount(payload.ragChunkCount);
                    }
                  }}
                  onLogRefresh={refreshLogsOnly}
                />
              ) : activeChat?.kind === 'tool' && activeChat.toolId === 'telegram' ? (
                <TelegramWorkspace
                  language={language}
                  settings={settings}
                  selectedChatId={selectedTelegramChatId}
                  onSelectChatId={setSelectedTelegramChatId}
                  selectedModel={selectedModel}
                  reasoningEffort={reasoningEffort}
                  refreshSignal={workspaceRefreshSignal}
                  onOpenSettings={() => setViewMode('settings')}
                  onSuggestedUpdated={setSuggestedTasks}
                  onChatMessagesUpdated={(nextMsgs) =>
                    setMessagesMap((prev) => ({
                      ...prev,
                      'tool-telegram': nextMsgs,
                    }))
                  }
                  onRagCountUpdated={setRagChunkCount}
                  onLogRefresh={refreshLogsOnly}
                />
              ) : (
                <GeneralArtifactsView
                  language={language}
                  chatTitle={activeChat?.title || ''}
                  messages={activeMessages}
                />
              )}
            </main>
          </>
        )}
      </div>
    </div>
  );
}
