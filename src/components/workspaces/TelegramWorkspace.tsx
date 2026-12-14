import {
  Bot,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatChunkCount } from '../../i18n';
import type {
  ChatMessage,
  Language,
  ReasoningEffort,
  SettingsStatus,
  SuggestedTask,
  TelegramGroup,
  TelegramMessageItem,
} from '../../types';

interface TelegramWorkspaceProps {
  language: Language;
  settings: SettingsStatus;
  selectedChatId?: number;
  onSelectChatId: (chatId: number | undefined) => void;
  selectedModel: string;
  reasoningEffort: ReasoningEffort;
  refreshSignal: number;
  onOpenSettings: () => void;
  onSuggestedUpdated: (items: SuggestedTask[]) => void;
  onChatMessagesUpdated: (messages: ChatMessage[]) => void;
  onRagCountUpdated: (count: number) => void;
  onLogRefresh: () => void;
}

interface TelegramStateResponse {
  configured: boolean;
  verified: boolean;
  botName: string;
  botUsername: string;
  groups: TelegramGroup[];
  selectedChatId: number | null;
  messages: TelegramMessageItem[];
  suggestedTasks: SuggestedTask[];
  ragChunkCount: number;
}

const CHAT_TYPE_LABELS: Record<TelegramGroup['type'], { ru: string; en: string }> = {
  group: { ru: 'Группа', en: 'Group' },
  supergroup: { ru: 'Супергруппа', en: 'Supergroup' },
  private: { ru: 'Личный чат', en: 'Private' },
  channel: { ru: 'Канал', en: 'Channel' },
};

function formatMessageTime(iso: string, language: Language): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(language === 'ru' ? 'ru-RU' : 'en-US', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TelegramWorkspace({
  language,
  settings,
  selectedChatId,
  onSelectChatId,
  selectedModel,
  reasoningEffort,
  refreshSignal,
  onOpenSettings,
  onSuggestedUpdated,
  onChatMessagesUpdated,
  onRagCountUpdated,
  onLogRefresh,
}: TelegramWorkspaceProps) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(settings.hasTelegramToken);
  const [groups, setGroups] = useState<TelegramGroup[]>([]);
  const [messages, setMessages] = useState<TelegramMessageItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [sending, setSending] = useState(false);
  const [composeText, setComposeText] = useState('');
  const [sendMode, setSendMode] = useState<'agent' | 'bot'>('agent');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

  const selectedChatIdRef = useRef<number | undefined>(selectedChatId);
  selectedChatIdRef.current = selectedChatId;

  const fetchState = useCallback(
    async (chatIdOverride?: number) => {
      const targetId = chatIdOverride ?? selectedChatIdRef.current;
      const qs = targetId !== undefined ? `?chatId=${encodeURIComponent(String(targetId))}` : '';
      try {
        const res = await fetch(`/api/telegram/state${qs}`);
        if (!res.ok) return;
        const data = (await res.json()) as TelegramStateResponse;
        setConfigured(data.configured);
        setGroups(data.groups || []);
        setMessages(data.messages || []);
        if (data.selectedChatId !== null && data.selectedChatId !== selectedChatIdRef.current) {
          onSelectChatId(data.selectedChatId);
        }
        if (data.suggestedTasks) {
          onSuggestedUpdated(data.suggestedTasks);
        }
        if (typeof data.ragChunkCount === 'number') {
          onRagCountUpdated(data.ragChunkCount);
        }
      } finally {
        setLoading(false);
      }
    },
    [onRagCountUpdated, onSelectChatId, onSuggestedUpdated],
  );

  useEffect(() => {
    void fetchState(selectedChatId);
  }, [fetchState, selectedChatId, refreshSignal]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void fetchState();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [fetchState]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedChatId]);

  const activeGroup = groups.find((g) => g.chatId === selectedChatId) || groups[0] || null;

  const handleManualSync = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await fetch('/api/telegram/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: activeGroup?.chatId,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        newMessagesCount?: number;
        discoveredGroupsCount?: number;
        groups?: TelegramGroup[];
        selectedChatId?: number | null;
        messages?: TelegramMessageItem[];
        suggestedTasks?: SuggestedTask[];
        ragChunkCount?: number;
      };
      if (!res.ok || !data.ok) {
        setNotice({
          ok: false,
          text:
            data.error ||
            (language === 'ru'
              ? 'Не удалось обновить Telegram'
              : 'Failed to sync Telegram'),
        });
        return;
      }
      if (data.groups) setGroups(data.groups);
      if (data.messages) setMessages(data.messages);
      if (data.selectedChatId !== undefined && data.selectedChatId !== null) {
        onSelectChatId(data.selectedChatId);
      }
      if (data.suggestedTasks) onSuggestedUpdated(data.suggestedTasks);
      if (typeof data.ragChunkCount === 'number') onRagCountUpdated(data.ragChunkCount);
      setNotice({
        ok: true,
        text:
          language === 'ru'
            ? `Синхронизация завершена: новых сообщений ${data.newMessagesCount ?? 0}`
            : `Synced: ${data.newMessagesCount ?? 0} new messages`,
      });
      onLogRefresh();
    } finally {
      setSyncing(false);
    }
  };

  const handleAnalyzeGroup = async () => {
    if (!activeGroup) return;
    setAnalyzing(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/telegram/groups/${activeGroup.chatId}/analyze`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        proposedTasks?: SuggestedTask[];
        groups?: TelegramGroup[];
        messages?: TelegramMessageItem[];
        suggestedTasks?: SuggestedTask[];
        ragChunkCount?: number;
      };
      if (!res.ok || !data.ok) {
        setNotice({
          ok: false,
          text:
            data.error ||
            (language === 'ru'
              ? 'Ошибка анализа переписки'
              : 'Failed to analyze chat messages'),
        });
        return;
      }
      if (data.groups) setGroups(data.groups);
      if (data.messages) setMessages(data.messages);
      if (data.suggestedTasks) onSuggestedUpdated(data.suggestedTasks);
      if (typeof data.ragChunkCount === 'number') onRagCountUpdated(data.ragChunkCount);
      const count = data.proposedTasks?.length ?? 0;
      setNotice({
        ok: true,
        text:
          count > 0
            ? language === 'ru'
              ? `Найдено поручений: ${count}. Добавлены в «Предлагаемые задачи» и отправлены в Telegram с кнопками.`
              : `Found ${count} action item(s). Added to "Suggested tasks" and posted to Telegram with approval buttons.`
            : language === 'ru'
              ? 'Новых явных поручений в последних сообщениях не обнаружено.'
              : 'No new explicit action items found in recent messages.',
      });
      onLogRefresh();
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = composeText.trim();
    if (!clean || !activeGroup) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/telegram/groups/${activeGroup.chatId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: clean,
          viaAgent: sendMode === 'agent',
          language,
          model: selectedModel,
          reasoningEffort,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        groups?: TelegramGroup[];
        messages?: TelegramMessageItem[];
        assistantMessage?: ChatMessage;
        telegramChatMessages?: ChatMessage[];
        suggestedTasks?: SuggestedTask[];
        ragChunkCount?: number;
      };
      if (!res.ok || !data.ok) {
        setNotice({
          ok: false,
          text:
            data.error ||
            (language === 'ru'
              ? 'Не удалось отправить сообщение'
              : 'Failed to send message'),
        });
        return;
      }
      setComposeText('');
      if (data.groups) setGroups(data.groups);
      if (data.messages) setMessages(data.messages);
      if (data.telegramChatMessages) onChatMessagesUpdated(data.telegramChatMessages);
      if (data.suggestedTasks) onSuggestedUpdated(data.suggestedTasks);
      if (typeof data.ragChunkCount === 'number') onRagCountUpdated(data.ragChunkCount);
      setNotice({
        ok: true,
        text:
          sendMode === 'agent'
            ? data.assistantMessage?.content ||
              (language === 'ru'
                ? 'AI-агент обработал запрос.'
                : 'AI agent processed the request.')
            : language === 'ru'
              ? 'Сообщение отправлено в Telegram.'
              : 'Message sent to Telegram.',
      });
      onLogRefresh();
    } finally {
      setSending(false);
    }
  };

  if (!configured && groups.length === 0 && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 flex items-center justify-center mb-4">
          <Send className="w-6 h-6 text-blue-600 dark:text-blue-400" />
        </div>
        <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
          {language === 'ru'
            ? 'Telegram-бот не подключен'
            : 'Telegram bot is not connected'}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mt-1.5 leading-relaxed">
          {language === 'ru'
            ? 'Укажите название и токен Telegram-бота в настройках, чтобы видеть группы, читать и отправлять сообщения через AI-агента и предлагать задачи в Todoist прямо из переписки.'
            : 'Enter your Telegram bot name and token in Settings to view groups, read and send messages via the AI agent, and propose Todoist tasks directly from conversations.'}
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>{language === 'ru' ? 'Открыть настройки' : 'Open settings'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="@container h-full min-w-0 flex flex-col overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 @[540px]:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0 bg-white dark:bg-slate-900">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              Telegram
            </h2>
            {(settings.telegramBotName || settings.telegramBotUsername) && (
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                {settings.telegramBotName}
                {settings.telegramBotUsername ? ` (@${settings.telegramBotUsername})` : ''}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {language === 'ru'
              ? 'Сообщения групп индексируются в RAG-базу · Задачи предлагаются в «Предлагаемые задачи» и в Telegram'
              : 'Group messages are indexed in RAG · Action items are added to "Suggested tasks" and posted to Telegram'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeGroup && (
            <button
              type="button"
              data-testid="telegram-analyze-btn"
              disabled={analyzing}
              onClick={handleAnalyzeGroup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
            >
              {analyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{language === 'ru' ? 'Найти задачи (AI)' : 'Find tasks (AI)'}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="telegram-sync-btn"
            disabled={syncing}
            onClick={handleManualSync}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{language === 'ru' ? 'Обновить' : 'Sync'}</span>
          </button>
        </div>
      </div>

      {/* Main Split Body: Left Group List + Right Messages Feed */}
      <div className="flex-1 flex flex-col @[540px]:flex-row min-h-0 overflow-hidden">
        {/* Groups Sidebar */}
        <div className="w-full @[540px]:w-52 @[700px]:w-64 max-h-44 @[540px]:max-h-none shrink-0 border-b @[540px]:border-b-0 @[540px]:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-3 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/40">
          <div className="px-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            {language === 'ru' ? `Группы и чаты (${groups.length})` : `Groups & chats (${groups.length})`}
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : groups.length === 0 ? (
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 space-y-2 leading-relaxed">
              <p>
                {language === 'ru'
                  ? 'Бот пока не обнаружил ни одной группы или переписки.'
                  : 'No groups or conversations discovered by the bot yet.'}
              </p>
              <p className="text-[11px]">
                {language === 'ru'
                  ? 'Добавьте бота в Telegram-группу, отправьте туда сообщение (или напишите боту в личку) и нажмите «Обновить».'
                  : 'Add the bot to a Telegram group, send a message there (or DM the bot), and click Sync.'}
              </p>
            </div>
          ) : (
            groups.map((grp) => {
              const active = activeGroup?.chatId === grp.chatId;
              const typeLabel = CHAT_TYPE_LABELS[grp.type]?.[language] || grp.type;
              return (
                <button
                  key={grp.chatId}
                  type="button"
                  data-testid={`telegram-group-${grp.chatId}`}
                  onClick={() => onSelectChatId(grp.chatId)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-900 border-blue-300 dark:border-blue-800 shadow-xs'
                      : 'border-transparent hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Users className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {grp.title}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400 mt-1">
                    <span className="truncate">{typeLabel}</span>
                    <span className="font-mono tabular-nums shrink-0">
                      {grp.messageCount} · {formatChunkCount(grp.indexedChunkCount, language)}
                    </span>
                  </div>
                  {grp.lastMessagePreview && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                      {grp.lastMessagePreview}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Right Conversation & AI Composer */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white dark:bg-slate-900">
          {activeGroup ? (
            <>
              {/* Group Subheader */}
              <div className="px-5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquareText className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {activeGroup.title}
                  </span>
                  {activeGroup.username && (
                    <span className="text-xs font-mono text-slate-400 truncate">
                      @{activeGroup.username}
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                  chatId: {activeGroup.chatId}
                </div>
              </div>

              {/* Status Banner */}
              {notice && (
                <div
                  className={`mx-5 mt-3 px-3.5 py-2 rounded-lg border text-xs shrink-0 ${
                    notice.ok
                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                      : 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                  }`}
                >
                  {notice.text}
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400">
                    <p>
                      {language === 'ru'
                        ? 'В этой группе пока нет сообщений, полученных ботом.'
                        : 'No messages received by the bot in this group yet.'}
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`p-3 rounded-xl border ${
                        msg.fromBot
                          ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-200/80 dark:border-blue-900/70'
                          : 'bg-slate-50/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          {msg.fromBot && <Bot className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {msg.senderName}
                          </span>
                          {msg.senderUsername && (
                            <span className="text-[11px] font-mono text-slate-400 truncate">
                              @{msg.senderUsername}
                            </span>
                          )}
                          {msg.fromBot && (
                            <span className="px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-[10px] font-medium text-blue-600 dark:text-blue-400">
                              {language === 'ru' ? 'Бот' : 'Bot'}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {formatMessageTime(msg.createdAt, language)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                        {msg.text}
                      </p>
                    </div>
                  ))
                )}
                <div ref={feedEndRef} />
              </div>

              {/* Send Message Composer */}
              <form
                onSubmit={handleSend}
                className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5 shrink-0"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setSendMode('agent')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        sendMode === 'agent'
                          ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {language === 'ru' ? 'Через AI-агента' : 'Via AI agent'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSendMode('bot')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        sendMode === 'bot'
                          ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {language === 'ru' ? 'От имени бота' : 'As bot'}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {language === 'ru'
                      ? 'В Telegram боту можно писать напрямую: «Создай задачу подготовить отчёт к пятнице»'
                      : 'In Telegram you can message the bot directly: "Create a task to prepare the report by Friday"'}
                  </span>
                </div>

                <div className="flex flex-wrap items-end gap-2">
                  <textarea
                    rows={2}
                    data-testid="telegram-compose-input"
                    value={composeText}
                    onChange={(e) => setComposeText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend(e);
                      }
                    }}
                    placeholder={
                      sendMode === 'agent'
                        ? language === 'ru'
                          ? 'Поручение AI-агенту (напр.: «Напомни команде про релиз» или «Перескажи обсуждение»)...'
                          : 'Ask the AI agent (e.g. "Remind the team about the release" or "Summarize the thread")...'
                        : language === 'ru'
                          ? 'Текст сообщения для отправки в выбранную группу...'
                          : 'Message text to send to the selected group...'
                    }
                    className="flex-1 min-w-[150px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 resize-none"
                  />
                  <button
                    type="submit"
                    data-testid="telegram-send-btn"
                    disabled={sending || !composeText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shrink-0"
                  >
                    {sending ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{language === 'ru' ? 'Отправить' : 'Send'}</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-slate-400 p-6 text-center">
              {language === 'ru'
                ? 'Выберите группу слева или добавьте бота в чат Telegram, чтобы начать работу.'
                : 'Select a group on the left or add the bot to a Telegram chat to get started.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
