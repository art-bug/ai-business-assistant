import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Folder,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { I18N } from '../../i18n';
import type {
  Language,
  SuggestedTask,
  TodoistProject,
  TodoistTask,
} from '../../types';

interface TasksWorkspaceProps {
  language: Language;
  todoistConfigured: boolean;
  suggestedTasks: SuggestedTask[];
  refreshSignal: number;
  onOpenSettings: () => void;
  onSuggestedUpdated: (tasks: SuggestedTask[]) => void;
  onLogRefresh: () => void;
}

const PRIORITY_COLORS: Record<number, string> = {
  4: 'border-red-500 text-red-600 dark:text-red-400',
  3: 'border-orange-500 text-orange-600 dark:text-orange-400',
  2: 'border-blue-500 text-blue-600 dark:text-blue-400',
  1: 'border-slate-300 dark:border-slate-600 text-slate-500',
};

export function TasksWorkspace({
  language,
  todoistConfigured,
  suggestedTasks,
  refreshSignal,
  onOpenSettings,
  onSuggestedUpdated,
  onLogRefresh,
}: TasksWorkspaceProps) {
  const t = I18N[language];
  const [activeTab, setActiveTab] = useState<'all' | 'suggested'>('all');
  const [projects, setProjects] = useState<TodoistProject[]>([]);
  const [tasks, setTasks] = useState<TodoistTask[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // New Todoist task form
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<1 | 2 | 3 | 4>(2);
  const [newTaskProject, setNewTaskProject] = useState('');
  const [addingTask, setAddingTask] = useState(false);

  // Expanded suggested tasks
  const [expandedSugId, setExpandedSugId] = useState<string | null>(null);
  const [sugEdits, setSugEdits] = useState<
    Record<
      string,
      {
        title: string;
        description: string;
        projectId: string;
        priority: 1 | 2 | 3 | 4;
        dueDate: string;
      }
    >
  >({});
  const [sugBusyId, setSugBusyId] = useState<string | null>(null);
  const [sugError, setSugError] = useState<string | null>(null);

  const loadTodoist = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/todoist/data');
      const data = (await res.json()) as {
        configured: boolean;
        projects: TodoistProject[];
        tasks: TodoistTask[];
        error?: string;
      };
      if (data.error) setErrorMsg(data.error);
      setProjects(data.projects || []);
      setTasks(data.tasks || []);
      if (data.projects?.[0] && !newTaskProject) {
        setNewTaskProject(data.projects[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (todoistConfigured) {
      loadTodoist();
    } else {
      setProjects([]);
      setTasks([]);
    }
  }, [todoistConfigured, refreshSignal]);

  const handleCreateTodoistTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    setAddingTask(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/todoist/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: newTaskTitle.trim(),
          description: newTaskDesc.trim() || undefined,
          project_id: newTaskProject || undefined,
          priority: newTaskPriority,
          due_date: newTaskDue || undefined,
        }),
      });
      const data = (await res.json()) as { task?: TodoistTask; error?: string };
      if (!res.ok)
        throw new Error(
          data.error ||
            (language === 'ru' ? 'Ошибка создания задачи' : 'Failed to create task'),
        );
      if (data.task) {
        setTasks((prev) => [data.task!, ...prev]);
      }
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskDue('');
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setAddingTask(false);
    }
  };

  const handleToggleTask = async (task: TodoistTask) => {
    const nextDone = !(task.checked || task.is_completed);
    setTasks((prev) => prev.filter((item) => item.id !== task.id));
    try {
      const res = await fetch(`/api/todoist/tasks/${encodeURIComponent(task.id)}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ complete: nextDone }),
      });
      if (!res.ok)
        throw new Error(
          language === 'ru'
            ? 'Не удалось обновить задачу'
            : 'Failed to update task',
        );
      onLogRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      loadTodoist();
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    setTasks((prev) => prev.filter((item) => item.id !== taskId));
    try {
      await fetch(`/api/todoist/tasks/${encodeURIComponent(taskId)}`, {
        method: 'DELETE',
      });
      onLogRefresh();
    } catch {
      loadTodoist();
    }
  };

  const openSuggestedExpand = (item: SuggestedTask) => {
    if (expandedSugId === item.id) {
      setExpandedSugId(null);
      return;
    }
    setExpandedSugId(item.id);
    if (!sugEdits[item.id]) {
      const matchedProj = projects.find(
        (p) => p.name.toLowerCase() === item.suggestedProject.toLowerCase(),
      );
      setSugEdits((prev) => ({
        ...prev,
        [item.id]: {
          title: item.title,
          description: item.description,
          projectId: matchedProj?.id || projects[0]?.id || '',
          priority: item.priority,
          dueDate: item.dueDate,
        },
      }));
    }
  };

  const handleCreateSuggested = async (item: SuggestedTask) => {
    setSugBusyId(item.id);
    setSugError(null);
    const edit = sugEdits[item.id];
    try {
      const res = await fetch(`/api/suggested-tasks/${encodeURIComponent(item.id)}/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          edit || {
            title: item.title,
            description: item.description,
            priority: item.priority,
            dueDate: item.dueDate,
          },
        ),
      });
      const data = (await res.json()) as {
        suggestedTask?: SuggestedTask;
        createdTask?: TodoistTask;
        error?: string;
      };
      if (!res.ok)
        throw new Error(
          data.error ||
            (language === 'ru'
              ? 'Не удалось создать задачу'
              : 'Failed to create task'),
        );
      onSuggestedUpdated(
        suggestedTasks.map((s) => (s.id === item.id && data.suggestedTask ? data.suggestedTask : s)),
      );
      if (data.createdTask) {
        setTasks((prev) => [data.createdTask!, ...prev]);
      }
      setExpandedSugId(null);
      onLogRefresh();
    } catch (err) {
      setSugError(err instanceof Error ? err.message : String(err));
    } finally {
      setSugBusyId(null);
    }
  };

  const handleDismissSuggested = async (id: string) => {
    setSugBusyId(id);
    try {
      const res = await fetch(`/api/suggested-tasks/${encodeURIComponent(id)}/dismiss`, {
        method: 'POST',
      });
      const data = (await res.json()) as { suggestedTask?: SuggestedTask };
      if (res.ok && data.suggestedTask) {
        onSuggestedUpdated(
          suggestedTasks.map((s) => (s.id === id ? data.suggestedTask! : s)),
        );
      }
    } finally {
      setSugBusyId(null);
    }
  };

  const pendingSuggested = suggestedTasks.filter((s) => s.status === 'pending');
  const resolvedSuggested = suggestedTasks.filter((s) => s.status !== 'pending');
  const visibleTasks =
    selectedProjectId === 'all'
      ? tasks
      : tasks.filter((item) => item.project_id === selectedProjectId);

  return (
    <div className="@container h-full min-w-0 flex flex-col overflow-hidden">
      {/* Top Workspace Tabs */}
      <div className="px-4 @[540px]:px-6 pt-3 @[540px]:pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'all'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.tasksAllTab}
            {todoistConfigured ? ` (${tasks.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('suggested')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'suggested'
                ? 'bg-white dark:bg-slate-900 text-orange-600 dark:text-orange-400 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.tasksSuggestedTab} ({pendingSuggested.length})
          </button>
        </div>

        {activeTab === 'all' && todoistConfigured && (
          <button
            type="button"
            onClick={loadTodoist}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{language === 'ru' ? 'Синхронизировать' : 'Sync'}</span>
          </button>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-hidden">
        {activeTab === 'all' ? (
          !todoistConfigured ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center">
              <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800/60 flex items-center justify-center mb-4">
                <Settings className="w-6 h-6 text-orange-600 dark:text-orange-400" />
              </div>
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
                {t.connectTodoistTitle}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mt-2 leading-relaxed">
                {t.connectTodoistDesc}
              </p>
              <button
                type="button"
                onClick={onOpenSettings}
                className="mt-5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium transition-colors cursor-pointer"
              >
                {t.goToSettings}
              </button>
            </div>
          ) : (
            <div className="h-full flex flex-col @[540px]:flex-row overflow-hidden min-h-0">
              {/* Todoist-style Projects column */}
              <div className="w-full @[540px]:w-44 @[700px]:w-52 max-h-40 @[540px]:max-h-none shrink-0 border-b @[540px]:border-b-0 @[540px]:border-r border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 overflow-y-auto space-y-1">
                <div className="text-[11px] font-medium text-slate-400 px-2 pb-1">
                  {language === 'ru' ? 'Проекты Todoist' : 'Todoist projects'}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProjectId('all')}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                    selectedProjectId === 'all'
                      ? 'bg-blue-600 text-white font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="truncate">
                    {language === 'ru' ? 'Все активные' : 'All active'}
                  </span>
                  <span className="font-mono text-[11px] opacity-80">{tasks.length}</span>
                </button>

                {projects.map((proj) => {
                  const count = tasks.filter((item) => item.project_id === proj.id).length;
                  const active = selectedProjectId === proj.id;
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      onClick={() => setSelectedProjectId(proj.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Folder className="w-3.5 h-3.5 shrink-0 opacity-75" />
                        <span className="truncate">{proj.name}</span>
                      </span>
                      <span className="font-mono text-[11px] opacity-80">{count}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tasks list & quick add */}
              <div className="flex-1 min-w-0 overflow-y-auto p-3 @[540px]:p-5 space-y-4">
                {errorMsg && (
                  <div className="p-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                    {errorMsg}
                  </div>
                )}

                <form
                  onSubmit={handleCreateTodoistTask}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newTaskTitle}
                      onChange={(e) => setNewTaskTitle(e.target.value)}
                      placeholder={
                        language === 'ru'
                          ? 'Новая задача в Todoist...'
                          : 'New Todoist task...'
                      }
                      className="flex-1 min-w-[140px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      disabled={addingTask || !newTaskTitle.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium cursor-pointer shrink-0"
                    >
                      {addingTask ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>{language === 'ru' ? 'Добавить' : 'Add'}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={newTaskDesc}
                      onChange={(e) => setNewTaskDesc(e.target.value)}
                      placeholder={language === 'ru' ? 'Описание...' : 'Description...'}
                      className="flex-1 min-w-[120px] px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 outline-none"
                    />
                    <select
                      value={newTaskProject}
                      onChange={(e) => setNewTaskProject(e.target.value)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newTaskPriority}
                      onChange={(e) =>
                        setNewTaskPriority(Number(e.target.value) as 1 | 2 | 3 | 4)
                      }
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    >
                      <option value={4}>
                        {language === 'ru' ? 'P1 (Критичный)' : 'P1 (Critical)'}
                      </option>
                      <option value={3}>
                        {language === 'ru' ? 'P2 (Высокий)' : 'P2 (High)'}
                      </option>
                      <option value={2}>
                        {language === 'ru' ? 'P3 (Средний)' : 'P3 (Medium)'}
                      </option>
                      <option value={1}>
                        {language === 'ru' ? 'P4 (Обычный)' : 'P4 (Normal)'}
                      </option>
                    </select>
                    <input
                      type="date"
                      value={newTaskDue}
                      onChange={(e) => setNewTaskDue(e.target.value)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </form>

                {loading && tasks.length === 0 ? (
                  <div className="py-12 flex items-center justify-center text-xs text-slate-400 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                    <span>
                      {language === 'ru'
                        ? 'Загрузка задач из Todoist...'
                        : 'Loading Todoist tasks...'}
                    </span>
                  </div>
                ) : visibleTasks.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    {language === 'ru'
                      ? 'В выбранном проекте нет активных задач.'
                      : 'No active tasks in this project.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    {visibleTasks.map((task) => {
                      const projName =
                        projects.find((p) => p.id === task.project_id)?.name || 'Inbox';
                      return (
                        <div
                          key={task.id}
                          className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 group"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleToggleTask(task)}
                              title={language === 'ru' ? 'Завершить задачу' : 'Complete task'}
                              className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                PRIORITY_COLORS[task.priority] || PRIORITY_COLORS[1]
                              } hover:bg-blue-600 hover:border-blue-600 hover:text-white`}
                            >
                              <Check className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100" />
                            </button>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                                {task.content}
                              </div>
                              {task.description && (
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  {task.description}
                                </p>
                              )}
                              <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-1">
                                <span>{projName}</span>
                                {task.due?.date && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 font-mono text-orange-600 dark:text-orange-400">
                                      <Calendar className="w-3 h-3" />
                                      {task.due.date}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDeleteTask(task.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )
        ) : (
          /* Suggested from Meetings tab */
          <div className="h-full overflow-y-auto p-5 space-y-4">
            {sugError && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                <span>{sugError}</span>
                {!todoistConfigured && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="px-2.5 py-1 rounded bg-blue-600 text-white text-[11px] font-medium shrink-0 cursor-pointer"
                  >
                    {t.goToSettings}
                  </button>
                )}
              </div>
            )}

            <div className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ru'
                ? 'Задачи, автоматически предложенные агентом после разбора совещаний. Можно создать в один клик, раскрыть для настройки или продиктовать решение в чате слева.'
                : 'Tasks automatically proposed by the agent after analyzing meetings.'}
            </div>

            {pendingSuggested.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                {language === 'ru'
                  ? 'Все предложенные задачи обработаны. Загрузите новое совещание для анализа.'
                  : 'All suggested tasks are processed.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                {pendingSuggested.map((item) => {
                  const isOpen = expandedSugId === item.id;
                  const edit = sugEdits[item.id];
                  const isBusy = sugBusyId === item.id;

                  return (
                    <div key={item.id} className="p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div
                          onClick={() => openSuggestedExpand(item)}
                          className="min-w-[160px] flex-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {item.title}
                            </span>
                            {item.duplicateWarning && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 shrink-0">
                                <AlertTriangle className="w-3 h-3" />
                                <span>{item.duplicateWarning}</span>
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span>{item.meetingTitle}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.suggestedProject}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{item.dueDate}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCreateSuggested(item)}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
                          >
                            {isBusy
                              ? '...'
                              : language === 'ru'
                                ? 'Создать'
                                : 'Create'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDismissSuggested(item.id)}
                            title={language === 'ru' ? 'Отклонить' : 'Dismiss'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openSuggestedExpand(item)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isOpen && edit && (
                        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/60 p-3 rounded-lg">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            <div className="md:col-span-2">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                {language === 'ru' ? 'Название задачи' : 'Task title'}
                              </label>
                              <input
                                type="text"
                                value={edit.title}
                                onChange={(e) =>
                                  setSugEdits((prev) => ({
                                    ...prev,
                                    [item.id]: { ...edit, title: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                {language === 'ru' ? 'Описание' : 'Description'}
                              </label>
                              <textarea
                                rows={2}
                                value={edit.description}
                                onChange={(e) =>
                                  setSugEdits((prev) => ({
                                    ...prev,
                                    [item.id]: { ...edit, description: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                {language === 'ru' ? 'Проект Todoist' : 'Todoist project'}
                              </label>
                              <select
                                value={edit.projectId}
                                onChange={(e) =>
                                  setSugEdits((prev) => ({
                                    ...prev,
                                    [item.id]: { ...edit, projectId: e.target.value },
                                  }))
                                }
                                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              >
                                {projects.length === 0 ? (
                                  <option value="">{item.suggestedProject}</option>
                                ) : (
                                  projects.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))
                                )}
                              </select>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                  {language === 'ru' ? 'Приоритет' : 'Priority'}
                                </label>
                                <select
                                  value={edit.priority}
                                  onChange={(e) =>
                                    setSugEdits((prev) => ({
                                      ...prev,
                                      [item.id]: {
                                        ...edit,
                                        priority: Number(e.target.value) as 1 | 2 | 3 | 4,
                                      },
                                    }))
                                  }
                                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                >
                                  <option value={4}>P1</option>
                                  <option value={3}>P2</option>
                                  <option value={2}>P3</option>
                                  <option value={1}>P4</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                  {language === 'ru' ? 'Срок' : 'Due date'}
                                </label>
                                <input
                                  type="date"
                                  value={edit.dueDate}
                                  onChange={(e) =>
                                    setSugEdits((prev) => ({
                                      ...prev,
                                      [item.id]: { ...edit, dueDate: e.target.value },
                                    }))
                                  }
                                  className="w-full px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {resolvedSuggested.length > 0 && (
              <div className="space-y-2 pt-2">
                <div className="text-xs font-medium text-slate-400">
                  {language === 'ru' ? 'Обработанные предложения' : 'Processed proposals'}
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50">
                  {resolvedSuggested.map((item) => (
                    <div
                      key={item.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-500"
                    >
                      <span className="truncate">{item.title}</span>
                      <span
                        className={`shrink-0 font-medium ${
                          item.status === 'created'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {item.status === 'created'
                          ? language === 'ru'
                            ? 'Создано в Todoist'
                            : 'Created in Todoist'
                          : language === 'ru'
                            ? 'Отклонено'
                            : 'Dismissed'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
