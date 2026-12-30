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
  Users,
  Wrench,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { I18N } from '../i18n';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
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
  expandedWidthPx?: number | null;
  collapsed?: boolean;
  railActive?: boolean;
  overlayOpen?: boolean;
  isResizing?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  onHoldOpenChange?: (held: boolean) => void;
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

export const ICON_RAIL_WIDTH_PX = 64;

export function LeftSidebar({
  language,
  widthPercent,
  expandedWidthPx = null,
  collapsed = false,
  railActive = false,
  overlayOpen = false,
  isResizing = false,
  onHoverChange,
  onHoldOpenChange,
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

  const chatsScrollPosRef = useRef<{ top: number; atBottom: boolean }>({
    top: 0,
    atBottom: false,
  });
  const toolsScrollPosRef = useRef<{ top: number; atBottom: boolean }>({
    top: 0,
    atBottom: false,
  });
  const fullChatsRef = useRef<HTMLDivElement>(null);
  const railChatsRef = useRef<HTMLDivElement>(null);
  const drawerChatsRef = useRef<HTMLDivElement>(null);
  const fullToolsRef = useRef<HTMLDivElement>(null);
  const railToolsRef = useRef<HTMLDivElement>(null);
  const drawerToolsRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef(false);
  const syncRafRef = useRef<number | null>(null);

  const generalChats = chats.filter((c) => c.kind === 'general');

  const applySavedScroll = (
    el: HTMLDivElement | null,
    saved: { top: number; atBottom: boolean },
  ) => {
    if (!el) return;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    const targetTop = saved.atBottom ? max : Math.min(saved.top, max);
    if (Math.abs(el.scrollTop - targetTop) >= 0.5) {
      el.scrollTop = targetTop;
    }
  };

  const handleListScroll = (
    tab: LeftTab,
    sourceKey: 'full' | 'rail' | 'drawer',
    el: HTMLDivElement,
  ) => {
    if (syncingScrollRef.current) return;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    const saved = {
      top: el.scrollTop,
      atBottom: max > 0 && el.scrollTop >= max - 1,
    };
    const posRef = tab === 'chats' ? chatsScrollPosRef : toolsScrollPosRef;
    posRef.current = saved;

    const refs =
      tab === 'chats'
        ? {
            full: fullChatsRef.current,
            rail: railChatsRef.current,
            drawer: drawerChatsRef.current,
          }
        : {
            full: fullToolsRef.current,
            rail: railToolsRef.current,
            drawer: drawerToolsRef.current,
          };

    syncingScrollRef.current = true;
    (Object.keys(refs) as Array<'full' | 'rail' | 'drawer'>).forEach((key) => {
      if (key !== sourceKey) {
        applySavedScroll(refs[key], saved);
      }
    });
    if (syncRafRef.current !== null) {
      window.cancelAnimationFrame(syncRafRef.current);
    }
    syncRafRef.current = window.requestAnimationFrame(() => {
      syncingScrollRef.current = false;
      syncRafRef.current = null;
    });
  };

  useEffect(() => {
    return () => {
      if (syncRafRef.current !== null) {
        window.cancelAnimationFrame(syncRafRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    syncingScrollRef.current = true;
    if (leftTab === 'chats') {
      applySavedScroll(fullChatsRef.current, chatsScrollPosRef.current);
      applySavedScroll(railChatsRef.current, chatsScrollPosRef.current);
      applySavedScroll(drawerChatsRef.current, chatsScrollPosRef.current);
    } else {
      applySavedScroll(fullToolsRef.current, toolsScrollPosRef.current);
      applySavedScroll(railToolsRef.current, toolsScrollPosRef.current);
      applySavedScroll(drawerToolsRef.current, toolsScrollPosRef.current);
    }
    if (syncRafRef.current !== null) {
      window.cancelAnimationFrame(syncRafRef.current);
    }
    syncRafRef.current = window.requestAnimationFrame(() => {
      syncingScrollRef.current = false;
      syncRafRef.current = null;
    });
  }, [railActive, leftTab, overlayOpen, collapsed, generalChats.length]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuChatId(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    onHoldOpenChange?.(Boolean(menuChatId || renamingId));
  }, [menuChatId, renamingId, onHoldOpenChange]);

  useEffect(() => {
    if (railActive && !overlayOpen && menuChatId) {
      setMenuChatId(null);
    }
  }, [railActive, overlayOpen, menuChatId]);

  const commitRename = (chatId: string) => {
    const trimmed = renameValue.trim();
    if (trimmed) {
      onRenameChat(chatId, trimmed);
    }
    setRenamingId(null);
  };

  const fullDrawerWidthPx =
    expandedWidthPx && expandedWidthPx > 0 ? expandedWidthPx : 252;

  const structuralWidth = collapsed
    ? '0px'
    : railActive
      ? `${ICON_RAIL_WIDTH_PX}px`
      : expandedWidthPx && expandedWidthPx > 0
        ? `${expandedWidthPx}px`
        : `${widthPercent}%`;

  const renderFullPanelContent = (isDrawer: boolean) => (
    <div className="flex-1 min-h-0 w-full flex flex-col">
      {/* Top Tabs: Chats | Tools */}
      <div className="shrink-0 px-2.5 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div
          role="tablist"
          aria-label="Sidebar tabs"
          className="flex flex-nowrap gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={leftTab === 'chats' && viewMode === 'workspace'}
            aria-label={t.chatsTab}
            onClick={() => {
              onLeftTabChange('chats');
              if (viewMode !== 'workspace') onViewModeChange('workspace');
            }}
            className={`flex-1 min-w-0 h-8 px-1.5 flex items-center justify-center rounded-md text-xs font-medium overflow-hidden transition-colors duration-150 cursor-pointer ${
              leftTab === 'chats' && viewMode === 'workspace'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span className="truncate whitespace-nowrap">{t.chatsTab}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={leftTab === 'tools' && viewMode === 'workspace'}
            aria-label={t.toolsTab}
            onClick={() => {
              onLeftTabChange('tools');
              if (viewMode !== 'workspace') onViewModeChange('workspace');
            }}
            className={`flex-1 min-w-0 h-8 px-1.5 flex items-center justify-center rounded-md text-xs font-medium overflow-hidden transition-colors duration-150 cursor-pointer ${
              leftTab === 'tools' && viewMode === 'workspace'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <span className="truncate whitespace-nowrap">{t.toolsTab}</span>
          </button>
        </div>
      </div>

      {/* Tab Content (Chats or Tools list) */}
      {leftTab === 'chats' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div
            ref={isDrawer ? drawerChatsRef : fullChatsRef}
            onScroll={(e) =>
              handleListScroll(
                'chats',
                isDrawer ? 'drawer' : 'full',
                e.currentTarget,
              )
            }
            className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-1.5"
          >
            {generalChats.map((chat) => {
              const isActive = viewMode === 'workspace' && activeChatId === chat.id;
              const isRenaming = renamingId === chat.id && (!railActive || isDrawer);
              const isMenuOpen = menuChatId === chat.id && (!railActive || isDrawer);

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
                      role="button"
                      tabIndex={0}
                      aria-label={chat.title}
                      onClick={() => onSelectChat(chat.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectChat(chat.id);
                        }
                      }}
                      className={`w-full h-9 flex items-center justify-between px-2.5 rounded-lg text-xs cursor-pointer transition-colors duration-150 overflow-hidden ${
                        isActive
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium border border-blue-200/80 dark:border-blue-800/70'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center min-w-0 flex-1">
                        <MessageSquare
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <span className="truncate whitespace-nowrap ml-2">
                          {chat.title}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuChatId(isMenuOpen ? null : chat.id);
                        }}
                        aria-label="Chat options"
                        className={`p-1 ml-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0 cursor-pointer transition-opacity duration-150 ${
                          isMenuOpen
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                        }`}
                      >
                        <MoreVertical className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {isMenuOpen && (
                    <div
                      ref={menuRef}
                      className="absolute right-1 top-9 z-50 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg py-1"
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
                      <ConfirmDeleteButton
                        language={language}
                        variant="menu-item"
                        label={t.delete}
                        onConfirm={() => {
                          setMenuChatId(null);
                          onDeleteChat(chat.id);
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bottom of Chat List Area: New Chat button */}
          <div className="shrink-0 px-2.5 pb-2.5 pt-1">
            <button
              type="button"
              data-testid={isDrawer ? 'new-chat-drawer-btn' : 'new-chat-btn'}
              aria-label={t.newChat}
              onClick={onCreateChat}
              className="w-full h-9 px-2.5 flex items-center justify-center rounded-lg border border-dashed border-blue-500/50 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-medium transition-colors duration-150 cursor-pointer overflow-hidden whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="truncate whitespace-nowrap ml-1.5">{t.newChat}</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={isDrawer ? drawerToolsRef : fullToolsRef}
          onScroll={(e) =>
            handleListScroll(
              'tools',
              isDrawer ? 'drawer' : 'full',
              e.currentTarget,
            )
          }
          className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-1.5"
        >
          {TOOL_ITEMS.map(({ id, icon: Icon }) => {
            const targetChatId = `tool-${id}`;
            const isActive =
              viewMode === 'workspace' && activeChatId === targetChatId;
            return (
              <button
                key={id}
                type="button"
                aria-label={t.tools[id]}
                onClick={() => onSelectTool(id)}
                className={`w-full h-9 flex items-center px-2.5 rounded-lg text-xs font-medium text-left transition-colors duration-150 cursor-pointer overflow-hidden ${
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
                <span className="truncate whitespace-nowrap ml-2.5">
                  {t.tools[id]}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Bottom Footer Actions: Admin | Settings */}
      <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900">
        <div className="flex flex-nowrap gap-1.5">
          <button
            type="button"
            aria-label={t.admin}
            onClick={() =>
              onViewModeChange(viewMode === 'admin' ? 'workspace' : 'admin')
            }
            className={`flex-1 min-w-0 h-9 px-2 flex items-center justify-center rounded-lg text-xs font-medium text-center transition-colors duration-150 whitespace-nowrap overflow-hidden cursor-pointer ${
              viewMode === 'admin'
                ? 'bg-orange-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
            }`}
          >
            <Activity className="w-4 h-4 shrink-0" />
            <span className="truncate whitespace-nowrap ml-1.5">{t.admin}</span>
          </button>

          <button
            type="button"
            aria-label={t.settings}
            onClick={() =>
              onViewModeChange(viewMode === 'settings' ? 'workspace' : 'settings')
            }
            className={`flex-1 min-w-0 h-9 px-2 flex items-center justify-center rounded-lg text-xs font-medium text-center transition-colors duration-150 whitespace-nowrap overflow-hidden cursor-pointer ${
              viewMode === 'settings'
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span className="truncate whitespace-nowrap ml-1.5">{t.settings}</span>
          </button>
        </div>
      </div>
    </div>
  );

  const renderIconRailContent = () => (
    <div className="relative flex-1 min-h-0 w-full flex flex-col overflow-x-hidden bg-white dark:bg-slate-900">
      {/* Thin left-edge hover sensor (x = 0..8px). Hovering any centered rail icon (x ≈ 14..50px) does NOT touch this zone. */}
      {!overlayOpen && !collapsed && (
        <div
          data-testid="left-edge-trigger"
          aria-hidden="true"
          onMouseEnter={() => onHoverChange?.(true)}
          className="absolute left-0 top-0 bottom-0 w-2 z-20"
        />
      )}

      {/* Rail Top Tabs */}
      <div className="shrink-0 w-full pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 flex flex-col items-center gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={leftTab === 'chats' && viewMode === 'workspace'}
          aria-label={t.chatsTab}
          title={t.chatsTab}
          onClick={() => {
            onLeftTabChange('chats');
            if (viewMode !== 'workspace') onViewModeChange('workspace');
          }}
          className={`w-9 h-8 flex items-center justify-center rounded-md transition-colors duration-150 cursor-pointer ${
            leftTab === 'chats' && viewMode === 'workspace'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/70'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
          }`}
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={leftTab === 'tools' && viewMode === 'workspace'}
          aria-label={t.toolsTab}
          title={t.toolsTab}
          onClick={() => {
            onLeftTabChange('tools');
            if (viewMode !== 'workspace') onViewModeChange('workspace');
          }}
          className={`w-9 h-8 flex items-center justify-center rounded-md transition-colors duration-150 cursor-pointer ${
            leftTab === 'tools' && viewMode === 'workspace'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/70'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
          }`}
        >
          <Wrench className="w-4 h-4 shrink-0" />
        </button>
      </div>

      {/* Rail List */}
      {leftTab === 'chats' ? (
        <div className="flex-1 min-h-0 w-full flex flex-col">
          <div
            ref={railChatsRef}
            onScroll={(e) => handleListScroll('chats', 'rail', e.currentTarget)}
            className={`flex-1 min-h-0 w-full py-2 flex flex-col items-center gap-1.5 overflow-x-hidden ${
              generalChats.length > 0 ? 'overflow-y-auto [scrollbar-width:thin]' : 'overflow-y-hidden'
            }`}
          >
            {generalChats.map((chat) => {
              const isActive = viewMode === 'workspace' && activeChatId === chat.id;
              return (
                <button
                  key={chat.id}
                  type="button"
                  title={chat.title}
                  aria-label={chat.title}
                  onClick={() => onSelectChat(chat.id)}
                  className={`w-9 h-9 shrink-0 flex items-center justify-center rounded-lg transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/70'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 border border-transparent'
                  }`}
                >
                  <MessageSquare
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <div className="shrink-0 w-full pb-2.5 pt-1 flex justify-center">
            <button
              type="button"
              data-testid="new-chat-btn"
              title={t.newChat}
              aria-label={t.newChat}
              onClick={onCreateChat}
              className="w-9 h-9 flex items-center justify-center rounded-lg border border-dashed border-blue-500/50 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors duration-150 cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </div>
      ) : (
        <div
          ref={railToolsRef}
          onScroll={(e) => handleListScroll('tools', 'rail', e.currentTarget)}
          className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden [scrollbar-width:thin] py-2 flex flex-col items-center gap-1.5"
        >
          {TOOL_ITEMS.map(({ id, icon: Icon }) => {
            const targetChatId = `tool-${id}`;
            const isActive =
              viewMode === 'workspace' && activeChatId === targetChatId;
            return (
              <button
                key={id}
                type="button"
                title={t.tools[id]}
                aria-label={t.tools[id]}
                onClick={() => onSelectTool(id)}
                className={`w-9 h-9 shrink-0 flex items-center justify-center rounded-lg transition-colors duration-150 cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-orange-500'
                  }`}
                />
              </button>
            );
          })}
        </div>
      )}

      {/* Rail Footer */}
      <div className="w-full py-2.5 border-t border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-900 flex flex-col items-center gap-1.5">
        <button
          type="button"
          title={t.admin}
          aria-label={t.admin}
          onClick={() =>
            onViewModeChange(viewMode === 'admin' ? 'workspace' : 'admin')
          }
          className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors duration-150 cursor-pointer ${
            viewMode === 'admin'
              ? 'bg-orange-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
          }`}
        >
          <Activity className="w-4 h-4 shrink-0" />
        </button>

        <button
          type="button"
          title={t.settings}
          aria-label={t.settings}
          onClick={() =>
            onViewModeChange(viewMode === 'settings' ? 'workspace' : 'settings')
          }
          className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors duration-150 cursor-pointer ${
            viewMode === 'settings'
              ? 'bg-blue-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700'
          }`}
        >
          <Settings className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Structural Left Column (never resizes on hover during active work -> 0 reflow jerks) */}
      <aside
        data-testid="left-sidebar"
        data-icon-rail={railActive ? 'true' : 'false'}
        aria-hidden={collapsed}
        style={{
          width: structuralWidth,
          transitionDuration: isResizing ? '0ms' : '240ms',
        }}
        className={`h-full shrink-0 flex flex-col bg-white dark:bg-slate-900 select-none overflow-hidden ${
          collapsed
            ? 'border-r-0 pointer-events-none'
            : 'border-r border-slate-200 dark:border-slate-800'
        } ${
          isResizing
            ? 'transition-none'
            : 'transition-[width] ease-[cubic-bezier(0.16,1,0.3,1)]'
        }`}
      >
        {railActive ? (
          renderIconRailContent()
        ) : (
          <div
            className={`flex-1 min-h-0 flex flex-col transition-opacity duration-200 ${
              collapsed ? 'min-w-[180px] opacity-0' : 'w-full min-w-0 opacity-100'
            }`}
          >
            {renderFullPanelContent(false)}
          </div>
        )}
      </aside>

      {/* GPU-composited Expanded Drawer Overlay (only triggers when hovering the very left edge in rail mode) */}
      {railActive && !collapsed && (
        <div
          data-testid="left-sidebar-drawer"
          aria-hidden={!overlayOpen}
          onMouseLeave={() => onHoverChange?.(false)}
          style={{
            width: `${fullDrawerWidthPx}px`,
            transform: overlayOpen ? 'translateX(0)' : 'translateX(-100%)',
            opacity: overlayOpen ? 1 : 0,
            transition:
              'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), opacity 180ms ease-out',
            willChange: 'transform, opacity',
          }}
          className={`absolute left-0 top-0 bottom-0 z-40 flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 shadow-xl select-none overflow-hidden ${
            overlayOpen ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {renderFullPanelContent(true)}
        </div>
      )}
    </>
  );
}
