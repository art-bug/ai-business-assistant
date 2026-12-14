import { Check, ShieldAlert, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Language } from '../types';

interface ConfirmDeleteButtonProps {
  language: Language;
  onConfirm: () => void | Promise<void>;
  variant?: 'icon' | 'button' | 'menu-item';
  label?: string;
  confirmLabel?: string;
  title?: string;
  revealOnGroupHover?: boolean;
  className?: string;
  stopPropagation?: boolean;
  disabled?: boolean;
  testId?: string;
}

export function ConfirmDeleteButton({
  language,
  onConfirm,
  variant = 'icon',
  label,
  confirmLabel,
  title,
  revealOnGroupHover = false,
  className = '',
  stopPropagation = true,
  disabled = false,
  testId,
}: ConfirmDeleteButtonProps) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const defaultLabel = label ?? (language === 'ru' ? 'Удалить' : 'Delete');
  const defaultConfirm =
    confirmLabel ?? (language === 'ru' ? 'Подтвердить?' : 'Confirm?');
  const firstClickHint =
    title ??
    (language === 'ru'
      ? `${defaultLabel} (нажмите дважды для подтверждения)`
      : `${defaultLabel} (click twice to confirm)`);
  const secondClickHint =
    language === 'ru'
      ? 'Нажмите ещё раз для удаления'
      : 'Click again to confirm deletion';

  useEffect(() => {
    if (!armed) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setArmed(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setArmed(false);
      }
    };
    const timer = window.setTimeout(() => setArmed(false), 4500);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [armed]);

  const executeConfirm = async (e: React.MouseEvent) => {
    if (stopPropagation) e.stopPropagation();
    if (disabled || busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };

  const handleFirstClick = (e: React.MouseEvent) => {
    if (stopPropagation) e.stopPropagation();
    if (disabled || busy) return;
    setArmed(true);
  };

  const handleCancel = (e: React.MouseEvent) => {
    if (stopPropagation) e.stopPropagation();
    setArmed(false);
  };

  if (variant === 'menu-item') {
    if (armed) {
      return (
        <div
          ref={containerRef}
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
          }}
          className="px-1.5 py-1"
        >
          <div className="flex items-center gap-1 rounded-md bg-red-600 text-white p-0.5 shadow-sm ring-2 ring-red-500/25">
            <button
              type="button"
              data-testid={testId}
              disabled={disabled || busy}
              onClick={executeConfirm}
              title={secondClickHint}
              className="flex-1 flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{defaultConfirm}</span>
            </button>
            <button
              type="button"
              onClick={handleCancel}
              aria-label={language === 'ru' ? 'Отмена' : 'Cancel'}
              className="p-1 rounded hover:bg-red-700/80 text-white/85 hover:text-white cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      );
    }

    return (
      <div ref={containerRef} className="relative">
        <button
          type="button"
          data-testid={testId}
          disabled={disabled || busy}
          onClick={handleFirstClick}
          title={firstClickHint}
          className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer ${className}`}
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          <span>{defaultLabel}</span>
        </button>
      </div>
    );
  }

  if (variant === 'button') {
    return (
      <div ref={containerRef} className="relative inline-flex items-center gap-1 shrink-0">
        {armed ? (
          <>
            <button
              type="button"
              data-testid={testId}
              disabled={disabled || busy}
              onClick={executeConfirm}
              title={secondClickHint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white border border-red-600 text-xs font-medium shadow-sm ring-2 ring-red-500/25 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{defaultConfirm}</span>
            </button>
            <button
              type="button"
              onClick={handleCancel}
              aria-label={language === 'ru' ? 'Отмена' : 'Cancel'}
              title={language === 'ru' ? 'Отмена' : 'Cancel'}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </>
        ) : (
          <button
            type="button"
            data-testid={testId}
            disabled={disabled || busy}
            onClick={handleFirstClick}
            title={firstClickHint}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              className ||
              'border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>{defaultLabel}</span>
          </button>
        )}
      </div>
    );
  }

  // Default: 'icon' variant for compact list rows
  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center shrink-0 ${
        revealOnGroupHover
          ? armed
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity'
          : ''
      }`}
    >
      <button
        type="button"
        data-testid={testId}
        disabled={disabled || busy}
        onClick={handleFirstClick}
        aria-label={firstClickHint}
        title={firstClickHint}
        className={`p-1 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer ${className}`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>

      {/* Hovering confirmation overlay when armed */}
      {armed && (
        <div
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
          }}
          className="absolute right-0 top-1/2 -translate-y-1/2 z-30 flex items-center gap-0.5 rounded-lg border border-red-300 dark:border-red-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-0.5 shadow-lg ring-2 ring-red-500/20"
        >
          <button
            type="button"
            onClick={handleCancel}
            aria-label={language === 'ru' ? 'Отмена' : 'Cancel'}
            title={language === 'ru' ? 'Отмена' : 'Cancel'}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={executeConfirm}
            title={secondClickHint}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span>{defaultConfirm}</span>
          </button>
        </div>
      )}
    </div>
  );
}
