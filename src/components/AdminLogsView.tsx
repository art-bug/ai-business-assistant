import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { formatDurationSec, formatRub } from '../i18n';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import {
  DIALOG_MODELS,
  getDialogModelLabel,
  isChatCapableModelId,
  matchDefaultModelId,
} from '../models';
import type { DecisionCostLogEntry, Language } from '../types';

interface AdminLogsViewProps {
  language: Language;
  logs: DecisionCostLogEntry[];
  usdToRubRate?: number;
  onRefresh: () => void;
  onClearLogs: () => Promise<void>;
  onBack: () => void;
}

type SortField =
  | 'timestamp'
  | 'module'
  | 'status'
  | 'model'
  | 'actionType'
  | 'events'
  | 'totalTokens'
  | 'durationSec'
  | 'costRub';

type SortDirection = 'asc' | 'desc';

const MODULE_LABELS_RU: Record<DecisionCostLogEntry['module'], string> = {
  chat: 'Чаты',
  tasks: 'Задачи',
  calendar: 'Календарь',
  documents: 'Документы',
  meetings: 'Совещания',
  telegram: 'Telegram',
  rag: 'RAG',
  settings: 'Настройки',
  system: 'Система',
};

const MODULE_LABELS_EN: Record<DecisionCostLogEntry['module'], string> = {
  chat: 'Chats',
  tasks: 'Tasks',
  calendar: 'Calendar',
  documents: 'Documents',
  meetings: 'Meetings',
  telegram: 'Telegram',
  rag: 'RAG',
  settings: 'Settings',
  system: 'System',
};

const STATUS_LABELS_RU: Record<DecisionCostLogEntry['status'], string> = {
  success: 'Успешно',
  error: 'Ошибка',
  info: 'Инфо',
};

const STATUS_LABELS_EN: Record<DecisionCostLogEntry['status'], string> = {
  success: 'Success',
  error: 'Error',
  info: 'Info',
};

const NUMERIC_SORT_FIELDS: ReadonlySet<SortField> = new Set([
  'timestamp',
  'totalTokens',
  'durationSec',
  'costRub',
]);

const EXCLUDED_LOG_MODEL_PATTERN = /(gpt-4o|nemotron)/i;

function normalizeModelId(rawModel?: string): string | null {
  const raw = (rawModel || '').trim();
  if (!raw) return null;
  if (EXCLUDED_LOG_MODEL_PATTERN.test(raw)) return null;
  if (!isChatCapableModelId(raw)) return null;
  const canonical = matchDefaultModelId(raw);
  if (canonical) return canonical;
  return raw;
}

function formatModelLabel(canonicalId: string | null, language: Language): string {
  if (!canonicalId) return '—';
  return getDialogModelLabel(canonicalId, language) || canonicalId;
}

function toLocalDateKey(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function AdminLogsView({
  language,
  logs,
  usdToRubRate = 80,
  onRefresh,
  onClearLogs,
  onBack,
}: AdminLogsViewProps) {
  const effectiveRate =
    Number.isFinite(usdToRubRate) && usdToRubRate > 0 ? usdToRubRate : 80;
  const rateDisplay = Number.isInteger(effectiveRate)
    ? String(effectiveRate)
    : effectiveRate.toFixed(2);
  const isRu = language === 'ru';
  const moduleLabels = isRu ? MODULE_LABELS_RU : MODULE_LABELS_EN;
  const statusLabels = isRu ? STATUS_LABELS_RU : STATUS_LABELS_EN;

  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modelFilter, setModelFilter] = useState<string>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [search, setSearch] = useState('');

  const [sortField, setSortField] = useState<SortField>('timestamp');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const modelOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const dm of DIALOG_MODELS) {
      map.set(dm.id, getDialogModelLabel(dm.id, language));
    }
    for (const entry of logs) {
      const normalized = normalizeModelId(entry.model);
      if (normalized && !map.has(normalized)) {
        map.set(normalized, formatModelLabel(normalized, language));
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [logs, language]);

  const uniqueEvents = useMemo(() => {
    const set = new Set<string>();
    for (const entry of logs) {
      for (const evt of entry.toolsCalledRu) {
        if (evt && evt.trim()) {
          set.add(evt.trim());
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, isRu ? 'ru' : 'en'));
  }, [logs, isRu]);

  const hasActiveFilters =
    moduleFilter !== 'all' ||
    statusFilter !== 'all' ||
    modelFilter !== 'all' ||
    eventFilter !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    search.trim() !== '' ||
    sortField !== 'timestamp' ||
    sortDirection !== 'desc';

  const handleResetFilters = () => {
    setModuleFilter('all');
    setStatusFilter('all');
    setModelFilter('all');
    setEventFilter('all');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setSortField('timestamp');
    setSortDirection('desc');
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(NUMERIC_SORT_FIELDS.has(field) ? 'desc' : 'asc');
    }
  };

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = logs.filter((item) => {
      if (moduleFilter !== 'all' && item.module !== moduleFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (modelFilter !== 'all') {
        const canonical = normalizeModelId(item.model);
        if (modelFilter === '__none__') {
          if (canonical !== null) return false;
        } else if (canonical !== modelFilter) {
          return false;
        }
      }
      if (eventFilter !== 'all' && !item.toolsCalledRu.includes(eventFilter)) {
        return false;
      }
      if (dateFrom || dateTo) {
        const localDate = toLocalDateKey(item.timestamp);
        if (!localDate) return false;
        if (dateFrom && localDate < dateFrom) return false;
        if (dateTo && localDate > dateTo) return false;
      }
      if (!q) return true;
      const modelLabel = formatModelLabel(normalizeModelId(item.model), language);
      return (
        item.actionType.toLowerCase().includes(q) ||
        item.decisionSummary.toLowerCase().includes(q) ||
        item.reasoningSummary.toLowerCase().includes(q) ||
        (item.details || '').toLowerCase().includes(q) ||
        (item.model || '').toLowerCase().includes(q) ||
        modelLabel.toLowerCase().includes(q) ||
        item.toolsCalledRu.join(' ').toLowerCase().includes(q)
      );
    });

    const locale = isRu ? 'ru' : 'en';
    const dir = sortDirection === 'asc' ? 1 : -1;

    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'timestamp': {
          const ta = Date.parse(a.timestamp) || 0;
          const tb = Date.parse(b.timestamp) || 0;
          cmp = ta - tb;
          break;
        }
        case 'module': {
          const ma = moduleLabels[a.module] || a.module;
          const mb = moduleLabels[b.module] || b.module;
          cmp = ma.localeCompare(mb, locale);
          break;
        }
        case 'status': {
          const sa = statusLabels[a.status] || a.status;
          const sb = statusLabels[b.status] || b.status;
          cmp = sa.localeCompare(sb, locale);
          break;
        }
        case 'model': {
          const ma = formatModelLabel(normalizeModelId(a.model), language);
          const mb = formatModelLabel(normalizeModelId(b.model), language);
          cmp = ma.localeCompare(mb, locale);
          break;
        }
        case 'actionType': {
          cmp = a.actionType.localeCompare(b.actionType, locale);
          if (cmp === 0) {
            cmp = a.decisionSummary.localeCompare(b.decisionSummary, locale);
          }
          break;
        }
        case 'events': {
          cmp = a.toolsCalledRu
            .join(', ')
            .localeCompare(b.toolsCalledRu.join(', '), locale);
          break;
        }
        case 'totalTokens':
          cmp = a.totalTokens - b.totalTokens;
          break;
        case 'durationSec':
          cmp = a.durationSec - b.durationSec;
          break;
        case 'costRub':
          cmp = a.costRub - b.costRub;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0);
    });
  }, [
    logs,
    moduleFilter,
    statusFilter,
    modelFilter,
    eventFilter,
    dateFrom,
    dateTo,
    search,
    sortField,
    sortDirection,
    isRu,
    language,
    moduleLabels,
    statusLabels,
  ]);

  const totals = useMemo(() => {
    let tokens = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let sec = 0;
    let usd = 0;
    for (const l of filteredAndSorted) {
      tokens += l.totalTokens;
      promptTokens += l.promptTokens;
      completionTokens += l.completionTokens;
      sec += l.durationSec;
      usd += l.costUsd;
    }
    const rub = Math.round(usd * effectiveRate * 100) / 100;
    return {
      count: filteredAndSorted.length,
      tokens,
      promptTokens,
      completionTokens,
      sec: Math.round(sec * 10) / 10,
      usd,
      rub,
    };
  }, [filteredAndSorted, effectiveRate]);

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-70 shrink-0" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
    );
  };

  const moduleTabs: Array<{ id: string; label: string }> = [
    { id: 'all', label: isRu ? 'Все' : 'All' },
    { id: 'chat', label: moduleLabels.chat },
    { id: 'tasks', label: moduleLabels.tasks },
    { id: 'calendar', label: moduleLabels.calendar },
    { id: 'documents', label: moduleLabels.documents },
    { id: 'meetings', label: moduleLabels.meetings },
    { id: 'telegram', label: moduleLabels.telegram },
    { id: 'rag', label: moduleLabels.rag },
    { id: 'settings', label: moduleLabels.settings },
    { id: 'system', label: moduleLabels.system },
  ];

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{isRu ? 'Назад' : 'Back'}</span>
          </button>
          <div>
            <h1 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              {isRu
                ? 'Админка: Журнал решений и расходов'
                : 'Admin: Decision & cost log'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isRu
                ? `Сквозной аудит действий агента, событий, времени (0.1 с) и затрат в ₽ (1 $ = ${rateDisplay} ₽)`
                : `Unified audit of agent decisions, events, latency (0.1 s), and cost in RUB ($1 = ${rateDisplay} RUB)`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isRu ? 'Обновить' : 'Refresh'}</span>
          </button>
          <ConfirmDeleteButton
            language={language}
            variant="button"
            label={isRu ? 'Очистить' : 'Clear'}
            confirmLabel={isRu ? 'Подтвердить?' : 'Confirm?'}
            onConfirm={onClearLogs}
          />
        </div>
      </div>

      {/* Aggregate KPI Strip */}
      <div className="px-6 pt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isRu ? 'Событий и решений' : 'Events & decisions'}
          </div>
          <div className="font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {totals.count}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isRu ? 'Потрачено токенов' : 'Tokens used'}
          </div>
          <div className="font-mono tabular-nums text-xl font-semibold text-blue-600 dark:text-blue-400 mt-1">
            {totals.tokens.toLocaleString(isRu ? 'ru-RU' : 'en-US')}
          </div>
          <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
            {isRu ? 'вход' : 'in'} {totals.promptTokens.toLocaleString(isRu ? 'ru-RU' : 'en-US')} /{' '}
            {isRu ? 'выход' : 'out'} {totals.completionTokens.toLocaleString(isRu ? 'ru-RU' : 'en-US')}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isRu ? 'Суммарное время' : 'Total duration'}
          </div>
          <div className="font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {formatDurationSec(totals.sec, language)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isRu ? `Расходы (курс 1 $ = ${rateDisplay} ₽)` : `Cost ($1 = ${rateDisplay} RUB)`}
          </div>
          <div className="font-mono tabular-nums text-xl font-semibold text-orange-600 dark:text-orange-400 mt-1">
            {formatRub(totals.rub)}
          </div>
          <div className="font-mono tabular-nums text-[11px] text-slate-400 mt-0.5">
            {isRu ? 'в логе:' : 'logged:'} ${totals.usd.toFixed(5)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="px-6 py-3 space-y-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {moduleTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setModuleFilter(tab.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  moduleFilter === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isRu ? 'Поиск по действию, решению, модели...' : 'Search action, summary, model...'
              }
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Field Filters Row */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={isRu ? 'Фильтр по статусу' : 'Filter by status'}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">{isRu ? 'Статус: все' : 'Status: all'}</option>
            <option value="success">{statusLabels.success}</option>
            <option value="error">{statusLabels.error}</option>
            <option value="info">{statusLabels.info}</option>
          </select>

          <select
            aria-label={isRu ? 'Фильтр по модели' : 'Filter by model'}
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 cursor-pointer max-w-[200px]"
          >
            <option value="all">{isRu ? 'Модель: все' : 'Model: all'}</option>
            {modelOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
            <option value="__none__">{isRu ? 'Без модели' : 'No model'}</option>
          </select>

          <select
            aria-label={isRu ? 'Фильтр по событию' : 'Filter by event'}
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500 cursor-pointer max-w-[240px]"
          >
            <option value="all">{isRu ? 'Событие: все' : 'Event: all'}</option>
            {uniqueEvents.map((evt) => (
              <option key={evt} value={evt}>
                {evt}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {isRu ? 'Дата с' : 'From'}
            </span>
            <input
              type="date"
              aria-label={isRu ? 'Дата с' : 'Date from'}
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="text-xs font-mono tabular-nums bg-transparent text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
            />
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {isRu ? 'по' : 'to'}
            </span>
            <input
              type="date"
              aria-label={isRu ? 'Дата по' : 'Date to'}
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="text-xs font-mono tabular-nums bg-transparent text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{isRu ? 'Сбросить' : 'Reset'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Combined Decision + Cost Log Table */}
      <div className="flex-1 overflow-auto px-6 pb-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('timestamp')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Дата и время' : 'Date & time'}</span>
                    {renderSortIcon('timestamp')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('module')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Раздел' : 'Module'}</span>
                    {renderSortIcon('module')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Статус' : 'Status'}</span>
                    {renderSortIcon('status')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('model')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Модель' : 'Model'}</span>
                    {renderSortIcon('model')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('actionType')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Решение и действие' : 'Decision & action'}</span>
                    {renderSortIcon('actionType')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  <button
                    type="button"
                    onClick={() => handleSort('events')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'События' : 'Events'}</span>
                    {renderSortIcon('events')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('totalTokens')}
                    className="inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Токены' : 'Tokens'}</span>
                    {renderSortIcon('totalTokens')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('durationSec')}
                    className="inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Длит.' : 'Duration'}</span>
                    {renderSortIcon('durationSec')}
                  </button>
                </th>
                <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSort('costRub')}
                    className="inline-flex items-center justify-end gap-1 ml-auto hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isRu ? 'Цена (₽)' : 'Cost (₽)'}</span>
                    {renderSortIcon('costRub')}
                  </button>
                </th>
                <th className="px-2 py-2.5 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAndSorted.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-400 space-y-2">
                    <div>
                      {isRu
                        ? 'Записей по выбранным фильтрам нет'
                        : 'No log entries match the selected filters'}
                    </div>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{isRu ? 'Сбросить фильтры' : 'Reset filters'}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredAndSorted.map((entry) => {
                  const isOpen = expandedId === entry.id;
                  const canonicalModel = normalizeModelId(entry.model);
                  const modelLabel = formatModelLabel(canonicalModel, language);
                  const statusTone =
                    entry.status === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : entry.status === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400';

                  return (
                    <Fragment key={entry.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : entry.id)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                          {new Date(entry.timestamp).toLocaleString(isRu ? 'ru-RU' : 'en-US', {
                            day: '2-digit',
                            month: '2-digit',
                            year: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span className="text-xs font-medium text-blue-600 dark:text-blue-400">
                            {moduleLabels[entry.module] || entry.module}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span className={`text-xs font-medium ${statusTone}`}>
                            {statusLabels[entry.status] || entry.status}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {modelLabel}
                        </td>
                        <td className="px-3.5 py-2.5 max-w-md">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {entry.actionType}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {entry.decisionSummary}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                          {entry.toolsCalledRu.join(', ')}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {entry.totalTokens.toLocaleString(isRu ? 'ru-RU' : 'en-US')}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatDurationSec(entry.durationSec, language)}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-right font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatRub(entry.costRub)}
                        </td>
                        <td className="px-2 py-2.5 text-slate-400">
                          {isOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/80 dark:bg-slate-950/60">
                          <td colSpan={10} className="px-4 py-3 text-xs space-y-1.5">
                            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums text-slate-500">
                              <span>
                                {isRu ? 'Модель' : 'Model'}: {modelLabel}
                              </span>
                              {entry.model && !canonicalModel && (
                                <span>
                                  {isRu ? 'Тех. модель' : 'Service model'}: {entry.model}
                                </span>
                              )}
                              <span>
                                {isRu ? 'Токены: вход' : 'Tokens: in'} {entry.promptTokens} /{' '}
                                {isRu ? 'выход' : 'out'} {entry.completionTokens}
                              </span>
                              <span>
                                {isRu ? 'Цена в USD' : 'Cost USD'}: ${entry.costUsd.toFixed(6)}
                              </span>
                              <span>
                                {isRu ? 'Цена в RUB' : 'Cost RUB'}: {formatRub(entry.costRub)}
                              </span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-300">
                              <span className="font-semibold">
                                {isRu
                                  ? 'Логика решения (Decision Log): '
                                  : 'Decision reasoning: '}
                              </span>
                              {entry.reasoningSummary}
                            </div>
                            {entry.details && (
                              <div className="text-slate-500 dark:text-slate-400">
                                <span className="font-semibold">
                                  {isRu ? 'Детали: ' : 'Details: '}
                                </span>
                                {entry.details}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
