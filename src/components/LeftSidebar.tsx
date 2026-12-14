import {
  Activity,
  CalendarDays,
  CheckSquare,
  FileText,
  MessageSquare,
  MoreVertical,
  Pencil,
  Plus,
  Send,
  Settings,
  Trash2,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { I18N } from '../i18n';
import type {
  ActiveViewMode,
  ChatSession,
  Language,
  LeftTab,
  ToolContextId,
} from '../types';

interface LeftSidebarProps {
  language: Language;
  widthPercent: number;
  collapsed?: boolean;
  isResizing?: boolean;
  leftTab: LeftTab;
  onLeftTabChange: (tab: LeftTab) => void;
  viewMode: ActiveViewMode;
  onViewModeChange: (mode: ActiveViewMode) => void;
  chats: ChatSession[];
  activeChatId: string;
  onSelectChat: (chatId: string) => void;
  onSelectTool: (toolId: ToolContextId) => void;
  onCreateChat: () => void;
  onRenameChat: (chatId: string, title: string) => void;
  onDeleteChat: (chatId: string) => void;
}

const TOOL_ITEMS: Array<{ id: ToolContextId; icon: typeof CheckSquare }> = [
  { id: 'tasks', icon: CheckSquare },
  { id: 'calendar', icon: CalendarDays },
  { id: 'documents', icon: FileText },
  { id: 'meetings', icon: Users },
  { id: 'telegram', icon: Send },
];

export function LeftSidebar({
  language,
  widthPercent,
  collapsed = false,
  isResizing = false,
  leftTab,
  onLeftTabChange,
  viewMode,
  onViewModeChange,
  chats,
  activeChatId,
  onSelectChat,
  onSelectTool,
  onCreateChat,
  onRenameChat,
  onDeleteChat,
}: LeftSidebarProps) {
  const t = I18N[language];
  const [menuChatId, setMenuChatId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  const generalChats = chats.filter((c) => c.kind === 'general');

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuChatId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const commitRename = (chatId: string) => {
    const trimmed = renameValue.trim();
    if (trimmed) {
      onRenameChat(chatId, trimmed);
    }
    setRenamingId(null);
  };

  return (
    <aside
      aria-hidden={collapsed}
      style={{ width: collapsed ? '0%' : `${widthPercent}%` }}
      className={`h-full shrink-0 flex flex-col bg-white dark:bg-slate-900 select-none overflow-hidden ${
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
          collapsed ? 'min-w-[180px] opacity-0' : 'w-full min-w-0 opacity-100'
        }`}
      >
      {/* 2 Tabs: Chats | Tools */}
      <div className="shrink-0 px-2 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div
          role="tablist"
          aria-label="Sidebar tabs"
          className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={leftTab === 'chats' && viewMode === 'workspace'}
            onClick={() => {
              onLeftTabChange('chats');
              if (viewMode !== 'workspace') onViewModeChange('workspace');
            }}
            className={`min-w-0 flex items-center justify-center text-center px-1.5 py-1.5 text-xs font-medium rounded-md transition-colors truncate cursor-pointer ${
              leftTab === 'chats' && viewMode === 'workspace'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t.chatsTab}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={leftTab === 'tools' && viewMode === 'workspace'}
            onClick={() => {
              onLeftTabChange('tools');
              if (viewMode !== 'workspace') onViewModeChange('workspace');
            }}
            className={`min-w-0 flex items-center justify-center text-center px-1.5 py-1.5 text-xs font-medium rounded-md transition-colors truncate cursor-pointer ${
              leftTab === 'tools' && viewMode === 'workspace'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t.toolsTab}
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2 @[190px]:px-3 py-2.5">
        {leftTab === 'chats' ? (
          <div className="space-y-1.5">
            {generalChats.map((chat) => {
              const isActive = viewMode === 'workspace' && activeChatId === chat.id;
              const isRenaming = renamingId === chat.id;
              const isMenuOpen = menuChatId === chat.id;

              return (
                <div key={chat.id} className="relative group">
                  {isRenaming ? (
                    <input
                      autoFocus
                      value={renameValue}
                      onChange={(e) => setRenameValue(e.target.value)}
                      onBlur={() => commitRename(chat.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename(chat.id);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      className="w-full px-2.5 py-2 text-xs rounded-lg border border-blue-500 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none"
                    />
                  ) : (
                    <div
                      onClick={() => onSelectChat(chat.id)}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium border border-blue-200/80 dark:border-blue-800/70'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <MessageSquare
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <span className="truncate">{chat.title}</span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuChatId(isMenuOpen ? null : chat.id);
                        }}
                        aria-label="Chat options"
                        className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 opacity-70 group-hover:opacity-100 shrink-0 cursor-pointer"
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {isMenuOpen && (
                    <div
                      ref={menuRef}
                      className="absolute right-1 top-9 z-30 w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg py-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMenuChatId(null);
                          setRenamingId(chat.id);
                          setRenameValue(chat.title);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-blue-600" />
                        <span>{t.rename}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuChatId(null);
                          onDeleteChat(chat.id);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t.delete}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1">
            {TOOL_ITEMS.map(({ id, icon: Icon }) => {
              const targetChatId = `tool-${id}`;
              const isActive =
                viewMode === 'workspace' && activeChatId === targetChatId;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectTool(id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-white' : 'text-orange-500'
                    }`}
                  />
                  <span className="truncate">{t.tools[id]}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Actions: New Chat (in Chats tab) + Admin & Settings */}
      <div className="p-2 @[190px]:p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0 bg-white dark:bg-slate-900">
        {leftTab === 'chats' && (
          <button
            type="button"
            onClick={onCreateChat}
            className="w-full min-w-0 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border border-dashed border-blue-500/50 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-medium transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.newChat}</span>
          </button>
        )}

        <div className="grid grid-cols-1 @[185px]:grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              onViewModeChange(viewMode === 'admin' ? 'workspace' : 'admin')
            }
            className={`min-w-0 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-medium text-center transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'admin'
                ? 'bg-orange-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.admin}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onViewModeChange(viewMode === 'settings' ? 'workspace' : 'settings')
            }
            className={`min-w-0 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-medium text-center transition-colors whitespace-nowrap cursor-pointer ${
              viewMode === 'settings'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
            }`}
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.settings}</span>
          </button>
        </div>
      </div>
      </div>
    </aside>
  );
}
