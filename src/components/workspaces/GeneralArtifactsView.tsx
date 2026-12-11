import { ExternalLink, FileSpreadsheet, ListChecks, Table2 } from 'lucide-react';
import { I18N } from '../../i18n';
import type { ChatMessage, Language, WorkspaceArtifact } from '../../types';

interface GeneralArtifactsViewProps {
  language: Language;
  chatTitle: string;
  messages: ChatMessage[];
}

export function GeneralArtifactsView({
  language,
  chatTitle,
  messages,
}: GeneralArtifactsViewProps) {
  const t = I18N[language];
  const artifacts: WorkspaceArtifact[] = messages.flatMap((m) => m.artifacts || []);

  if (artifacts.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/60 flex items-center justify-center mb-4">
          <Table2 className="w-6 h-6 text-blue-600 dark:text-blue-400" />
        </div>
        <h3 className="font-display font-semibold text-base text-slate-900 dark:text-slate-100">
          {t.artifactsEmptyTitle}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mt-2 leading-relaxed">
          {t.artifactsEmptyDesc}
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-6 space-y-6">
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h2 className="font-display font-semibold text-lg text-slate-900 dark:text-slate-100">
            {chatTitle}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? `Материалы диалога · ${artifacts.length}`
              : `Conversation artifacts · ${artifacts.length}`}
          </p>
        </div>
      </div>

      <div className="space-y-5">
        {artifacts.map((art) => (
          <div
            key={art.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  {art.type === 'table' && (
                    <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                  {art.type === 'list' && (
                    <ListChecks className="w-4 h-4 text-orange-600 shrink-0" />
                  )}
                  <span>{art.title}</span>
                </h3>
                {art.subtitle && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {art.subtitle}
                  </p>
                )}
              </div>
              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                {new Date(art.createdAt).toLocaleTimeString(
                  language === 'ru' ? 'ru-RU' : 'en-US',
                  {
                    hour: '2-digit',
                    minute: '2-digit',
                  },
                )}
              </span>
            </div>

            {art.type === 'table' && art.columns && art.rows && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800">
                      {art.columns.map((col, i) => (
                        <th
                          key={i}
                          className="px-3.5 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {art.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 tabular-nums"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {art.type === 'list' && art.items && (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {art.items.map((item, idx) => (
                  <li key={idx} className="py-2.5 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {item.label}
                      </div>
                      {item.detail && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {item.detail}
                        </div>
                      )}
                    </div>
                    {item.meta && (
                      <span className="text-xs font-mono text-slate-500 shrink-0">
                        {item.meta}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {(art.type === 'text' || art.type === 'summary') && art.content && (
              <div className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                {art.content}
              </div>
            )}

            {art.type === 'links' && art.links && (
              <div className="space-y-2">
                {art.links.map((lnk, idx) => (
                  <a
                    key={idx}
                    href={lnk.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-blue-600 dark:text-blue-400 truncate">
                        {lnk.label}
                      </div>
                      {lnk.note && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {lnk.note}
                        </div>
                      )}
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
