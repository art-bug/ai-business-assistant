import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { formatRub, formatSec } from '../i18n';
import type { DecisionCostLogEntry, Language } from '../types';

interface AdminLogsViewProps {
  language: Language;
  logs: DecisionCostLogEntry[];
  onRefresh: () => void;
  onClearLogs: () => Promise<void>;
  onBack: () => void;
}

const MODULE_LABELS: Record<DecisionCostLogEntry['module'], string> = {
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

export function AdminLogsView({
  language,
  logs,
  onRefresh,
  onClearLogs,
  onBack,
}: AdminLogsViewProps) {
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((item) => {
      if (moduleFilter !== 'all' && item.module !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.actionType.toLowerCase().includes(q) ||
        item.decisionSummary.toLowerCase().includes(q) ||
        item.reasoningSummary.toLowerCase().includes(q) ||
        item.toolsCalledRu.join(' ').toLowerCase().includes(q)
      );
    });
  }, [logs, moduleFilter, search]);

  const totals = useMemo(() => {
    let tokens = 0;
    let promptTokens = 0;
    let completionTokens = 0;
    let sec = 0;
    let usd = 0;
    for (const l of filtered) {
      tokens += l.totalTokens;
      promptTokens += l.promptTokens;
      completionTokens += l.completionTokens;
      sec += l.durationSec;
      usd += l.costUsd;
    }
    const rub = Math.round(usd * 80 * 100) / 100;
    return {
      count: filtered.length,
      tokens,
      promptTokens,
      completionTokens,
      sec: Math.round(sec * 10) / 10,
      usd,
      rub,
    };
  }, [filtered]);

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{language === 'ru' ? 'Назад' : 'Back'}</span>
          </button>
          <div>
            <h1 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
              {language === 'ru'
                ? 'Админка: Журнал решений и расходов'
                : 'Admin: Decision & Cost Log'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ru'
                ? 'Сквозной аудит действий агента, инструментов, времени (0.1 с) и затрат в ₽ (1 $ = 80 ₽)'
                : 'Unified audit of agent decisions, tools, latency (0.1s), and cost in RUB ($1 = 80 RUB)'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{language === 'ru' ? 'Обновить' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{language === 'ru' ? 'Очистить' : 'Clear'}</span>
          </button>
        </div>
      </div>

      {/* Aggregate KPI Strip */}
      <div className="px-6 pt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Событий и решений</div>
          <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {totals.count}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Потрачено токенов</div>
          <div className="font-mono text-xl font-semibold text-blue-600 dark:text-blue-400 mt-1">
            {totals.tokens.toLocaleString('ru-RU')}
          </div>
          <div className="font-mono text-[11px] text-slate-400 mt-0.5">
            вход {totals.promptTokens.toLocaleString('ru-RU')} / выход{' '}
            {totals.completionTokens.toLocaleString('ru-RU')}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Суммарное время</div>
          <div className="font-mono text-xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
            {formatSec(totals.sec)} с
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Расходы (курс 1 $ = 80 ₽)
          </div>
          <div className="font-mono text-xl font-semibold text-orange-600 dark:text-orange-400 mt-1">
            {formatRub(totals.rub)}
          </div>
          <div className="font-mono text-[11px] text-slate-400 mt-0.5">
            в логе: ${totals.usd.toFixed(5)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {[
            { id: 'all', label: 'Все' },
            { id: 'chat', label: 'Чаты' },
            { id: 'tasks', label: 'Задачи' },
            { id: 'calendar', label: 'Календарь' },
            { id: 'documents', label: 'Документы' },
            { id: 'meetings', label: 'Совещания' },
            { id: 'rag', label: 'RAG' },
            { id: 'settings', label: 'Настройки' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModuleFilter(tab.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                moduleFilter === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={language === 'ru' ? 'Поиск по решениям...' : 'Search logs...'}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Combined Decision + Cost Log Table */}
      <div className="flex-1 overflow-auto px-6 pb-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Время</th>
                <th className="px-3.5 py-2.5 font-medium whitespace-nowrap">Раздел</th>
                <th className="px-3.5 py-2.5 font-medium">Решение и действие</th>
                <th className="px-3.5 py-2.5 font-medium">Инструменты</th>
                <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">
                  Токены
                </th>
                <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">
                  Время
                </th>
                <th className="px-3.5 py-2.5 font-medium text-right whitespace-nowrap">
                  Цена (₽)
                </th>
                <th className="px-2 py-2.5 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Записей по выбранному фильтру нет
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => {
                  const isOpen = expandedId === entry.id;
                  return (
                    <Fragment key={entry.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : entry.id)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {new Date(entry.timestamp).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${
                              entry.status === 'error'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {MODULE_LABELS[entry.module] || entry.module}
                          </span>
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
                        <td className="px-3.5 py-2.5 font-mono text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {entry.totalTokens.toLocaleString('ru-RU')}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatSec(entry.durationSec)} с
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-right font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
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
                          <td colSpan={8} className="px-4 py-3 text-xs space-y-1.5">
                            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-500">
                              <span>Модель: {entry.model || '—'}</span>
                              <span>
                                Токены: вход {entry.promptTokens} / выход {entry.completionTokens}
                              </span>
                              <span>Цена в USD: ${entry.costUsd.toFixed(6)}</span>
                              <span>Цена в RUB: {formatRub(entry.costRub)}</span>
                            </div>
                            <div className="text-slate-700 dark:text-slate-300">
                              <span className="font-semibold">Логика решения (Decision Log): </span>
                              {entry.reasoningSummary}
                            </div>
                            {entry.details && (
                              <div className="text-slate-500 dark:text-slate-400">
                                <span className="font-semibold">Детали: </span>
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
