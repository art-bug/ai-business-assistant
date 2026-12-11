import { Moon, Sun } from 'lucide-react';
import { I18N } from '../i18n';
import type { ActiveViewMode, Language, ThemeMode } from '../types';

interface HeaderBarProps {
  language: Language;
  onLanguageChange: (lang: Language) => void;
  theme: ThemeMode;
  onThemeToggle: () => void;
  viewMode: ActiveViewMode;
  activeContextLabel: string;
}

export function HeaderBar({
  language,
  onLanguageChange,
  theme,
  onThemeToggle,
  viewMode,
  activeContextLabel,
}: HeaderBarProps) {
  const t = I18N[language];
  const sectionSuffix =
    viewMode === 'admin'
      ? t.admin
      : viewMode === 'settings'
        ? t.settings
        : activeContextLabel;

  return (
    <header className="h-12 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 flex items-center justify-between gap-8">
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-display font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
          {t.appName}
        </span>
        <span className="text-slate-300 dark:text-slate-700 shrink-0">/</span>
        <span className="text-sm text-slate-600 dark:text-slate-400 truncate">
          {sectionSuffix}
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <div
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5"
          role="group"
          aria-label="Language"
        >
          <button
            type="button"
            onClick={() => onLanguageChange('ru')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              language === 'ru'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            RU
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange('en')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              language === 'en'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            EN
          </button>
        </div>

        <button
          type="button"
          onClick={onThemeToggle}
          title={
            language === 'ru'
              ? theme === 'dark'
                ? 'Светлая тема'
                : 'Тёмная тема'
              : theme === 'dark'
                ? 'Light theme'
                : 'Dark theme'
          }
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="w-3.5 h-3.5 text-orange-400" />
              <span>{language === 'ru' ? 'Светлая' : 'Light'}</span>
            </>
          ) : (
            <>
              <Moon className="w-3.5 h-3.5 text-blue-600" />
              <span>{language === 'ru' ? 'Тёмная' : 'Dark'}</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
