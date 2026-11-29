import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminLogsView } from './components/AdminLogsView';
import { CenterChatPane } from './components/CenterChatPane';
import { HeaderBar } from './components/HeaderBar';
import { LeftSidebar } from './components/LeftSidebar';
import { SettingsView } from './components/SettingsView';
import { CalendarWorkspace } from './components/workspaces/CalendarWorkspace';
import { DocumentsWorkspace } from './components/workspaces/DocumentsWorkspace';
import { GeneralArtifactsView } from './components/workspaces/GeneralArtifactsView';
import { MeetingsWorkspace } from './components/workspaces/MeetingsWorkspace';
import { TasksWorkspace } from './components/workspaces/TasksWorkspace';
import { TelegramWorkspace } from './components/workspaces/TelegramWorkspace';
import { I18N } from './i18n';
import { isDialogModelId, isReasoningEffort } from './models';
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

export default function App() {
  const [language, setLanguage] = useState<Language>('ru');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [viewMode, setViewMode] = useState<ActiveViewMode>('workspace');
  const [leftTab, setLeftTab] = useState<LeftTab>('chats');

  // Dynamic column widths: 18% left, 20% center, ~62% right
  const [leftWidthPct, setLeftWidthPct] = useState(18);
  const [centerWidthPct, setCenterWidthPct] = useState(20);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingDivider = useRef<'left' | 'center' | null>(null);
  const lastGeneralChatIdRef = useRef<string>('');
  const lastToolChatIdRef = useRef<string>('tool-tasks');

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
  const [workspaceRefreshSignal, setWorkspaceRefreshSignal] = useState(0);
  const [draftsByChatId, setDraftsByChatId] = useState<Record<string, string>>({});
  const [selectedModel, setSelectedModel] = useState<DialogModelId>('gpt-6-luna');
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>('medium');
  const [selectedTelegramChatId, setSelectedTelegramChatId] = useState<number | undefined>(
    undefined,
  );
  const modelPrefsTouchedRef = useRef(false);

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
      if (!modelPrefsTouchedRef.current) {
        if (isDialogModelId(data.settings.openaiModel)) {
          setSelectedModel(data.settings.openaiModel);
        }
        if (isReasoningEffort(data.settings.reasoningEffort)) {
          setReasoningEffort(data.settings.reasoningEffort);
        }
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
        const nextCenter = xPct - leftWidthPct;
        const clamped = Math.max(15, Math.min(42, nextCenter));
        setCenterWidthPct(Number(clamped.toFixed(2)));
      }
    };

    const onPointerUp = () => {
      draggingDivider.current = null;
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
  }, [leftWidthPct]);

  const startDrag = (which: 'left' | 'center') => {
    draggingDivider.current = which;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleLeftTabChange = (tab: LeftTab) => {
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
    lastGeneralChatIdRef.current = chatId;
    setActiveChatId(chatId);
    setLeftTab('chats');
    setViewMode('workspace');
  };

  const handleSelectTool = (toolId: ToolContextId) => {
    const targetId = `tool-${toolId}`;
    lastToolChatIdRef.current = targetId;
    setActiveChatId(targetId);
    setLeftTab('tools');
    setViewMode('workspace');
  };

  const handleCreateChat = async () => {
    const res = await fetch('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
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

  const handleDraftChange = useCallback((chatId: string, value: string) => {
    setDraftsByChatId((prev) => {
      if (prev[chatId] === value) return prev;
      return { ...prev, [chatId]: value };
    });
  }, []);

  const handleSelectModel = (model: DialogModelId) => {
    modelPrefsTouchedRef.current = true;
    setSelectedModel(model);
  };

  const handleReasoningChange = (effort: ReasoningEffort) => {
    modelPrefsTouchedRef.current = true;
    setReasoningEffort(effort);
  };

  const handleSendMessage = async (text: string, targetChatId?: string) => {
    const resolvedChatId = targetChatId || activeChatId;
    if (!resolvedChatId) return;
    const tempId = `temp-${Date.now()}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      chatId: resolvedChatId,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessagesMap((prev) => ({
      ...prev,
      [resolvedChatId]: [...(prev[resolvedChatId] || []), optimisticMsg],
    }));
    setSending(true);

    try {
      const res = await fetch(`/api/chats/${encodeURIComponent(resolvedChatId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          language,
          model: selectedModel,
          reasoningEffort,
          ...(resolvedChatId === 'tool-telegram' && selectedTelegramChatId !== undefined
            ? { selectedTelegramChatId }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        chat: ChatSession;
        mutatedState?: boolean;
      };
      setMessagesMap((prev) => {
        const current = (prev[resolvedChatId] || []).filter((m) => m.id !== tempId);
        return {
          ...prev,
          [resolvedChatId]: [...current, data.userMessage, data.assistantMessage],
        };
      });
      if (data.chat) {
        setChats((prev) =>
          prev.map((c) => (c.id === data.chat.id ? data.chat : c)),
        );
      }
      if (data.mutatedState) {
        await fetchBootstrap(true);
        setWorkspaceRefreshSignal((n) => n + 1);
      } else {
        await refreshLogsOnly();
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmitForm = async (
    formId: string,
    action: 'submit' | 'cancel',
    values?: Record<string, string | number | boolean>,
  ) => {
    if (!activeChatId) return;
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

  if (loading || !settings) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
        <span>Загрузка рабочего пространства...</span>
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
      />

      <div ref={containerRef} className="flex-1 flex overflow-hidden min-h-0">
        {/* Left Navigation Column (18% initial, resizable) */}
        <LeftSidebar
          language={language}
          widthPercent={leftWidthPct}
          leftTab={leftTab}
          onLeftTabChange={handleLeftTabChange}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          chats={chats}
          activeChatId={activeChatId}
          onSelectChat={handleSelectChat}
          onSelectTool={handleSelectTool}
          onCreateChat={handleCreateChat}
          onRenameChat={handleRenameChat}
          onDeleteChat={handleDeleteChat}
        />

        {/* Dynamic Resizer 1 */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={() => startDrag('left')}
          className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-blue-500/40 active:bg-blue-600 transition-colors"
        />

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
            {/* Center Chat Column (20% initial, resizable) */}
            <CenterChatPane
              language={language}
              widthPercent={centerWidthPct}
              chat={activeChat}
              messages={activeMessages}
              draft={activeChatId ? draftsByChatId[activeChatId] || '' : ''}
              draftsByChatId={draftsByChatId}
              onDraftChange={handleDraftChange}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              reasoningEffort={reasoningEffort}
              onReasoningChange={handleReasoningChange}
              sending={sending}
              onSendMessage={handleSendMessage}
              onSubmitForm={handleSubmitForm}
            />

            {/* Dynamic Resizer 2 */}
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={() => startDrag('center')}
              className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-blue-500/40 active:bg-blue-600 transition-colors"
            />

            {/* Right Workspace Column (~62% remaining) */}
            <main className="flex-1 min-w-0 h-full overflow-hidden bg-white dark:bg-slate-900">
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
