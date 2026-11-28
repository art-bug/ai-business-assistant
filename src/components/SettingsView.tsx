import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Language, SettingsStatus } from '../types';

interface SettingsViewProps {
  language: Language;
  settings: SettingsStatus;
  onSettingsUpdated: (next: SettingsStatus) => void;
  onLogRefresh: () => void;
  onBack: () => void;
}

export function SettingsView({
  language,
  settings,
  onSettingsUpdated,
  onLogRefresh,
  onBack,
}: SettingsViewProps) {
  const [openaiToken, setOpenaiToken] = useState('');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState(
    settings.openaiBaseUrl || 'https://api.openai.com/v1',
  );
  const [openaiModel, setOpenaiModel] = useState(settings.openaiModel || 'gpt-4o');
  const [openaiCheckModel, setOpenaiCheckModel] = useState(
    settings.openaiCheckModel || 'gpt-6-luna',
  );
  const [mcpServerUrl, setMcpServerUrl] = useState(
    settings.openaiMcpServerUrl || '',
  );
  const [mcpAuthToken, setMcpAuthToken] = useState('');
  const [openaiBusy, setOpenaiBusy] = useState(false);
  const [modelsBusy, setModelsBusy] = useState(false);
  const [openaiStatusText, setOpenaiStatusText] = useState(
    settings.openaiVerifyMessage || '',
  );
  const [openaiStatusOk, setOpenaiStatusOk] = useState<boolean | null>(
    settings.hasOpenaiKey ? settings.openaiVerified : null,
  );

  useEffect(() => {
    setOpenaiBaseUrl(settings.openaiBaseUrl || 'https://api.openai.com/v1');
    setOpenaiModel(settings.openaiModel || 'gpt-4o');
    setOpenaiCheckModel(settings.openaiCheckModel || 'gpt-6-luna');
    setMcpServerUrl(settings.openaiMcpServerUrl || '');
  }, [
    settings.openaiBaseUrl,
    settings.openaiModel,
    settings.openaiCheckModel,
    settings.openaiMcpServerUrl,
  ]);

  const modelOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...(settings.availableModels || []),
          openaiModel,
          openaiCheckModel,
        ].filter(Boolean)),
      ),
    [settings.availableModels, openaiModel, openaiCheckModel],
  );

  const handleRefreshModels = async () => {
    setModelsBusy(true);
    try {
      const res = await fetch('/api/settings/openai/models');
      const data = (await res.json()) as {
        settings?: SettingsStatus;
        error?: string;
      };
      if (data.settings) onSettingsUpdated(data.settings);
      if (!res.ok && data.error) {
        setOpenaiStatusOk(false);
        setOpenaiStatusText(data.error);
      }
    } finally {
      setModelsBusy(false);
    }
  };

  const [todoistToken, setTodoistToken] = useState('');
  const [todoistBusy, setTodoistBusy] = useState(false);
  const [todoistStatusText, setTodoistStatusText] = useState(
    settings.todoistVerifyMessage || '',
  );
  const [todoistStatusOk, setTodoistStatusOk] = useState<boolean | null>(
    settings.hasTodoistToken ? settings.todoistVerified : null,
  );

  const [googleClientId, setGoogleClientId] = useState(settings.googleClientId || '');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [googleRedirectUri, setGoogleRedirectUri] = useState(
    settings.googleRedirectUri || settings.effectiveCallbackUrl,
  );
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleStatusText, setGoogleStatusText] = useState(
    settings.googleVerifyMessage || '',
  );
  const [googleStatusOk, setGoogleStatusOk] = useState<boolean | null>(
    settings.googleConnected ? true : null,
  );

  const [copiedUri, setCopiedUri] = useState(false);

  // Listen for OAuth popup completion
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (
        !event.origin.endsWith('.run.app') &&
        !event.origin.includes('localhost') &&
        event.origin !== window.location.origin
      ) {
        return;
      }
      if (event.data?.type === 'GOOGLE_OAUTH_SUCCESS') {
        setGoogleBusy(true);
        try {
          const res = await fetch('/api/settings/google/verify', { method: 'POST' });
          const data = (await res.json()) as {
            ok: boolean;
            message: string;
            settings?: SettingsStatus;
          };
          setGoogleStatusOk(data.ok);
          setGoogleStatusText(data.message);
          if (data.settings) onSettingsUpdated(data.settings);
          onLogRefresh();
        } finally {
          setGoogleBusy(false);
        }
      } else if (event.data?.type === 'GOOGLE_OAUTH_ERROR') {
        setGoogleStatusOk(false);
        setGoogleStatusText(String(event.data.message || 'Ошибка OAuth'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handleSaveOpenai = async () => {
    setOpenaiBusy(true);
    try {
      const res = await fetch('/api/settings/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: openaiToken.trim() || undefined,
          openaiBaseUrl: openaiBaseUrl.trim(),
          openaiModel,
          openaiCheckModel,
          mcpServerUrl,
          mcpAuthToken: mcpAuthToken.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus; error?: string };
      if (!res.ok) {
        setOpenaiStatusOk(false);
        setOpenaiStatusText(data.error || 'Ошибка сохранения настроек OpenAI');
        return;
      }
      if (data.settings) {
        onSettingsUpdated(data.settings);
        setOpenaiBaseUrl(data.settings.openaiBaseUrl);
      }
      setOpenaiToken('');
      setMcpAuthToken('');
      setOpenaiStatusText(
        mcpServerUrl.trim()
          ? 'Параметры OpenAI / шлюза и MCP-сервера сохранены на сервере'
          : 'Параметры OpenAI / шлюза сохранены на сервере',
      );
      setOpenaiStatusOk(null);
      onLogRefresh();
    } finally {
      setOpenaiBusy(false);
    }
  };

  const handleVerifyOpenai = async () => {
    setOpenaiBusy(true);
    try {
      const res = await fetch('/api/settings/openai/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: openaiToken.trim() || undefined,
          openaiBaseUrl: openaiBaseUrl.trim(),
          checkModel: openaiCheckModel,
          mcpServerUrl,
          mcpAuthToken: mcpAuthToken.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        settings?: SettingsStatus;
      };
      setOpenaiStatusOk(data.ok);
      setOpenaiStatusText(data.message);
      if (data.settings) {
        onSettingsUpdated(data.settings);
        setOpenaiBaseUrl(data.settings.openaiBaseUrl);
      }
      if (data.ok) {
        setOpenaiToken('');
        setMcpAuthToken('');
      }
      onLogRefresh();
    } finally {
      setOpenaiBusy(false);
    }
  };

  const handleSaveTodoist = async () => {
    setTodoistBusy(true);
    try {
      const res = await fetch('/api/settings/todoist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: todoistToken.trim() || undefined }),
      });
      const data = (await res.json()) as { settings: SettingsStatus };
      onSettingsUpdated(data.settings);
      setTodoistToken('');
      setTodoistStatusText('Токен Todoist сохранён на сервере');
      setTodoistStatusOk(null);
      onLogRefresh();
    } finally {
      setTodoistBusy(false);
    }
  };

  const handleVerifyTodoist = async () => {
    setTodoistBusy(true);
    try {
      const res = await fetch('/api/settings/todoist/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: todoistToken.trim() || undefined }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        settings?: SettingsStatus;
      };
      setTodoistStatusOk(data.ok);
      setTodoistStatusText(data.message);
      if (data.settings) onSettingsUpdated(data.settings);
      if (data.ok) setTodoistToken('');
      onLogRefresh();
    } finally {
      setTodoistBusy(false);
    }
  };

  const handleSaveGoogle = async () => {
    setGoogleBusy(true);
    try {
      const res = await fetch('/api/settings/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: googleClientId,
          clientSecret: googleClientSecret.trim() || undefined,
          redirectUri: googleRedirectUri,
        }),
      });
      const data = (await res.json()) as { settings: SettingsStatus };
      onSettingsUpdated(data.settings);
      setGoogleClientSecret('');
      setGoogleStatusText('Параметры Google Calendar сохранены');
      onLogRefresh();
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleVerifyGoogle = async () => {
    setGoogleBusy(true);
    try {
      // Save first if edits were typed
      await fetch('/api/settings/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: googleClientId,
          clientSecret: googleClientSecret.trim() || undefined,
          redirectUri: googleRedirectUri,
        }),
      });

      // Check if already authorized; if not, open Google OAuth popup directly
      const verifyRes = await fetch('/api/settings/google/verify', { method: 'POST' });
      const verifyData = (await verifyRes.json()) as {
        ok: boolean;
        message: string;
        settings?: SettingsStatus;
      };
      if (verifyRes.ok && verifyData.ok) {
        setGoogleStatusOk(true);
        setGoogleStatusText(verifyData.message);
        if (verifyData.settings) onSettingsUpdated(verifyData.settings);
        onLogRefresh();
        return;
      }

      const authRes = await fetch('/api/settings/google/auth-url');
      const authData = (await authRes.json()) as { url?: string; error?: string };
      if (!authRes.ok || !authData.url) {
        setGoogleStatusOk(false);
        setGoogleStatusText(authData.error || 'Укажите Client ID и Redirect URI');
        return;
      }

      const popup = window.open(authData.url, 'google_oauth', 'width=540,height=680');
      if (!popup) {
        setGoogleStatusOk(false);
        setGoogleStatusText('Браузер заблокировал всплывающее окно авторизации Google');
      } else {
        setGoogleStatusText('Завершите авторизацию в открывшемся окне Google...');
      }
    } finally {
      setGoogleBusy(false);
    }
  };

  const copyCallbackUrl = () => {
    navigator.clipboard.writeText(settings.effectiveCallbackUrl);
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 1800);
  };

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Header */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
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
              {language === 'ru' ? 'Настройки' : 'Settings'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ru'
                ? 'Токены и секреты шифруются и хранятся строго на сервере'
                : 'Tokens and secrets are encrypted and stored strictly on the server'}
            </p>
          </div>
        </div>
      </div>

      {/* 2-Column Settings Body */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* LEFT COLUMN: Доступы */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-6">
            <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
              <KeyRound className="w-4 h-4 text-blue-600" />
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                {language === 'ru' ? 'Доступы' : 'Access Credentials'}
              </h2>
            </div>

            {/* 1. OpenAI / API Token + Base URL + MCP + Save + Verify */}
            <div className="space-y-3 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Токен OpenAI / API
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={openaiToken}
                  onChange={(e) => setOpenaiToken(e.target.value)}
                  placeholder={
                    settings.hasOpenaiKey
                      ? '•••••••••••• (введите новый для замены)'
                      : 'Введите API-токен...'
                  }
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                />
                <button
                  type="button"
                  disabled={openaiBusy}
                  onClick={handleSaveOpenai}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  disabled={openaiBusy}
                  onClick={handleVerifyOpenai}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0"
                >
                  {openaiBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Проверить</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  OpenAI API Base URL (необязательно)
                </label>
                <input
                  type="url"
                  value={openaiBaseUrl}
                  onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  MCP-сервер (URL, необязательно)
                </label>
                <input
                  type="url"
                  value={mcpServerUrl}
                  onChange={(e) => setMcpServerUrl(e.target.value)}
                  placeholder="https://example.com/mcp"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Bearer-токен MCP (необязательно)
                </label>
                <input
                  type="password"
                  value={mcpAuthToken}
                  onChange={(e) => setMcpAuthToken(e.target.value)}
                  placeholder={
                    settings.hasMcpAuthToken
                      ? '•••••••••••• (введите новый для замены)'
                      : 'Оставьте пустым, чтобы передавать токен OpenAI'
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                />
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Проверка отправляет эхо-запрос к модели{' '}
                <span className="font-mono">{openaiCheckModel}</span>. При наличии MCP-сервера
                запрашивается список инструментов с Bearer-авторизацией.
              </p>

              {openaiStatusText && (
                <div
                  className={`flex items-start gap-1.5 text-xs ${
                    openaiStatusOk === true
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : openaiStatusOk === false
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {openaiStatusOk === true && (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  {openaiStatusOk === false && (
                    <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span className="break-words">{openaiStatusText}</span>
                </div>
              )}
            </div>

            {/* 2. Todoist Token + Save + Verify */}
            <div className="space-y-2.5 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Токен Todoist
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={todoistToken}
                  onChange={(e) => setTodoistToken(e.target.value)}
                  placeholder={
                    settings.hasTodoistToken
                      ? '•••••••••••• (введите новый для замены)'
                      : 'Введите API token Todoist...'
                  }
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                />
                <button
                  type="button"
                  disabled={todoistBusy}
                  onClick={handleSaveTodoist}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  disabled={todoistBusy}
                  onClick={handleVerifyTodoist}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0"
                >
                  {todoistBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Проверить</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Проверка запрашивает список всех проектов и задач через Todoist API v1.
              </p>

              {todoistStatusText && (
                <div
                  className={`flex items-start gap-1.5 text-xs ${
                    todoistStatusOk === true
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : todoistStatusOk === false
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {todoistStatusOk === true && (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  {todoistStatusOk === false && (
                    <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{todoistStatusText}</span>
                </div>
              )}
            </div>

            {/* 3. Google Calendar: Client ID, Client Secret, Redirect URI + Save + Verify */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Google Calendar
                </label>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Client ID
                  </label>
                  <input
                    type="text"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.target.value)}
                    placeholder="1234567890-xxx.apps.googleusercontent.com"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Client Secret
                  </label>
                  <input
                    type="password"
                    value={googleClientSecret}
                    onChange={(e) => setGoogleClientSecret(e.target.value)}
                    placeholder={
                      settings.hasGoogleClientSecret
                        ? '•••••••••••• (введите новый для замены)'
                        : 'GOCSPX-...'
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Google Redirect URI
                  </label>
                  <input
                    type="url"
                    value={googleRedirectUri}
                    onChange={(e) => setGoogleRedirectUri(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleSaveGoogle}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Сохранить
                </button>
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={handleVerifyGoogle}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                >
                  {googleBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Проверить</span>
                </button>
              </div>

              {googleStatusText && (
                <div
                  className={`flex items-start gap-1.5 text-xs ${
                    googleStatusOk === true
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : googleStatusOk === false
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {googleStatusOk === true && (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  {googleStatusOk === false && (
                    <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{googleStatusText}</span>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Параметры моделей и OAuth-справка */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
            <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                {language === 'ru'
                  ? 'Параметры моделей и интеграций'
                  : 'Model & Integration Parameters'}
              </h2>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Рабочая модель OpenAI для диалогов и анализа
                </label>
                <select
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono outline-none focus:border-blue-500"
                >
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Модель для эхо-проверки токена
                </label>
                <select
                  value={openaiCheckModel}
                  onChange={(e) => setOpenaiCheckModel(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-mono outline-none focus:border-blue-500"
                >
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveOpenai}
                  disabled={openaiBusy}
                  className="px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-medium cursor-pointer"
                >
                  Применить параметры моделей
                </button>
                <button
                  type="button"
                  onClick={handleRefreshModels}
                  disabled={modelsBusy || !settings.hasOpenaiKey}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${modelsBusy ? 'animate-spin' : ''}`} />
                  <span>Обновить модели</span>
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Callback URL для Google Cloud Console
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Добавьте этот адрес в разделе Authorized redirect URIs вашего OAuth 2.0
                клиента в Google Cloud Console:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                  {settings.effectiveCallbackUrl}
                </code>
                <button
                  type="button"
                  onClick={copyCallbackUrl}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedUri ? 'Скопировано' : 'Копировать'}</span>
                </button>
              </div>
              <a
                href="https://console.cloud.google.com/apis/credentials"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline pt-1"
              >
                <span>Открыть Google Cloud Credentials</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-400">Конвертация цен</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  1 USD = 80.00 RUB
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-400">Серверная речь (STT)</div>
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  OpenAI Whisper
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
