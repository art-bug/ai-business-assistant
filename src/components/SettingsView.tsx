import {
  ArrowLeft,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  Pencil,
  Phone,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  API_PROVIDER_PRESETS,
  CALL_MODELS,
  DEFAULT_CALL_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  detectApiProvider,
  getCallModelOfficialBaseUrl,
  getCallModelProviderLabel,
  getDefaultEchoCheckModelId,
  getDialogModelLabel,
  getEchoCheckModels,
  getSttProviderOfficialBaseUrl,
  isCallModelId,
  isEchoCheckModelId,
  isEndpointConnectionMode,
  STT_PROVIDERS,
} from '../models';
import type {
  ApiProviderId,
  CallModelId,
  EchoCheckModelId,
  EndpointConnectionMode,
  Language,
  NemotronStatus,
  SettingsStatus,
  SttProvider,
} from '../types';

type SettingsSectionId =
  | 'credentials'
  | 'integrations'
  | 'openai'
  | 'todoist'
  | 'telegram'
  | 'google'
  | 'stt'
  | 'call';

type CallModelDraft = {
  endpointMode: EndpointConnectionMode;
  baseUrl: string;
  token: string;
  statusText: string;
  statusOk: boolean | null;
};

function readCallConfigForModel(
  settings: SettingsStatus,
  modelId: CallModelId,
): {
  endpointMode: EndpointConnectionMode;
  baseUrl: string;
  hasApiKey: boolean;
  verified: boolean;
  verifyMessage: string;
} {
  const entry = settings.callConfigs?.[modelId];
  if (entry) {
    return {
      endpointMode: isEndpointConnectionMode(entry.endpointMode)
        ? entry.endpointMode
        : 'default',
      baseUrl: entry.baseUrl || '',
      hasApiKey: Boolean(entry.hasApiKey),
      verified: Boolean(entry.verified),
      verifyMessage: entry.verifyMessage || '',
    };
  }
  const active = isCallModelId(settings.callModel)
    ? settings.callModel
    : DEFAULT_CALL_MODEL;
  if (modelId === active) {
    return {
      endpointMode: isEndpointConnectionMode(settings.callEndpointMode)
        ? settings.callEndpointMode
        : 'default',
      baseUrl: settings.callBaseUrl || '',
      hasApiKey: Boolean(settings.hasCallApiKey),
      verified: Boolean(settings.callVerified),
      verifyMessage: settings.callVerifyMessage || '',
    };
  }
  return {
    endpointMode: 'default',
    baseUrl: '',
    hasApiKey: false,
    verified: false,
    verifyMessage: '',
  };
}

function buildCallDraftFromSettings(
  settings: SettingsStatus,
  modelId: CallModelId,
): CallModelDraft {
  const cfg = readCallConfigForModel(settings, modelId);
  return {
    endpointMode: cfg.endpointMode,
    baseUrl: cfg.baseUrl,
    token: '',
    statusText: cfg.verifyMessage,
    statusOk:
      cfg.hasApiKey || cfg.verified || cfg.verifyMessage ? cfg.verified : null,
  };
}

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
    settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL,
  );
  const [selectedProvider, setSelectedProvider] = useState<ApiProviderId>(() =>
    detectApiProvider(settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL),
  );
  const [baseUrlExpandOpen, setBaseUrlExpandOpen] = useState(false);
  const [mcpEnabled, setMcpEnabled] = useState(() =>
    Boolean(settings.openaiMcpServerUrl?.trim() || settings.hasMcpAuthToken),
  );
  const currentUsdToRub =
    typeof settings.usdToRubRate === 'number' &&
    Number.isFinite(settings.usdToRubRate) &&
    settings.usdToRubRate > 0
      ? settings.usdToRubRate
      : 80;
  const [editingRate, setEditingRate] = useState(false);
  const [rateDraft, setRateDraft] = useState(currentUsdToRub.toFixed(2));
  const [rateBusy, setRateBusy] = useState(false);
  const [rateError, setRateError] = useState('');
  useEffect(() => {
    if (!editingRate) {
      setRateDraft(currentUsdToRub.toFixed(2));
    }
  }, [currentUsdToRub, editingRate]);

  const [collapsedSections, setCollapsedSections] = useState<
    Record<SettingsSectionId, boolean>
  >(() => {
    const missingAnyCredential =
      !settings.hasOpenaiKey ||
      !settings.hasTodoistToken ||
      !settings.hasTelegramToken ||
      !settings.googleConnected;
    return {
      credentials: !missingAnyCredential,
      integrations: true,
      openai: settings.hasOpenaiKey,
      todoist: settings.hasTodoistToken,
      telegram: settings.hasTelegramToken,
      google: settings.googleConnected,
      stt: true,
      call: true,
    };
  });
  const toggleSection = (id: SettingsSectionId) => {
    setCollapsedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };
  const baseUrlInputRef = useRef<HTMLInputElement>(null);

  const [openaiCheckModel, setOpenaiCheckModel] = useState<EchoCheckModelId>(
    isEchoCheckModelId(settings.openaiCheckModel)
      ? settings.openaiCheckModel
      : 'gpt-6-luna',
  );
  const [mcpServerUrl, setMcpServerUrl] = useState(
    settings.openaiMcpServerUrl || '',
  );
  const [mcpAuthToken, setMcpAuthToken] = useState('');
  const [openaiBusy, setOpenaiBusy] = useState(false);
  const [openaiStatusText, setOpenaiStatusText] = useState(
    settings.openaiVerifyMessage || '',
  );
  const [openaiStatusOk, setOpenaiStatusOk] = useState<boolean | null>(
    settings.hasOpenaiKey ? settings.openaiVerified : null,
  );

  const sameSavedBaseUrl = useMemo(() => {
    return (
      (openaiBaseUrl || '').trim().replace(/\/+$/, '').toLowerCase() ===
      (settings.openaiBaseUrl || '').trim().replace(/\/+$/, '').toLowerCase()
    );
  }, [openaiBaseUrl, settings.openaiBaseUrl]);

  const echoCheckOptions = useMemo(() => {
    return getEchoCheckModels(
      openaiBaseUrl,
      sameSavedBaseUrl ? settings.availableModels : undefined,
    );
  }, [openaiBaseUrl, sameSavedBaseUrl, settings.availableModels]);

  const defaultEchoCheckModel = useMemo(() => {
    return getDefaultEchoCheckModelId(
      openaiBaseUrl,
      sameSavedBaseUrl ? settings.availableModels : undefined,
    );
  }, [openaiBaseUrl, sameSavedBaseUrl, settings.availableModels]);

  const effectiveCheckModel: EchoCheckModelId = echoCheckOptions.some(
    (m) => m.id === openaiCheckModel,
  )
    ? openaiCheckModel
    : defaultEchoCheckModel;

  const hasMultipleEchoProviders = useMemo(() => {
    const providers = new Set(echoCheckOptions.map((m) => m.providerLabel));
    return providers.size > 1;
  }, [echoCheckOptions]);

  const providerSummaryLabel = useMemo(() => {
    const matched = API_PROVIDER_PRESETS.find((p) => p.id === selectedProvider);
    if (matched) return matched.label;
    try {
      const host = new URL(openaiBaseUrl.trim()).hostname;
      return host || (language === 'ru' ? 'Свой шлюз' : 'Custom gateway');
    } catch {
      return language === 'ru' ? 'Свой шлюз' : 'Custom gateway';
    }
  }, [selectedProvider, openaiBaseUrl, language]);

  const [sttProvider, setSttProvider] = useState<SttProvider>(
    settings.sttProvider === 'openai_whisper' ? 'openai_whisper' : 'nemotron',
  );
  const [sttEndpointMode, setSttEndpointMode] = useState<EndpointConnectionMode>(
    isEndpointConnectionMode(settings.sttEndpointMode)
      ? settings.sttEndpointMode
      : 'default',
  );
  const [callModel, setCallModel] = useState<CallModelId>(
    isCallModelId(settings.callModel) ? settings.callModel : DEFAULT_CALL_MODEL,
  );
  const [callDraftsByModel, setCallDraftsByModel] = useState<
    Record<CallModelId, CallModelDraft>
  >(() => ({
    'gemini-4-live': buildCallDraftFromSettings(settings, 'gemini-4-live'),
    'gpt-live-1.1': buildCallDraftFromSettings(settings, 'gpt-live-1.1'),
  }));
  const [callBusy, setCallBusy] = useState(false);
  const activeCallConfig = readCallConfigForModel(settings, callModel);
  const activeCallDraft = callDraftsByModel[callModel];
  const callEndpointMode = activeCallDraft.endpointMode;
  const callBaseUrl = activeCallDraft.baseUrl;
  const callToken = activeCallDraft.token;
  const callStatusText = activeCallDraft.statusText;
  const callStatusOk = activeCallDraft.statusOk;
  const updateCallDraft = (modelId: CallModelId, patch: Partial<CallModelDraft>) => {
    setCallDraftsByModel((prev) => ({
      ...prev,
      [modelId]: {
        ...prev[modelId],
        ...patch,
      },
    }));
  };
  const [sttBaseUrl, setSttBaseUrl] = useState(settings.sttBaseUrl || '');
  const [sttToken, setSttToken] = useState('');
  const [sttBusy, setSttBusy] = useState(false);
  const [sttStatusText, setSttStatusText] = useState(
    settings.sttOpenaiVerifyMessage || '',
  );
  const [sttStatusOk, setSttStatusOk] = useState<boolean | null>(
    settings.hasSttOpenaiKey || settings.sttOpenaiVerified || settings.sttOpenaiVerifyMessage
      ? settings.sttOpenaiVerified
      : null,
  );
  const [nemotronStatus, setNemotronStatus] = useState<NemotronStatus>(
    settings.nemotronStatus || {
      installed: false,
      downloading: false,
      progressPercent: 0,
      downloadedBytes: 0,
      totalBytes: 682_000_000,
      currentFile: '',
      error: '',
      modelLabel: 'NVIDIA Nemotron 3.5 ASR (0.6B INT8)',
    },
  );

  const [telegramToken, setTelegramToken] = useState('');
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [telegramStatusText, setTelegramStatusText] = useState(
    settings.telegramVerifyMessage || '',
  );
  const [telegramStatusOk, setTelegramStatusOk] = useState<boolean | null>(
    settings.hasTelegramToken ? settings.telegramVerified : null,
  );

  const prevSavedBaseUrlRef = useRef(settings.openaiBaseUrl);

  useEffect(() => {
    if (prevSavedBaseUrlRef.current === settings.openaiBaseUrl) return;
    prevSavedBaseUrlRef.current = settings.openaiBaseUrl;
    const nextBaseUrl = settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL;
    setOpenaiBaseUrl(nextBaseUrl);
    setSelectedProvider(detectApiProvider(nextBaseUrl));
  }, [settings.openaiBaseUrl]);

  useEffect(() => {
    if (!sameSavedBaseUrl) return;
    setOpenaiCheckModel(
      isEchoCheckModelId(settings.openaiCheckModel)
        ? settings.openaiCheckModel
        : 'gpt-6-luna',
    );
  }, [settings.openaiCheckModel, sameSavedBaseUrl]);

  useEffect(() => {
    setMcpServerUrl(settings.openaiMcpServerUrl || '');
  }, [settings.openaiMcpServerUrl]);

  useEffect(() => {
    setSttProvider(
      settings.sttProvider === 'openai_whisper' ? 'openai_whisper' : 'nemotron',
    );
  }, [settings.sttProvider]);

  useEffect(() => {
    setSttEndpointMode(
      isEndpointConnectionMode(settings.sttEndpointMode)
        ? settings.sttEndpointMode
        : 'default',
    );
  }, [settings.sttEndpointMode]);

  useEffect(() => {
    setSttBaseUrl(settings.sttBaseUrl || '');
  }, [settings.sttBaseUrl]);

  useEffect(() => {
    setCallModel(
      isCallModelId(settings.callModel) ? settings.callModel : DEFAULT_CALL_MODEL,
    );
  }, [settings.callModel]);

  const prevSavedCallConfigsRef = useRef<Record<CallModelId, string>>({
    'gemini-4-live': JSON.stringify(
      readCallConfigForModel(settings, 'gemini-4-live'),
    ),
    'gpt-live-1.1': JSON.stringify(
      readCallConfigForModel(settings, 'gpt-live-1.1'),
    ),
  });

  useEffect(() => {
    const modelIds: CallModelId[] = ['gemini-4-live', 'gpt-live-1.1'];
    setCallDraftsByModel((prev) => {
      let next = prev;
      for (const mid of modelIds) {
        const cfg = readCallConfigForModel(settings, mid);
        const sig = JSON.stringify(cfg);
        if (prevSavedCallConfigsRef.current[mid] !== sig) {
          prevSavedCallConfigsRef.current[mid] = sig;
          next = {
            ...next,
            [mid]: {
              ...next[mid],
              endpointMode: cfg.endpointMode,
              baseUrl: cfg.baseUrl,
            },
          };
        }
      }
      return next;
    });
  }, [
    settings.callConfigs,
    settings.callEndpointMode,
    settings.callBaseUrl,
    settings.hasCallApiKey,
    settings.callVerified,
    settings.callVerifyMessage,
    settings.callModel,
  ]);

  useEffect(() => {
    if (settings.nemotronStatus) {
      setNemotronStatus(settings.nemotronStatus);
    }
  }, [settings.nemotronStatus]);

  useEffect(() => {
    let cancelled = false;
    const fetchStatus = async () => {
      try {
        const res = await fetch('/api/settings/stt/nemotron/status');
        if (!res.ok) return;
        const data = (await res.json()) as {
          nemotronStatus?: NemotronStatus;
          settings?: SettingsStatus;
        };
        if (cancelled) return;
        if (data.nemotronStatus) setNemotronStatus(data.nemotronStatus);
        if (data.nemotronStatus?.installed && !nemotronStatus.installed && data.settings) {
          onSettingsUpdated(data.settings);
          onLogRefresh();
        }
      } catch {
        // ignore transient error
      }
    };

    void fetchStatus();
    if (!nemotronStatus.downloading) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(fetchStatus, 900);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [nemotronStatus.downloading, nemotronStatus.installed]);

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
        setGoogleStatusText(
          String(
            event.data.message || (language === 'ru' ? 'Ошибка OAuth' : 'OAuth error'),
          ),
        );
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [language]);

  const handleCheckModelChange = async (nextModel: EchoCheckModelId) => {
    setOpenaiCheckModel(nextModel);
    if (!sameSavedBaseUrl) {
      // User picked a different provider/Base URL locally; persist check model when saving/verifying that provider
      return;
    }
    try {
      const res = await fetch('/api/settings/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ openaiCheckModel: nextModel }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus };
      if (res.ok && data.settings) {
        onSettingsUpdated(data.settings);
      }
    } catch {
      // ignore transient error; next Save/Verify will send current state
    }
  };

  const handleProviderSelect = (nextProvider: ApiProviderId) => {
    setSelectedProvider(nextProvider);
    if (nextProvider === 'custom') {
      const currentDetected = detectApiProvider(openaiBaseUrl);
      if (currentDetected !== 'custom') {
        setOpenaiBaseUrl('');
      }
      window.setTimeout(() => baseUrlInputRef.current?.focus(), 0);
      return;
    }
    const preset = API_PROVIDER_PRESETS.find((p) => p.id === nextProvider);
    if (preset) {
      setOpenaiBaseUrl(preset.baseUrl);
      const nextDefault = getDefaultEchoCheckModelId(preset.baseUrl);
      if (nextDefault) {
        setOpenaiCheckModel(nextDefault);
      }
    }
  };

  const handleBaseUrlInputChange = (rawUrl: string) => {
    setOpenaiBaseUrl(rawUrl);
    const detected = rawUrl.trim() ? detectApiProvider(rawUrl) : selectedProvider;
    setSelectedProvider(detected);
  };

  const handleSaveOpenai = async () => {
    setOpenaiBusy(true);
    try {
      const targetBaseUrl =
        openaiBaseUrl.trim() ||
        API_PROVIDER_PRESETS.find((p) => p.id === selectedProvider)?.baseUrl ||
        DEFAULT_OPENAI_BASE_URL;
      const res = await fetch('/api/settings/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: openaiToken.trim() || undefined,
          openaiBaseUrl: targetBaseUrl,
          openaiCheckModel: effectiveCheckModel,
          mcpServerUrl: mcpEnabled ? mcpServerUrl : '',
          mcpAuthToken: mcpEnabled ? mcpAuthToken.trim() || undefined : undefined,
        }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus; error?: string };
      if (!res.ok) {
        setOpenaiStatusOk(false);
        setOpenaiStatusText(
          data.error ||
            (language === 'ru'
              ? 'Ошибка сохранения настроек API'
              : 'Failed to save API settings'),
        );
        return;
      }
      if (data.settings) {
        onSettingsUpdated(data.settings);
        setOpenaiBaseUrl(data.settings.openaiBaseUrl);
        setSelectedProvider(detectApiProvider(data.settings.openaiBaseUrl));
      }
      setOpenaiToken('');
      setMcpAuthToken('');
      setOpenaiStatusText(
        mcpEnabled && mcpServerUrl.trim()
          ? language === 'ru'
            ? 'Параметры подключения API и MCP-сервера сохранены на сервере'
            : 'API and MCP server settings saved on the server'
          : language === 'ru'
            ? 'Параметры подключения API сохранены на сервере'
            : 'API connection settings saved on the server',
      );
      setOpenaiStatusOk(null);
      onLogRefresh();
    } finally {
      setOpenaiBusy(false);
    }
  };

  const handleSaveCurrencyRate = async () => {
    const parsed = Number(rateDraft.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100000) {
      setRateError(
        language === 'ru'
          ? 'Введите число от 0.01 до 100000'
          : 'Enter a number between 0.01 and 100000',
      );
      return;
    }
    setRateBusy(true);
    setRateError('');
    try {
      const res = await fetch('/api/settings/currency-rate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usdToRubRate: parsed }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus; error?: string };
      if (!res.ok || !data.settings) {
        setRateError(
          data.error ||
            (language === 'ru' ? 'Не удалось сохранить курс' : 'Failed to save rate'),
        );
        return;
      }
      onSettingsUpdated(data.settings);
      setEditingRate(false);
      onLogRefresh();
    } finally {
      setRateBusy(false);
    }
  };

  const handleVerifyOpenai = async () => {
    setOpenaiBusy(true);
    try {
      const targetBaseUrl =
        openaiBaseUrl.trim() ||
        API_PROVIDER_PRESETS.find((p) => p.id === selectedProvider)?.baseUrl ||
        DEFAULT_OPENAI_BASE_URL;
      const res = await fetch('/api/settings/openai/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: openaiToken.trim() || undefined,
          openaiBaseUrl: targetBaseUrl,
          checkModel: effectiveCheckModel,
          mcpServerUrl: mcpEnabled ? mcpServerUrl : '',
          mcpAuthToken: mcpEnabled ? mcpAuthToken.trim() || undefined : undefined,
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
        setSelectedProvider(detectApiProvider(data.settings.openaiBaseUrl));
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

  const handleSelectSttProvider = async (nextProvider: SttProvider) => {
    setSttProvider(nextProvider);
    setSttBusy(true);
    try {
      const res = await fetch('/api/settings/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sttProvider: nextProvider }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus };
      if (data.settings) onSettingsUpdated(data.settings);
      onLogRefresh();
    } finally {
      setSttBusy(false);
    }
  };

  const handleSelectCallModel = async (nextCallModel: CallModelId) => {
    setCallModel(nextCallModel);
    setCallBusy(true);
    try {
      const res = await fetch('/api/settings/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callModel: nextCallModel }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus };
      if (data.settings) onSettingsUpdated(data.settings);
      onLogRefresh();
    } finally {
      setCallBusy(false);
    }
  };

  const handleSaveCall = async () => {
    const targetModel = callModel;
    const draft = callDraftsByModel[targetModel];
    setCallBusy(true);
    try {
      const res = await fetch('/api/settings/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callModel: targetModel,
          callEndpointMode: draft.endpointMode,
          ...(draft.endpointMode === 'custom'
            ? { callBaseUrl: draft.baseUrl.trim() }
            : {}),
          ...(draft.endpointMode !== 'default' && draft.token.trim()
            ? { callApiKey: draft.token.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus; error?: string };
      if (!res.ok) {
        updateCallDraft(targetModel, {
          statusOk: false,
          statusText:
            data.error ||
            (language === 'ru'
              ? 'Ошибка сохранения параметров звонка'
              : 'Failed to save voice call settings'),
        });
        return;
      }
      if (data.settings) {
        onSettingsUpdated(data.settings);
        const saved = readCallConfigForModel(data.settings, targetModel);
        prevSavedCallConfigsRef.current[targetModel] = JSON.stringify(saved);
        updateCallDraft(targetModel, {
          endpointMode: saved.endpointMode,
          baseUrl: saved.baseUrl,
          token: '',
          statusOk: null,
          statusText:
            language === 'ru'
              ? 'Параметры модели звонка сохранены на сервере'
              : 'Voice call settings saved on the server',
        });
      } else {
        updateCallDraft(targetModel, {
          token: '',
          statusOk: null,
          statusText:
            language === 'ru'
              ? 'Параметры модели звонка сохранены на сервере'
              : 'Voice call settings saved on the server',
        });
      }
      onLogRefresh();
    } finally {
      setCallBusy(false);
    }
  };

  const handleVerifyCall = async () => {
    const targetModel = callModel;
    const draft = callDraftsByModel[targetModel];
    setCallBusy(true);
    try {
      const res = await fetch('/api/settings/call/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callModel: targetModel,
          callEndpointMode: draft.endpointMode,
          ...(draft.endpointMode === 'custom'
            ? { callBaseUrl: draft.baseUrl.trim() }
            : {}),
          ...(draft.endpointMode !== 'default' && draft.token.trim()
            ? { callApiKey: draft.token.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        settings?: SettingsStatus;
      };
      if (data.settings) {
        onSettingsUpdated(data.settings);
        const saved = readCallConfigForModel(data.settings, targetModel);
        prevSavedCallConfigsRef.current[targetModel] = JSON.stringify(saved);
        updateCallDraft(targetModel, {
          endpointMode: saved.endpointMode,
          baseUrl: saved.baseUrl,
          statusOk: data.ok,
          statusText: data.message,
          ...(data.ok ? { token: '' } : {}),
        });
      } else {
        updateCallDraft(targetModel, {
          statusOk: data.ok,
          statusText: data.message,
          ...(data.ok ? { token: '' } : {}),
        });
      }
      onLogRefresh();
    } finally {
      setCallBusy(false);
    }
  };

  const handleClearCallToken = async () => {
    const targetModel = callModel;
    setCallBusy(true);
    try {
      const res = await fetch('/api/settings/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callModel: targetModel, clearCallApiKey: true }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus };
      if (data.settings) {
        onSettingsUpdated(data.settings);
        const saved = readCallConfigForModel(data.settings, targetModel);
        prevSavedCallConfigsRef.current[targetModel] = JSON.stringify(saved);
      }
      updateCallDraft(targetModel, {
        token: '',
        statusOk: null,
        statusText:
          language === 'ru'
            ? 'Отдельный токен удалён'
            : 'Dedicated token removed',
      });
      onLogRefresh();
    } finally {
      setCallBusy(false);
    }
  };

  const handleSaveStt = async () => {
    setSttBusy(true);
    try {
      const res = await fetch('/api/settings/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sttProvider,
          sttEndpointMode,
          ...(sttEndpointMode === 'custom' ? { sttBaseUrl: sttBaseUrl.trim() } : {}),
          ...(sttEndpointMode !== 'default' && sttToken.trim()
            ? { sttApiKey: sttToken.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus; error?: string };
      if (!res.ok) {
        setSttStatusOk(false);
        setSttStatusText(
          data.error ||
            (language === 'ru'
              ? 'Ошибка сохранения настроек речи'
              : 'Failed to save speech settings'),
        );
        return;
      }
      if (data.settings) {
        onSettingsUpdated(data.settings);
        setSttBaseUrl(data.settings.sttBaseUrl || '');
        setSttEndpointMode(data.settings.sttEndpointMode);
      }
      setSttToken('');
      setSttStatusOk(null);
      setSttStatusText(
        language === 'ru'
          ? 'Параметры распознавания речи сохранены на сервере'
          : 'Speech recognition settings saved on the server',
      );
      onLogRefresh();
    } finally {
      setSttBusy(false);
    }
  };

  const handleVerifyStt = async () => {
    setSttBusy(true);
    try {
      const res = await fetch('/api/settings/stt/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sttProvider,
          sttEndpointMode,
          ...(sttEndpointMode === 'custom' ? { sttBaseUrl: sttBaseUrl.trim() } : {}),
          ...(sttEndpointMode !== 'default' && sttToken.trim()
            ? { sttApiKey: sttToken.trim() }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        settings?: SettingsStatus;
      };
      setSttStatusOk(data.ok);
      setSttStatusText(data.message);
      if (data.settings) {
        onSettingsUpdated(data.settings);
        setSttBaseUrl(data.settings.sttBaseUrl || '');
        setSttEndpointMode(data.settings.sttEndpointMode);
      }
      if (data.ok) setSttToken('');
      onLogRefresh();
    } finally {
      setSttBusy(false);
    }
  };

  const handleClearSttToken = async () => {
    setSttBusy(true);
    try {
      const res = await fetch('/api/settings/stt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearSttApiKey: true }),
      });
      const data = (await res.json()) as { settings?: SettingsStatus };
      if (data.settings) onSettingsUpdated(data.settings);
      setSttToken('');
      setSttStatusOk(null);
      setSttStatusText(
        language === 'ru'
          ? 'Отдельный токен удалён'
          : 'Dedicated token removed',
      );
      onLogRefresh();
    } finally {
      setSttBusy(false);
    }
  };

  const handleDownloadNemotron = async () => {
    setSttBusy(true);
    try {
      const res = await fetch('/api/settings/stt/nemotron/download', {
        method: 'POST',
      });
      const data = (await res.json()) as {
        nemotronStatus?: NemotronStatus;
        settings?: SettingsStatus;
      };
      if (data.nemotronStatus) setNemotronStatus(data.nemotronStatus);
      if (data.settings) onSettingsUpdated(data.settings);
    } finally {
      setSttBusy(false);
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
      setTodoistStatusText(
        language === 'ru'
          ? 'Токен Todoist сохранён на сервере'
          : 'Todoist token saved on the server',
      );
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

  const handleSaveTelegram = async () => {
    setTelegramBusy(true);
    try {
      const res = await fetch('/api/settings/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: telegramToken.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { settings: SettingsStatus };
      if (data.settings) {
        onSettingsUpdated(data.settings);
      }
      setTelegramToken('');
      setTelegramStatusOk(null);
      setTelegramStatusText(
        language === 'ru'
          ? 'Настройки Telegram-бота сохранены на сервере'
          : 'Telegram bot settings saved on the server',
      );
      onLogRefresh();
    } finally {
      setTelegramBusy(false);
    }
  };

  const handleVerifyTelegram = async () => {
    setTelegramBusy(true);
    try {
      const res = await fetch('/api/settings/telegram/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: telegramToken.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message: string;
        settings?: SettingsStatus;
      };
      setTelegramStatusOk(data.ok);
      setTelegramStatusText(data.message);
      if (data.settings) {
        onSettingsUpdated(data.settings);
      }
      if (data.ok) setTelegramToken('');
      onLogRefresh();
    } finally {
      setTelegramBusy(false);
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
          redirectUri: settings.effectiveCallbackUrl,
        }),
      });
      const data = (await res.json()) as { settings: SettingsStatus };
      onSettingsUpdated(data.settings);
      setGoogleClientSecret('');
      setGoogleStatusText(
        language === 'ru'
          ? 'Параметры Google Calendar сохранены'
          : 'Google Calendar settings saved',
      );
      onLogRefresh();
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleVerifyGoogle = async () => {
    setGoogleBusy(true);
    try {
      await fetch('/api/settings/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: googleClientId,
          clientSecret: googleClientSecret.trim() || undefined,
          redirectUri: settings.effectiveCallbackUrl,
        }),
      });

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
        setGoogleStatusText(
          authData.error ||
            (language === 'ru'
              ? 'Укажите Client ID и Redirect URI'
              : 'Enter Client ID and Redirect URI'),
        );
        return;
      }

      const popup = window.open(authData.url, 'google_oauth', 'width=540,height=680');
      if (!popup) {
        setGoogleStatusOk(false);
        setGoogleStatusText(
          language === 'ru'
            ? 'Браузер заблокировал всплывающее окно авторизации Google'
            : 'Browser blocked the Google authorization popup window',
        );
      } else {
        setGoogleStatusText(
          language === 'ru'
            ? 'Завершите авторизацию в открывшемся окне Google...'
            : 'Complete authorization in the opened Google window...',
        );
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
      <div className="px-6 py-4 border-b border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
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
      <div className="flex-1 overflow-y-auto p-6 pb-12">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* LEFT COLUMN: Доступы */}
          <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
            <button
              type="button"
              data-testid="section-toggle-credentials"
              aria-expanded={!collapsedSections.credentials}
              onClick={() => toggleSection('credentials')}
              className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer group ${
                !collapsedSections.credentials
                  ? 'border-b border-slate-300 dark:border-slate-600 pb-3'
                  : ''
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <KeyRound className="w-4 h-4 text-blue-600 shrink-0" />
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                  {language === 'ru' ? 'Доступы' : 'Access credentials'}
                </h2>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                <span>
                  {[
                    settings.hasOpenaiKey,
                    settings.hasTodoistToken,
                    settings.hasTelegramToken,
                    settings.googleConnected,
                  ].filter(Boolean).length}
                  /4
                </span>
                {collapsedSections.credentials ? (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                )}
              </span>
            </button>

            {!collapsedSections.credentials && (
              <div className="pt-5 space-y-5">
                {/* 1. OpenAI / API Token + Echo Check Model + Base URL + MCP */}
                <div className="space-y-3 pb-4 border-b border-slate-300 dark:border-slate-600">
              <button
                type="button"
                data-testid="section-toggle-openai"
                aria-expanded={!collapsedSections.openai}
                onClick={() => toggleSection('openai')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {language === 'ru' ? 'Токен OpenAI / API' : 'OpenAI / API token'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  <span className="truncate max-w-[160px]">{providerSummaryLabel}</span>
                  {collapsedSections.openai ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {!collapsedSections.openai && (
                <div className="space-y-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      value={openaiToken}
                      onChange={(e) => setOpenaiToken(e.target.value)}
                      placeholder={
                        settings.hasOpenaiKey
                          ? language === 'ru'
                            ? '•••••••••••• (введите новый для замены)'
                            : '•••••••••••• (enter a new token to replace)'
                          : language === 'ru'
                            ? 'Введите API-токен...'
                            : 'Enter API token...'
                      }
                      className="flex-1 min-w-[140px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                    />
                    <button
                      type="button"
                      disabled={openaiBusy}
                      onClick={handleSaveOpenai}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                    >
                      {language === 'ru' ? 'Сохранить' : 'Save'}
                    </button>
                    <button
                      type="button"
                      disabled={openaiBusy}
                      onClick={handleVerifyOpenai}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0"
                    >
                      {openaiBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                    </button>
                  </div>

                  {/* Echo check model directly below main API token (strictly per-provider models, no custom ID) */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="echo-check-model-select"
                      className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      {language === 'ru'
                        ? 'Модель для проверки токена'
                        : 'Model for token check'}
                    </label>
                    <select
                      id="echo-check-model-select"
                      data-testid="echo-check-model-select"
                      value={effectiveCheckModel}
                      onChange={(e) => {
                        void handleCheckModelChange(e.target.value as EchoCheckModelId);
                      }}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-medium outline-none focus:border-blue-500 cursor-pointer"
                    >
                      {echoCheckOptions.map((m) => {
                        const label = language === 'en' ? m.labelEn : m.labelRu;
                        return (
                          <option key={m.id} value={m.id}>
                            {hasMultipleEchoProviders ? `${m.providerLabel} · ${label}` : label}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {/* Outer Collapsible Expand (borderless): Provider & Base URL (+ Nested MCP Expand) */}
                  <div className="rounded-lg bg-slate-50/80 dark:bg-slate-950/60 overflow-hidden">
                    <button
                      type="button"
                      data-testid="base-url-expand-toggle"
                      aria-expanded={baseUrlExpandOpen}
                      onClick={() => setBaseUrlExpandOpen((prev) => !prev)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-900/70 transition-colors cursor-pointer"
                    >
                      <span>
                        {language === 'ru'
                          ? 'Провайдер и адрес API (Base URL)'
                          : 'Provider & API Base URL'}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                        <span className="truncate max-w-[160px]">{providerSummaryLabel}</span>
                        {baseUrlExpandOpen ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </span>
                    </button>

                    {baseUrlExpandOpen && (
                      <div className="px-3 pb-3 pt-1 space-y-3">
                        <div>
                          <label
                            htmlFor="api-provider-select"
                            className="block text-[11px] text-slate-500 mb-1"
                          >
                            {language === 'ru' ? 'Провайдер' : 'Provider'}
                          </label>
                          <select
                            id="api-provider-select"
                            data-testid="api-provider-select"
                            value={selectedProvider}
                            onChange={(e) =>
                              handleProviderSelect(e.target.value as ApiProviderId)
                            }
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium outline-none focus:border-blue-500 cursor-pointer"
                          >
                            <optgroup
                              label={
                                language === 'ru'
                                  ? 'Прямые провайдеры'
                                  : 'Direct providers'
                              }
                            >
                              {API_PROVIDER_PRESETS.filter((p) => !p.isGateway).map(
                                (preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.id === 'openai'
                                      ? language === 'ru'
                                        ? `${preset.label} (по умолчанию)`
                                        : `${preset.label} (default)`
                                      : preset.label}
                                  </option>
                                ),
                              )}
                            </optgroup>
                            <optgroup
                              label={
                                language === 'ru'
                                  ? 'Шлюзы и роутеры'
                                  : 'Gateways & routers'
                              }
                            >
                              {API_PROVIDER_PRESETS.filter((p) => p.isGateway).map(
                                (preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.label}
                                  </option>
                                ),
                              )}
                              <option value="custom">
                                {language === 'ru'
                                  ? 'Свой шлюз (Custom URL)'
                                  : 'Custom gateway URL'}
                              </option>
                            </optgroup>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="openai-base-url-input"
                            className="block text-[11px] text-slate-500 mb-1"
                          >
                            {language === 'ru'
                              ? 'Base URL (адрес API или шлюза)'
                              : 'Base URL (API or gateway endpoint)'}
                          </label>
                          <input
                            ref={baseUrlInputRef}
                            id="openai-base-url-input"
                            data-testid="openai-base-url-input"
                            type="url"
                            value={openaiBaseUrl}
                            onChange={(e) => handleBaseUrlInputChange(e.target.value)}
                            placeholder={DEFAULT_OPENAI_BASE_URL}
                            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                          />
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                            {language === 'ru'
                              ? 'Выберите провайдера или введите любой OpenAI-совместимый URL — в чатах отобразятся все актуальные модели без ограничений.'
                              : 'Pick a provider or enter any OpenAI-compatible URL — chats will show all fresh models without restrictions.'}
                          </p>
                        </div>

                        {/* Checkbox-gated MCP Server & Bearer Token */}
                        <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800/70">
                          <label
                            htmlFor="mcp-enabled-checkbox"
                            className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none"
                          >
                            <input
                              id="mcp-enabled-checkbox"
                              data-testid="mcp-enabled-checkbox"
                              type="checkbox"
                              checked={mcpEnabled}
                              onChange={(e) => setMcpEnabled(e.target.checked)}
                              className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer"
                            />
                            <span>
                              {language === 'ru'
                                ? 'Подключить MCP-сервер'
                                : 'Enable MCP server'}
                            </span>
                            {mcpEnabled && mcpServerUrl.trim() && (
                              <span className="text-[11px] font-normal text-slate-400">
                                ({language === 'ru' ? 'указан' : 'configured'})
                              </span>
                            )}
                          </label>

                          {mcpEnabled && (
                            <div className="pt-2.5 space-y-2.5">
                              <div>
                                <label
                                  htmlFor="mcp-server-url-input"
                                  className="block text-[11px] text-slate-500 mb-1"
                                >
                                  {language === 'ru'
                                    ? 'MCP-сервер (URL, необязательно)'
                                    : 'MCP server URL (optional)'}
                                </label>
                                <input
                                  id="mcp-server-url-input"
                                  data-testid="mcp-server-url-input"
                                  type="url"
                                  value={mcpServerUrl}
                                  onChange={(e) => setMcpServerUrl(e.target.value)}
                                  placeholder="https://example.com/mcp"
                                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor="mcp-bearer-token-input"
                                  className="block text-[11px] text-slate-500 mb-1"
                                >
                                  {language === 'ru'
                                    ? 'Bearer-токен MCP (необязательно)'
                                    : 'MCP Bearer token (optional)'}
                                </label>
                                <input
                                  id="mcp-bearer-token-input"
                                  data-testid="mcp-bearer-token-input"
                                  type="password"
                                  value={mcpAuthToken}
                                  onChange={(e) => setMcpAuthToken(e.target.value)}
                                  placeholder={
                                    settings.hasMcpAuthToken
                                      ? language === 'ru'
                                        ? '•••••••••••• (введите новый для замены)'
                                        : '•••••••••••• (enter a new token to replace)'
                                      : language === 'ru'
                                        ? 'Оставьте пустым, чтобы передавать основной API-токен'
                                        : 'Leave empty to reuse the main API token'
                                  }
                                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {language === 'ru' ? (
                      <>
                        Проверка отправляет эхо-запрос к модели{' '}
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {getDialogModelLabel(effectiveCheckModel, language)}
                        </span>
                        . При наличии MCP-сервера запрашивается список инструментов с Bearer-авторизацией.
                      </>
                    ) : (
                      <>
                        Verification sends an echo request to{' '}
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {getDialogModelLabel(effectiveCheckModel, language)}
                        </span>
                        . If an MCP server is configured, its tool list is fetched with Bearer auth.
                      </>
                    )}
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
              )}
            </div>

            {/* 2. Todoist Token + Save + Verify */}
            <div className="space-y-2.5 pb-5 border-b border-slate-300 dark:border-slate-600">
              <button
                type="button"
                data-testid="section-toggle-todoist"
                aria-expanded={!collapsedSections.todoist}
                onClick={() => toggleSection('todoist')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {language === 'ru' ? 'Токен Todoist' : 'Todoist token'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  {settings.hasTodoistToken && (
                    <span>{language === 'ru' ? 'указан' : 'saved'}</span>
                  )}
                  {collapsedSections.todoist ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {!collapsedSections.todoist && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      value={todoistToken}
                      onChange={(e) => setTodoistToken(e.target.value)}
                      placeholder={
                        settings.hasTodoistToken
                          ? language === 'ru'
                            ? '•••••••••••• (введите новый для замены)'
                            : '•••••••••••• (enter a new token to replace)'
                          : language === 'ru'
                            ? 'Введите API token Todoist...'
                            : 'Enter Todoist API token...'
                      }
                      className="flex-1 min-w-[140px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                    />
                    <button
                      type="button"
                      disabled={todoistBusy}
                      onClick={handleSaveTodoist}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                    >
                      {language === 'ru' ? 'Сохранить' : 'Save'}
                    </button>
                    <button
                      type="button"
                      disabled={todoistBusy}
                      onClick={handleVerifyTodoist}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0"
                    >
                      {todoistBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {language === 'ru'
                      ? 'Проверка запрашивает список всех проектов и задач через Todoist API v1.'
                      : 'Verification fetches all projects and tasks via Todoist API v1.'}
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
              )}
            </div>

            {/* 3. Telegram Bot Token */}
            <div className="space-y-2.5 pb-5 border-b border-slate-300 dark:border-slate-600">
              <button
                type="button"
                data-testid="section-toggle-telegram"
                aria-expanded={!collapsedSections.telegram}
                onClick={() => toggleSection('telegram')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {language === 'ru' ? 'Telegram-бот' : 'Telegram bot'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  {settings.telegramBotUsername && (
                    <span className="font-mono">@{settings.telegramBotUsername}</span>
                  )}
                  {collapsedSections.telegram ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {!collapsedSections.telegram && (
                <div className="space-y-2.5 pt-1">
                  <div>
                    <label
                      htmlFor="telegram-bot-token"
                      className="block text-[11px] text-slate-500 mb-1"
                    >
                      {language === 'ru' ? 'Токен Telegram-бота' : 'Telegram bot token'}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        id="telegram-bot-token"
                        data-testid="telegram-bot-token-input"
                        type="password"
                        value={telegramToken}
                        onChange={(e) => setTelegramToken(e.target.value)}
                        placeholder={
                          settings.hasTelegramToken
                            ? language === 'ru'
                              ? '•••••••••••• (введите новый для замены)'
                              : '•••••••••••• (enter a new token to replace)'
                            : '123456789:ABCdef...'
                        }
                        className="flex-1 min-w-[140px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                      />
                      <button
                        type="button"
                        data-testid="telegram-save-btn"
                        disabled={telegramBusy}
                        onClick={handleSaveTelegram}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                      >
                        {language === 'ru' ? 'Сохранить' : 'Save'}
                      </button>
                      <button
                        type="button"
                        data-testid="telegram-verify-btn"
                        disabled={telegramBusy}
                        onClick={handleVerifyTelegram}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0"
                      >
                        {telegramBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {language === 'ru'
                      ? 'Чтобы бот видел всю переписку группы, отключите Group Privacy в @BotFather (/setprivacy → Disable) и добавьте бота в группу.'
                      : 'To let the bot read all group messages, disable Group Privacy in @BotFather (/setprivacy → Disable) and add the bot to the group.'}
                  </p>

                  {telegramStatusText && (
                    <div
                      className={`flex items-start gap-1.5 text-xs ${
                        telegramStatusOk === true
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : telegramStatusOk === false
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {telegramStatusOk === true && (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      {telegramStatusOk === false && (
                        <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      )}
                      <span className="break-words">{telegramStatusText}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 4. Google Calendar */}
            <div className="space-y-3">
              <button
                type="button"
                data-testid="section-toggle-google"
                aria-expanded={!collapsedSections.google}
                onClick={() => toggleSection('google')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  Google Calendar
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  {settings.googleConnected && (
                    <span>{language === 'ru' ? 'подключён' : 'connected'}</span>
                  )}
                  {collapsedSections.google ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {!collapsedSections.google && (
                <div className="space-y-3 pt-1">
                  <div className="space-y-2.5">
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
                            ? language === 'ru'
                              ? '•••••••••••• (введите новый для замены)'
                              : '•••••••••••• (enter a new secret to replace)'
                            : 'GOCSPX-...'
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                      />
                    </div>

                    <div
                      data-testid="google-callback-url-box"
                      className="pt-1 space-y-1.5"
                    >
                      <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        {language === 'ru'
                          ? 'Callback URL для Google Cloud Console'
                          : 'Callback URL for Google Cloud Console'}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {language === 'ru'
                          ? 'Опционально: при необходимости добавьте этот адрес в разделе Authorized redirect URIs вашего OAuth 2.0 клиента в Google Cloud Console:'
                          : 'Optional: if needed, add this address under Authorized redirect URIs of your OAuth 2.0 client in Google Cloud Console:'}
                      </p>
                      <div className="flex items-center gap-2 min-w-0">
                        <code className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                          {settings.effectiveCallbackUrl}
                        </code>
                        <button
                          type="button"
                          onClick={copyCallbackUrl}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>
                            {copiedUri
                              ? language === 'ru'
                                ? 'Скопировано'
                                : 'Copied'
                              : language === 'ru'
                                ? 'Копировать'
                                : 'Copy'}
                          </span>
                        </button>
                      </div>
                      <a
                        href="https://console.cloud.google.com/apis/credentials"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline pt-0.5"
                      >
                        <span>
                          {language === 'ru'
                            ? 'Открыть Google Cloud Credentials'
                            : 'Open Google Cloud Credentials'}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={handleSaveGoogle}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {language === 'ru' ? 'Сохранить' : 'Save'}
                    </button>
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={handleVerifyGoogle}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                    >
                      {googleBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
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
              )}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Серверная речь (STT) и интеграции */}
          <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
            <button
              type="button"
              data-testid="section-toggle-integrations"
              aria-expanded={!collapsedSections.integrations}
              onClick={() => toggleSection('integrations')}
              className={`w-full flex items-center justify-between gap-2 text-left cursor-pointer group ${
                !collapsedSections.integrations
                  ? 'border-b border-slate-300 dark:border-slate-600 pb-3'
                  : ''
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <AudioLines className="w-4 h-4 text-blue-600 shrink-0" />
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate">
                  {language === 'ru'
                    ? 'Параметры моделей и интеграций'
                    : 'Model & integration parameters'}
                </h2>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                <span className="truncate max-w-[160px]">
                  {sttProvider === 'openai_whisper' ? 'OpenAI STT' : 'Nemotron'} ·{' '}
                  {CALL_MODELS.find((m) => m.id === callModel)?.[
                    language === 'en' ? 'labelEn' : 'labelRu'
                  ] || callModel}
                </span>
                {collapsedSections.integrations ? (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                )}
              </span>
            </button>

            {!collapsedSections.integrations && (
              <div className="pt-5 space-y-5">
                {/* Серверная речь (STT) */}
                <div className="space-y-3">
              <button
                type="button"
                data-testid="section-toggle-stt"
                aria-expanded={!collapsedSections.stt}
                onClick={() => toggleSection('stt')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {language === 'ru' ? 'Серверная речь (STT)' : 'Server speech (STT)'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  <span className="truncate max-w-[160px]">
                    {sttProvider === 'openai_whisper'
                      ? 'OpenAI GPT-Transcribe'
                      : 'NVIDIA Nemotron'}
                  </span>
                  {collapsedSections.stt ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {!collapsedSections.stt && (
                <div className="space-y-3 pt-1">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {language === 'ru'
                      ? 'Движок распознавания голосовых сообщений и расшифровки аудио/видео совещаний.'
                      : 'Speech recognition engine for voice dictation and meeting transcription.'}
                  </p>

                  <div
                    role="radiogroup"
                    aria-label={
                      language === 'ru' ? 'Движок серверной речи' : 'Server speech provider'
                    }
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  >
                    {STT_PROVIDERS.map((provider) => {
                      const selected = sttProvider === provider.id;
                      return (
                        <button
                          key={provider.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`stt-provider-${provider.id}`}
                          disabled={sttBusy}
                          onClick={() => handleSelectSttProvider(provider.id)}
                          className={`flex items-start justify-between gap-2 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            selected
                              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 text-slate-900 dark:text-slate-100'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">
                              {language === 'en' ? provider.labelEn : provider.labelRu}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {language === 'en' ? provider.descEn : provider.descRu}
                            </div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                              selected
                                ? 'border-blue-600 bg-blue-600 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {selected && <Check className="w-2.5 h-2.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {sttProvider === 'openai_whisper' ? (
                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
                      <div className="space-y-2">
                        <label
                          htmlFor="stt-endpoint-mode"
                          className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                        >
                          Base URL
                        </label>
                        <select
                          id="stt-endpoint-mode"
                          data-testid="stt-endpoint-mode"
                          value={sttEndpointMode}
                          disabled={sttBusy}
                          onChange={(e) =>
                            setSttEndpointMode(e.target.value as EndpointConnectionMode)
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium outline-none focus:border-blue-500 cursor-pointer"
                        >
                          <option value="default">
                            {language === 'ru' ? 'По умолчанию' : 'Default'}
                          </option>
                          <option value="provider">OpenAI</option>
                          <option value="custom">
                            {language === 'ru' ? 'Кастомный' : 'Custom'}
                          </option>
                        </select>

                        <input
                          id="stt-whisper-base-url"
                          data-testid="stt-whisper-base-url"
                          aria-label="Base URL"
                          type="text"
                          disabled={sttEndpointMode !== 'custom'}
                          value={
                            sttEndpointMode === 'default'
                              ? settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL
                              : sttEndpointMode === 'provider'
                                ? getSttProviderOfficialBaseUrl('openai_whisper')
                                : sttBaseUrl
                          }
                          onChange={(e) => setSttBaseUrl(e.target.value)}
                          placeholder={DEFAULT_OPENAI_BASE_URL}
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono disabled:opacity-75 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800/70"
                        />
                      </div>

                      {sttEndpointMode !== 'default' ? (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label
                              htmlFor="stt-whisper-token"
                              className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                            >
                              {language === 'ru'
                                ? 'Токен для транскрибации'
                                : 'Transcription token'}
                            </label>
                            {settings.hasSttOpenaiKey && (
                              <button
                                type="button"
                                disabled={sttBusy}
                                onClick={handleClearSttToken}
                                className="text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer transition-colors"
                              >
                                {language === 'ru' ? 'Удалить токен' : 'Clear token'}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              id="stt-whisper-token"
                              data-testid="stt-whisper-token"
                              type="password"
                              value={sttToken}
                              onChange={(e) => setSttToken(e.target.value)}
                              placeholder={
                                settings.hasSttOpenaiKey
                                  ? language === 'ru'
                                    ? '•••••••••••• (введите новый для замены)'
                                    : '•••••••••••• (enter a new token to replace)'
                                  : language === 'ru'
                                    ? 'Введите токен для транскрибации...'
                                    : 'Enter transcription token...'
                              }
                              className="flex-1 min-w-[160px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500 font-mono"
                            />
                            <button
                              type="button"
                              disabled={sttBusy}
                              onClick={handleSaveStt}
                              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
                            >
                              {language === 'ru' ? 'Сохранить' : 'Save'}
                            </button>
                            <button
                              type="button"
                              disabled={sttBusy}
                              onClick={handleVerifyStt}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap"
                            >
                              {sttBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={sttBusy}
                            onClick={handleSaveStt}
                            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {language === 'ru' ? 'Сохранить' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={sttBusy}
                            onClick={handleVerifyStt}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {sttBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                          </button>
                        </div>
                      )}

                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {sttEndpointMode === 'default'
                          ? language === 'ru'
                            ? `Используются общий Base URL (${settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL}) и основной токен API из блока «Доступы».`
                            : `Uses the shared Base URL (${settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL}) and main API token from Access credentials.`
                          : sttEndpointMode === 'provider'
                            ? language === 'ru'
                              ? 'Используется официальный Base URL OpenAI. В этом режиме нужен отдельный токен — общий токен из блока «Доступы» не используется.'
                              : 'Uses OpenAI’s official Base URL. A dedicated token is required in this mode — the shared token is not used.'
                            : language === 'ru'
                              ? 'Укажите кастомный OpenAI-совместимый Base URL и отдельный токен — общий токен из блока «Доступы» не используется.'
                              : 'Enter a custom OpenAI-compatible Base URL and a dedicated token — the shared token is not used.'}
                      </p>

                      {sttStatusText && (
                        <div
                          className={`flex items-start gap-1.5 text-xs ${
                            sttStatusOk === true
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : sttStatusOk === false
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {sttStatusOk === true && (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          {sttStatusOk === false && (
                            <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          <span className="break-words">{sttStatusText}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {nemotronStatus.modelLabel}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {nemotronStatus.installed
                              ? language === 'ru'
                                ? 'Модель установлена локально на сервере и готова к расшифровке.'
                                : 'Model is installed locally and ready for speech recognition.'
                              : nemotronStatus.downloading
                                ? language === 'ru'
                                  ? `Загрузка${nemotronStatus.currentFile ? ` (${nemotronStatus.currentFile})` : ''}...`
                                  : `Downloading${nemotronStatus.currentFile ? ` (${nemotronStatus.currentFile})` : ''}...`
                                : language === 'ru'
                                  ? 'Модель ещё не установлена локально (~650 МБ).'
                                  : 'Model is not installed locally (~650 MB).'}
                          </div>
                        </div>

                        {nemotronStatus.installed ? (
                          <span
                            data-testid="nemotron-installed-badge"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{language === 'ru' ? 'Установлена' : 'Installed'}</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            data-testid="download-nemotron-btn"
                            disabled={sttBusy || nemotronStatus.downloading}
                            onClick={handleDownloadNemotron}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer shrink-0 transition-colors"
                          >
                            {nemotronStatus.downloading ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {nemotronStatus.downloading
                                ? language === 'ru'
                                  ? `Загрузка ${nemotronStatus.progressPercent}%`
                                  : `Downloading ${nemotronStatus.progressPercent}%`
                                : language === 'ru'
                                  ? 'Скачать Nemotron'
                                  : 'Download Nemotron'}
                            </span>
                          </button>
                        )}
                      </div>

                      {nemotronStatus.downloading && (
                        <div className="space-y-1">
                          <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 transition-all duration-300"
                              style={{ width: `${Math.max(4, nemotronStatus.progressPercent)}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400">
                            <span>
                              {(nemotronStatus.downloadedBytes / 1_048_576).toFixed(1)} /{' '}
                              {(nemotronStatus.totalBytes / 1_048_576).toFixed(0)} MB
                            </span>
                            <span>{nemotronStatus.progressPercent}%</span>
                          </div>
                        </div>
                      )}

                      {nemotronStatus.error && (
                        <div className="flex items-start gap-1.5 text-xs text-red-600 dark:text-red-400">
                          <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span className="break-words">{nemotronStatus.error}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Модель для звонка */}
            <div className="pt-4 border-t border-slate-300 dark:border-slate-600 space-y-3">
              <button
                type="button"
                data-testid="section-toggle-call"
                aria-expanded={!collapsedSections.call}
                onClick={() => toggleSection('call')}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                  <Phone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{language === 'ru' ? 'Модель для звонка' : 'Call model'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400 shrink-0">
                  <span className="truncate max-w-[160px]">
                    {CALL_MODELS.find((m) => m.id === callModel)?.[
                      language === 'en' ? 'labelEn' : 'labelRu'
                    ] || callModel}
                  </span>
                  {collapsedSections.call ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  )}
                </span>
              </button>

              {!collapsedSections.call && (
                <div className="space-y-3 pt-1">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {language === 'ru'
                      ? 'Голосовая модель для живого разговора по кнопке «Позвонить».'
                      : 'Real-time voice model used when pressing the Call button.'}
                  </p>

                  <div
                    role="radiogroup"
                    aria-label={language === 'ru' ? 'Модель для звонка' : 'Call model'}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  >
                    {CALL_MODELS.map((item) => {
                      const selected = callModel === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          data-testid={`call-model-${item.id}`}
                          disabled={callBusy}
                          onClick={() => handleSelectCallModel(item.id)}
                          className={`flex items-start justify-between gap-2 p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                            selected
                              ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">
                              {language === 'en' ? item.labelEn : item.labelRu}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                              {language === 'en' ? item.descEn : item.descRu}
                            </div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                              selected
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {selected && <Check className="w-2.5 h-2.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    data-call-model={callModel}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3"
                  >
                    <div className="space-y-2">
                      <label
                        htmlFor="call-endpoint-mode"
                        className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                      >
                        Base URL
                      </label>
                      <select
                        id="call-endpoint-mode"
                        data-testid="call-endpoint-mode"
                        value={callEndpointMode}
                        disabled={callBusy}
                        onChange={(e) =>
                          updateCallDraft(callModel, {
                            endpointMode: e.target.value as EndpointConnectionMode,
                          })
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-medium outline-none focus:border-emerald-500 cursor-pointer"
                      >
                        <option value="default">
                          {language === 'ru' ? 'По умолчанию' : 'Default'}
                        </option>
                        <option value="provider">
                          {getCallModelProviderLabel(callModel)}
                        </option>
                        <option value="custom">
                          {language === 'ru' ? 'Кастомный' : 'Custom'}
                        </option>
                      </select>

                      <input
                        id="call-base-url"
                        data-testid="call-base-url"
                        aria-label="Base URL"
                        type="text"
                        disabled={callEndpointMode !== 'custom'}
                        value={
                          callEndpointMode === 'default'
                            ? settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL
                            : callEndpointMode === 'provider'
                              ? getCallModelOfficialBaseUrl(callModel)
                              : callBaseUrl
                        }
                        onChange={(e) =>
                          updateCallDraft(callModel, { baseUrl: e.target.value })
                        }
                        placeholder={getCallModelOfficialBaseUrl(callModel)}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 font-mono disabled:opacity-75 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800/70"
                      />
                    </div>

                    {callEndpointMode !== 'default' ? (
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label
                            htmlFor="call-token"
                            className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                          >
                            {language === 'ru' ? 'Токен для звонка' : 'Voice call token'}
                          </label>
                          {activeCallConfig.hasApiKey && (
                            <button
                              type="button"
                              disabled={callBusy}
                              onClick={handleClearCallToken}
                              className="text-[11px] font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer transition-colors"
                            >
                              {language === 'ru' ? 'Удалить токен' : 'Clear token'}
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            id="call-token"
                            data-testid="call-token"
                            type="password"
                            value={callToken}
                            onChange={(e) =>
                              updateCallDraft(callModel, { token: e.target.value })
                            }
                            placeholder={
                              activeCallConfig.hasApiKey
                                ? language === 'ru'
                                  ? '•••••••••••• (введите новый для замены)'
                                  : '•••••••••••• (enter a new token to replace)'
                                : language === 'ru'
                                  ? 'Введите токен для звонка...'
                                  : 'Enter voice call token...'
                            }
                            className="flex-1 min-w-[160px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:border-emerald-500 font-mono"
                          />
                          <button
                            type="button"
                            disabled={callBusy}
                            onClick={handleSaveCall}
                            className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {language === 'ru' ? 'Сохранить' : 'Save'}
                          </button>
                          <button
                            type="button"
                            disabled={callBusy}
                            onClick={handleVerifyCall}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            {callBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={callBusy}
                          onClick={handleSaveCall}
                          className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          {language === 'ru' ? 'Сохранить' : 'Save'}
                        </button>
                        <button
                          type="button"
                          disabled={callBusy}
                          onClick={handleVerifyCall}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          {callBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                          <span>{language === 'ru' ? 'Проверить' : 'Verify'}</span>
                        </button>
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {callEndpointMode === 'default'
                        ? language === 'ru'
                          ? `Используются общий Base URL (${settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL}) и основной токен API из блока «Доступы».`
                          : `Uses the shared Base URL (${settings.openaiBaseUrl || DEFAULT_OPENAI_BASE_URL}) and main API token from Access credentials.`
                        : callEndpointMode === 'provider'
                          ? language === 'ru'
                            ? `Используется официальный Base URL ${getCallModelProviderLabel(callModel)} (${getCallModelOfficialBaseUrl(callModel)}). В этом режиме нужен отдельный токен — общий токен из блока «Доступы» не используется.`
                            : `Uses the official ${getCallModelProviderLabel(callModel)} Base URL (${getCallModelOfficialBaseUrl(callModel)}). A dedicated token is required in this mode — the shared token is not used.`
                          : language === 'ru'
                            ? 'Укажите кастомный Base URL шлюза и отдельный токен для звонков — общий токен из блока «Доступы» не используется.'
                            : 'Enter a custom gateway Base URL and a dedicated voice call token — the shared token is not used.'}
                    </p>

                    {callStatusText && (
                      <div
                        className={`flex items-start gap-1.5 text-xs ${
                          callStatusOk === true
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : callStatusOk === false
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {callStatusOk === true && (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        )}
                        {callStatusOk === false && (
                          <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        )}
                        <span className="break-words">{callStatusText}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
              </div>
            )}
          </div>
        </div>

        {/* Centered Summary Metrics Below Both Global Settings Blocks */}
        <div
          data-testid="settings-summary-bar"
          className="max-w-3xl mx-auto mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs"
        >
          {editingRate ? (
            <div
              data-testid="currency-rate-editor"
              className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-500 ring-2 ring-blue-500/15 text-center space-y-1.5"
            >
              <div className="text-slate-500 dark:text-slate-400">
                {language === 'ru' ? 'Конвертация цен (1 USD)' : 'Currency conversion (1 USD)'}
              </div>
              <div className="flex items-center justify-center gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100000"
                  autoFocus
                  data-testid="currency-rate-input"
                  value={rateDraft}
                  disabled={rateBusy}
                  onChange={(e) => {
                    setRateDraft(e.target.value);
                    if (rateError) setRateError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveCurrencyRate();
                    } else if (e.key === 'Escape') {
                      setEditingRate(false);
                      setRateDraft(currentUsdToRub.toFixed(2));
                      setRateError('');
                    }
                  }}
                  className="w-24 px-2 py-1 text-center font-mono tabular-nums text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 outline-none focus:border-blue-500"
                />
                <span className="font-mono text-[11px] text-slate-500">RUB</span>
                <button
                  type="button"
                  disabled={rateBusy}
                  aria-label={language === 'ru' ? 'Сохранить курс' : 'Save rate'}
                  onClick={() => void handleSaveCurrencyRate()}
                  className="p-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-60"
                >
                  {rateBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Check className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={rateBusy}
                  aria-label={language === 'ru' ? 'Отмена' : 'Cancel'}
                  onClick={() => {
                    setEditingRate(false);
                    setRateDraft(currentUsdToRub.toFixed(2));
                    setRateError('');
                  }}
                  className="p-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              {rateError && (
                <div className="text-[10px] text-red-600 dark:text-red-400">
                  {rateError}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              data-testid="currency-rate-card"
              aria-label={
                language === 'ru'
                  ? 'Изменить курс конвертации'
                  : 'Edit conversion rate'
              }
              onClick={() => {
                setRateDraft(currentUsdToRub.toFixed(2));
                setRateError('');
                setEditingRate(true);
              }}
              className="relative group w-full p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-center transition-colors cursor-pointer"
            >
              <Pencil className="w-3 h-3 absolute top-2.5 right-2.5 text-slate-300 dark:text-slate-600 opacity-100 group-hover:opacity-0 group-focus-visible:opacity-0 transition-opacity duration-150" />
              <div className="text-slate-500 dark:text-slate-400">
                {language === 'ru' ? 'Конвертация цен' : 'Currency conversion'}
              </div>
              <div className="mt-1 flex justify-center">
                <div className="inline-flex items-center px-2.5 py-0.5 -my-0.5 rounded-full font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 bg-transparent group-hover:bg-slate-100 dark:group-hover:bg-slate-800/80 group-focus-visible:bg-slate-100 dark:group-focus-visible:bg-slate-800/80 transition-colors duration-150">
                  <span>1 USD =</span>
                  <span className="inline-block mx-0.5 px-1.5 py-0.5 -my-0.5 rounded-md border border-transparent bg-transparent group-hover:bg-white dark:group-hover:bg-slate-900 group-hover:border-slate-300 dark:group-hover:border-slate-600 group-focus-visible:bg-white dark:group-focus-visible:bg-slate-900 group-focus-visible:border-slate-300 dark:group-focus-visible:border-slate-600 transition-colors duration-150">
                    {currentUsdToRub.toFixed(2)}
                  </span>
                  <span>RUB</span>
                </div>
              </div>
              <span
                role="tooltip"
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-full mt-2 z-20 whitespace-nowrap rounded-md bg-slate-900 dark:bg-slate-700 px-2.5 py-1 text-[11px] font-medium text-white shadow-md opacity-0 translate-y-0.5 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-all duration-150"
              >
                <span className="absolute left-1/2 -translate-x-1/2 -top-1 w-2 h-2 rotate-45 bg-slate-900 dark:bg-slate-700" />
                {language === 'ru' ? 'Изменить курс' : 'Edit rate'}
              </span>
            </button>
          )}
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
            <div className="text-slate-500 dark:text-slate-400">
              {language === 'ru' ? 'Активная речь (STT)' : 'Active speech (STT)'}
            </div>
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {sttProvider === 'openai_whisper'
                ? 'OpenAI GPT-Transcribe'
                : 'NVIDIA Nemotron'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
            <div className="text-slate-500 dark:text-slate-400">
              {language === 'ru' ? 'Модель звонка' : 'Call model'}
            </div>
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {CALL_MODELS.find((m) => m.id === callModel)?.[
                language === 'en' ? 'labelEn' : 'labelRu'
              ] || callModel}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
