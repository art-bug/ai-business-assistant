import { Moon, Phone, PhoneOff, Sun } from 'lucide-react';
import { I18N } from '../i18n';
import type { LiveCallState } from '../hooks/useLiveCall';
import type { ActiveViewMode, Language, ThemeMode } from '../types';

interface HeaderBarProps {
  language: Language;
  onLanguageChange: (lang: Language) => void;
  theme: ThemeMode;
  onThemeToggle: () => void;
  viewMode: ActiveViewMode;
  activeContextLabel: string;
  callState: LiveCallState;
  callDurationSec: number;
  callModelLabel: string;
  onCallToggle: () => void;
}

function formatCallTimer(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function HeaderBar({
  language,
  onLanguageChange,
  theme,
  onThemeToggle,
  viewMode,
  activeContextLabel,
  callState,
  callDurationSec,
  callModelLabel,
  onCallToggle,
}: HeaderBarProps) {
  const t = I18N[language];
  const sectionSuffix =
    viewMode === 'admin'
      ? t.admin
      : viewMode === 'settings'
        ? t.settings
        : activeContextLabel;

  const isCallOn = callState !== 'idle';

  return (
    <header className="h-12 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 sm:px-4 flex items-center justify-between gap-3 sm:gap-6 min-w-0">
      <div className="flex items-center gap-3 min-w-0">
        <span className="font-display font-semibold text-base tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
          {t.appName}
        </span>
        <span className="text-slate-300 dark:text-slate-700 shrink-0">/</span>
        <span className="text-sm text-slate-600 dark:text-slate-400 truncate">
          {sectionSuffix}
        </span>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          data-testid="live-call-btn"
          onClick={onCallToggle}
          title={
            isCallOn
              ? language === 'ru'
                ? `Завершить звонок (${callModelLabel})`
                : `End call (${callModelLabel})`
              : language === 'ru'
                ? `Позвонить (${callModelLabel})`
                : `Call (${callModelLabel})`
          }
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            isCallOn
              ? 'bg-red-100 hover:bg-red-200 text-red-800 border-red-300 dark:bg-red-950/60 dark:hover:bg-red-900/70 dark:text-red-300 dark:border-red-700'
              : 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 dark:text-emerald-300 dark:border-emerald-700'
          }`}
        >
          {isCallOn ? (
            <>
              <PhoneOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                {language === 'ru' ? 'Завершить' : 'End call'}
              </span>
              <span className="font-mono tabular-nums text-[11px] opacity-90">
                {formatCallTimer(callDurationSec)}
              </span>
            </>
          ) : (
            <>
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span>{language === 'ru' ? 'Позвонить' : 'Call'}</span>
            </>
          )}
        </button>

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
