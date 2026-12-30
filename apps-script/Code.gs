var FD_USD_TO_RUB = 80;
var FD_CHUNK_SIZE = 7500;
var FD_TODOIST_BASE = 'https://api.todoist.com/api/v1';

var FD_PROVIDER_URLS = {
  openai: 'https://api.openai.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai',
  anthropic: 'https://api.anthropic.com/v1',
  deepseek: 'https://api.deepseek.com/v1',
  xai: 'https://api.x.ai/v1',
  qwen: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  mistral: 'https://api.mistral.ai/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  routerai: 'https://routerai.ru/api/v1',
};

var FD_GOOGLE_LIVE_URL = 'https://generativelanguage.googleapis.com';

var FD_DIALOG_MODELS = [
  { id: 'gpt-6-luna', provider: 'openai', inRate: 0.15, outRate: 0.6 },
  { id: 'gpt-6.1-terra', provider: 'openai', inRate: 0.6, outRate: 2.4 },
  { id: 'gpt-6.2-sol', provider: 'openai', inRate: 2.5, outRate: 12.0 },
  { id: 'gemini-4-hydrogen', provider: 'google', inRate: 0.5, outRate: 2.5 },
  { id: 'gemini-4-argon', provider: 'google', inRate: 0.8, outRate: 3.5 },
  { id: 'gemini-4-neon', provider: 'google', inRate: 2.0, outRate: 10.0 },
  { id: 'claude-haiku-5-5', provider: 'anthropic', inRate: 0.8, outRate: 4.0 },
  { id: 'claude-sonnet-5-5', provider: 'anthropic', inRate: 3.0, outRate: 15.0 },
  { id: 'deepseek-flash', provider: 'deepseek', inRate: 0.2, outRate: 0.8 },
  { id: 'deepseek-v4-pro', provider: 'deepseek', inRate: 0.55, outRate: 2.19 },
  { id: 'grok-4-3', provider: 'xai', inRate: 0.6, outRate: 2.4 },
  { id: 'grok-4-7', provider: 'xai', inRate: 3.0, outRate: 15.0 },
  { id: 'qwen4-35b-a3b', provider: 'qwen', inRate: 0.15, outRate: 0.6 },
  { id: 'qwen4-max', provider: 'qwen', inRate: 0.8, outRate: 3.2 },
  { id: 'mistral-5-nano', provider: 'mistral', inRate: 0.1, outRate: 0.4 },
  { id: 'mistral-5-flash', provider: 'mistral', inRate: 0.3, outRate: 1.2 },
  { id: 'mistral-small-4', provider: 'mistral', inRate: 0.15, outRate: 0.6 },
];

var FD_CALL_MODELS = ['gemini-4-live', 'gpt-live-1.1'];

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('FocusDesk — Personal AI Workspace')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ---------------------------------------------------------------------------
// Chunked Properties Storage Helpers
// ---------------------------------------------------------------------------

function fdProps_() {
  return PropertiesService.getUserProperties();
}

function fdDeleteChunked_(key) {
  var props = fdProps_();
  var countRaw = props.getProperty(key + '__n');
  if (countRaw) {
    var count = parseInt(countRaw, 10) || 0;
    for (var i = 0; i < count; i++) {
      props.deleteProperty(key + '__' + i);
    }
    props.deleteProperty(key + '__n');
  }
  props.deleteProperty(key);
}

function fdReadJson_(key, fallback) {
  var props = fdProps_();
  var countRaw = props.getProperty(key + '__n');
  var raw = '';
  if (countRaw) {
    var count = parseInt(countRaw, 10) || 0;
    for (var i = 0; i < count; i++) {
      raw += props.getProperty(key + '__' + i) || '';
    }
  } else {
    raw = props.getProperty(key) || '';
  }
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

function fdWriteJson_(key, value) {
  var props = fdProps_();
  var serialized = JSON.stringify(value);
  fdDeleteChunked_(key);
  if (serialized.length <= FD_CHUNK_SIZE) {
    props.setProperty(key, serialized);
    return;
  }
  var count = Math.ceil(serialized.length / FD_CHUNK_SIZE);
  var batch = {};
  for (var i = 0; i < count; i++) {
    batch[key + '__' + i] = serialized.slice(i * FD_CHUNK_SIZE, (i + 1) * FD_CHUNK_SIZE);
  }
  batch[key + '__n'] = String(count);
  props.setProperties(batch, false);
}

function fdGetSecret_(key) {
  return (fdProps_().getProperty('fd_sec_' + key) || '').trim();
}

function fdSetSecret_(key, val) {
  var props = fdProps_();
  var clean = typeof val === 'string' ? val.trim() : '';
  if (clean) {
    props.setProperty('fd_sec_' + key, clean);
  } else {
    props.deleteProperty('fd_sec_' + key);
  }
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function fdNowIso_() {
  return new Date().toISOString();
}

function fdId_(prefix) {
  return prefix + '-' + new Date().getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

function fdRoundSec_(ms) {
  return Math.round((ms / 1000) * 10) / 10;
}

function fdNormalizeBaseUrl_(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function fdValidateBaseUrl_(raw) {
  var clean = fdNormalizeBaseUrl_(raw);
  if (!clean) return '';
  if (!/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(clean)) {
    throw new Error('Base URL должен начинаться с https://');
  }
  return clean;
}

function fdDetectProvider_(baseUrl) {
  var clean = fdNormalizeBaseUrl_(baseUrl).toLowerCase();
  if (!clean) return 'openai';
  var keys = Object.keys(FD_PROVIDER_URLS);
  for (var i = 0; i < keys.length; i++) {
    if (FD_PROVIDER_URLS[keys[i]].toLowerCase() === clean) return keys[i];
  }
  return 'custom';
}

function fdDetectModelProvider_(modelId, baseUrl) {
  var raw = String(modelId || '').trim().toLowerCase();
  if (raw.indexOf('/') >= 0) {
    var prefix = raw.split('/')[0];
    if (prefix === 'openai') return 'openai';
    if (prefix === 'google' || prefix === 'models') return 'google';
    if (prefix === 'anthropic') return 'anthropic';
    if (prefix === 'deepseek') return 'deepseek';
    if (prefix === 'x-ai' || prefix === 'xai') return 'xai';
    if (prefix === 'qwen') return 'qwen';
    if (prefix === 'mistralai' || prefix === 'mistral') return 'mistral';
    return 'other';
  }
  if (/^(gpt-|chatgpt|o1\b|o1-|o3\b|o3-|o4\b|o4-)/.test(raw)) return 'openai';
  if (/^(gemini|gemma)/.test(raw)) return 'google';
  if (/^claude/.test(raw)) return 'anthropic';
  if (/^deepseek/.test(raw)) return 'deepseek';
  if (/^grok/.test(raw)) return 'xai';
  if (/^(qwen|qwq)/.test(raw)) return 'qwen';
  if (/^(mistral|ministral|mixtral|magistral|codestral|pixtral|devstral)/.test(raw)) return 'mistral';
  var p = fdDetectProvider_(baseUrl);
  if (p !== 'openrouter' && p !== 'routerai' && p !== 'custom') return p;
  return 'other';
}

function fdIsChatModel_(id) {
  var clean = String(id || '').trim();
  if (!clean) return false;
  if (/(embedding|embed-|rerank|whisper|transcribe|\btts\b|speech|dall-e|moderation|realtime|gpt-live|sora|audio|video|flux|veo-|lyria|chirp|nano-banana|nemotron|parakeet|-stt\b|-asr-)/i.test(clean)) {
    return false;
  }
  return true;
}

function fdCallModelOfficialUrl_(modelId) {
  return modelId === 'gemini-4-live' ? FD_GOOGLE_LIVE_URL : FD_PROVIDER_URLS.openai;
}

function fdIsEndpointMode_(m) {
  return m === 'default' || m === 'provider' || m === 'custom';
}

function fdCalcCostUsd_(model, promptTokens, completionTokens) {
  var lower = String(model || '').toLowerCase();
  var found = null;
  for (var i = 0; i < FD_DIALOG_MODELS.length; i++) {
    if (FD_DIALOG_MODELS[i].id === lower || lower.indexOf(FD_DIALOG_MODELS[i].id) >= 0) {
      found = FD_DIALOG_MODELS[i];
      break;
    }
  }
  var inRate = found ? found.inRate : 1.0;
  var outRate = found ? found.outRate : 4.0;
  var cost = (promptTokens / 1000000) * inRate + (completionTokens / 1000000) * outRate;
  return Math.round(cost * 1000000) / 1000000;
}

function fdGetUsdToRub_() {
  var saved = fdReadJson_('fd_settings', null);
  var raw = saved && typeof saved === 'object' ? Number(saved.usdToRubRate) : NaN;
  if (isFinite(raw) && raw > 0 && raw <= 100000) {
    return Math.round(raw * 100) / 100;
  }
  return FD_USD_TO_RUB;
}

function fdUsdToRub_(usd) {
  return Math.round(usd * fdGetUsdToRub_() * 100) / 100;
}

function fdParseQuery_(qs) {
  var out = {};
  if (!qs) return out;
  var clean = String(qs).replace(/^\?/, '');
  if (!clean) return out;
  var pairs = clean.split('&');
  for (var i = 0; i < pairs.length; i++) {
    var idx = pairs[i].indexOf('=');
    if (idx < 0) {
      out[decodeURIComponent(pairs[i])] = '';
    } else {
      var k = decodeURIComponent(pairs[i].slice(0, idx).replace(/\+/g, ' '));
      var v = decodeURIComponent(pairs[i].slice(idx + 1).replace(/\+/g, ' '));
      out[k] = v;
    }
  }
  return out;
}

function fdParseUrl_(rawUrl) {
  var s = String(rawUrl || '');
  var hashIdx = s.indexOf('#');
  if (hashIdx >= 0) s = s.slice(0, hashIdx);
  var qIdx = s.indexOf('?');
  var path = qIdx >= 0 ? s.slice(0, qIdx) : s;
  var query = qIdx >= 0 ? fdParseQuery_(s.slice(qIdx + 1)) : {};
  path = path.replace(/^https?:\/\/[^/]+/i, '');
  if (!path.startsWith('/')) path = '/' + path;
  return { path: path, query: query };
}

function fdOk_(body) {
  return { status: 200, body: body };
}

function fdErr_(status, message, extra) {
  var payload = Object.assign({ error: String(message || 'Ошибка') }, extra || {});
  return { status: status || 400, body: payload };
}

function fdNemotronStatus_(errorMsg) {
  return {
    installed: false,
    downloading: false,
    progressPercent: 0,
    downloadedBytes: 0,
    totalBytes: 682000000,
    currentFile: '',
    error: errorMsg || '',
    modelLabel: 'NVIDIA Nemotron 3.5 ASR (0.6B INT8)',
  };
}

function fdChunkCount_() {
  var docs = fdReadJson_('fd_docs', []);
  var meetings = fdReadJson_('fd_meetings', []);
  var tgMsgs = fdReadJson_('fd_tg_msgs', {});
  var total = 0;
  for (var i = 0; i < docs.length; i++) {
    total += Number(docs[i].chunkCount || 1);
  }
  for (var j = 0; j < meetings.length; j++) {
    total += Number(meetings[j].chunkCount || 1);
  }
  var tgKeys = Object.keys(tgMsgs);
  for (var k = 0; k < tgKeys.length; k++) {
    var arr = tgMsgs[tgKeys[k]];
    if (Array.isArray(arr) && arr.length > 0) {
      total += Math.ceil(arr.length / 5);
    }
  }
  return total;
}

function fdEstimateChunks_(text) {
  var len = String(text || '').trim().length;
  if (!len) return 0;
  return Math.max(1, Math.ceil(len / 700));
}

function fdSplitIntoDeltas_(text, chunkSize) {
  var str = String(text || '');
  var size = chunkSize || 28;
  var out = [];
  for (var i = 0; i < str.length; i += size) {
    out.push(str.slice(i, i + size));
  }
  if (out.length === 0) out.push('');
  return out;
}

// ---------------------------------------------------------------------------
// Settings & Seed Data
// ---------------------------------------------------------------------------

function fdDefaultSettings_() {
  var callbackUrl = '';
  try {
    callbackUrl = ScriptApp.getService().getUrl() || '';
  } catch (e) {
    callbackUrl = '';
  }
  return {
    openaiBaseUrl: FD_PROVIDER_URLS.openai,
    openaiModel: 'gpt-6-luna',
    openaiCheckModel: 'gpt-6-luna',
    reasoningEffort: 'medium',
    reasoningByModel: {},
    availableModels: [],
    openaiVerified: false,
    openaiVerifyMessage: '',
    openaiMcpServerUrl: '',
    sttProvider: 'nemotron',
    sttEndpointMode: 'default',
    sttBaseUrl: '',
    sttOpenaiVerified: false,
    sttOpenaiVerifyMessage: '',
    callModel: 'gemini-4-live',
    callConfigs: {
      'gemini-4-live': { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' },
      'gpt-live-1.1': { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' },
    },
    todoistVerified: false,
    todoistVerifyMessage: '',
    telegramBotName: '',
    telegramBotUsername: '',
    telegramVerified: false,
    telegramVerifyMessage: '',
    telegramUpdateOffset: 0,
    googleClientId: '',
    googleRedirectUri: callbackUrl,
    googleConnected: true,
    googleVerifyMessage: 'В Apps Script используется встроенный доступ к вашему Google Календарю.',
    usdToRubRate: FD_USD_TO_RUB,
  };
}

function fdGetSettingsRaw_() {
  var defaults = fdDefaultSettings_();
  var saved = fdReadJson_('fd_settings', null);
  if (!saved || typeof saved !== 'object') {
    fdWriteJson_('fd_settings', defaults);
    return defaults;
  }
  var merged = Object.assign({}, defaults, saved);
  merged.callConfigs = merged.callConfigs || {};
  for (var i = 0; i < FD_CALL_MODELS.length; i++) {
    var mid = FD_CALL_MODELS[i];
    if (!merged.callConfigs[mid]) {
      merged.callConfigs[mid] = { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' };
    }
  }
  if (FD_CALL_MODELS.indexOf(merged.callModel) < 0) {
    merged.callModel = 'gemini-4-live';
  }
  return merged;
}

function fdGetPublicSettings_() {
  var s = fdGetSettingsRaw_();
  var activeCall = s.callConfigs[s.callModel] || { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' };
  var callConfigs = {};
  for (var i = 0; i < FD_CALL_MODELS.length; i++) {
    var mid = FD_CALL_MODELS[i];
    var cfg = s.callConfigs[mid] || { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' };
    callConfigs[mid] = {
      endpointMode: fdIsEndpointMode_(cfg.endpointMode) ? cfg.endpointMode : 'default',
      baseUrl: cfg.baseUrl || '',
      hasApiKey: Boolean(fdGetSecret_('call_' + mid)),
      verified: Boolean(cfg.verified),
      verifyMessage: cfg.verifyMessage || '',
    };
  }
  var callbackUrl = s.googleRedirectUri || '';
  try {
    var svcUrl = ScriptApp.getService().getUrl();
    if (svcUrl) callbackUrl = svcUrl;
  } catch (e) {}

  return {
    hasOpenaiKey: Boolean(fdGetSecret_('openai')),
    openaiBaseUrl: s.openaiBaseUrl || FD_PROVIDER_URLS.openai,
    openaiModel: s.openaiModel || 'gpt-6-luna',
    openaiCheckModel: s.openaiCheckModel || 'gpt-6-luna',
    reasoningEffort: s.reasoningEffort || 'medium',
    reasoningByModel: s.reasoningByModel || {},
    availableModels: Array.isArray(s.availableModels) ? s.availableModels : [],
    openaiMcpServerUrl: s.openaiMcpServerUrl || '',
    hasMcpAuthToken: Boolean(fdGetSecret_('mcp')),
    openaiVerified: Boolean(s.openaiVerified),
    openaiVerifyMessage: s.openaiVerifyMessage || '',
    sttProvider: s.sttProvider === 'openai_whisper' ? 'openai_whisper' : 'nemotron',
    sttEndpointMode: fdIsEndpointMode_(s.sttEndpointMode) ? s.sttEndpointMode : 'default',
    sttBaseUrl: s.sttBaseUrl || '',
    hasSttOpenaiKey: Boolean(fdGetSecret_('stt')),
    sttOpenaiVerified: Boolean(s.sttOpenaiVerified),
    sttOpenaiVerifyMessage: s.sttOpenaiVerifyMessage || '',
    nemotronStatus: fdNemotronStatus_(),
    callModel: s.callModel,
    callEndpointMode: callConfigs[s.callModel].endpointMode,
    callBaseUrl: activeCall.baseUrl || '',
    hasCallApiKey: callConfigs[s.callModel].hasApiKey,
    callVerified: callConfigs[s.callModel].verified,
    callVerifyMessage: callConfigs[s.callModel].verifyMessage,
    callConfigs: callConfigs,
    hasTodoistToken: Boolean(fdGetSecret_('todoist')),
    todoistVerified: Boolean(s.todoistVerified),
    todoistVerifyMessage: s.todoistVerifyMessage || '',
    telegramBotName: s.telegramBotName || '',
    telegramBotUsername: s.telegramBotUsername || '',
    hasTelegramToken: Boolean(fdGetSecret_('telegram')),
    telegramVerified: Boolean(s.telegramVerified),
    telegramVerifyMessage: s.telegramVerifyMessage || '',
    googleClientId: s.googleClientId || '',
    hasGoogleClientSecret: Boolean(fdGetSecret_('google_secret')),
    googleRedirectUri: s.googleRedirectUri || callbackUrl,
    googleConnected: true,
    googleVerifyMessage: s.googleVerifyMessage || 'В Apps Script используется встроенный доступ к Google Календарю.',
    effectiveCallbackUrl: callbackUrl,
    usdToRubRate: fdGetUsdToRub_(),
  };
}

function fdEnsureSeed_() {
  var chats = fdReadJson_('fd_chats', null);
  if (!Array.isArray(chats) || chats.length === 0) {
    var now = fdNowIso_();
    chats = [
      { id: 'chat-general-1', title: 'Новый чат', kind: 'general', autoTitled: false, createdAt: now, updatedAt: now },
      { id: 'tool-tasks', title: 'Задачи', kind: 'tool', toolId: 'tasks', autoTitled: true, createdAt: now, updatedAt: now },
      { id: 'tool-calendar', title: 'Календарь', kind: 'tool', toolId: 'calendar', autoTitled: true, createdAt: now, updatedAt: now },
      { id: 'tool-documents', title: 'Документы', kind: 'tool', toolId: 'documents', autoTitled: true, createdAt: now, updatedAt: now },
      { id: 'tool-meetings', title: 'Встречи', kind: 'tool', toolId: 'meetings', autoTitled: true, createdAt: now, updatedAt: now },
      { id: 'tool-telegram', title: 'Telegram', kind: 'tool', toolId: 'telegram', autoTitled: true, createdAt: now, updatedAt: now },
    ];
    fdWriteJson_('fd_chats', chats);
    fdWriteJson_('fd_msgs_chat-general-1', []);
    fdWriteJson_('fd_msgs_tool-tasks', [{
      id: 'msg-tool-tasks-1', chatId: 'tool-tasks', role: 'assistant', createdAt: now,
      content: 'Это раздел «Задачи». Подключите токен Todoist в Настройках для синхронизации проектов и задач.'
    }]);
    fdWriteJson_('fd_msgs_tool-calendar', [{
      id: 'msg-tool-cal-1', chatId: 'tool-calendar', role: 'assistant', createdAt: now,
      content: 'Это раздел «Календарь». В Apps Script он напрямую читает и создаёт события в вашем Google Календаре.'
    }]);
    fdWriteJson_('fd_msgs_tool-documents', [{
      id: 'msg-tool-docs-1', chatId: 'tool-documents', role: 'assistant', createdAt: now,
      content: 'Это раздел «Документы». Добавьте текст или ссылку на Google Docs / Sheets / Slides — документы участвуют в поиске по базе знаний.'
    }]);
    fdWriteJson_('fd_msgs_tool-meetings', [{
      id: 'msg-tool-mtg-1', chatId: 'tool-meetings', role: 'assistant', createdAt: now,
      content: 'Это раздел «Встречи». Загрузите текстовую расшифровку встречи (.txt / .md), чтобы сохранить конспект и извлечь задачи.'
    }]);
    fdWriteJson_('fd_msgs_tool-telegram', [{
      id: 'msg-tool-tg-1', chatId: 'tool-telegram', role: 'assistant', createdAt: now,
      content: 'Это раздел «Telegram». Подключите токен бота в Настройках, чтобы получать обновления групп, анализировать поручения и отправлять сообщения.'
    }]);
  }
  return chats;
}

function fdAddLog_(entry) {
  var logs = fdReadJson_('fd_logs', []);
  var costUsd = Number(entry.costUsd || 0);
  var full = {
    id: fdId_('log'),
    timestamp: fdNowIso_(),
    module: entry.module || 'system',
    actionType: entry.actionType || 'Действие',
    decisionSummary: entry.decisionSummary || '',
    reasoningSummary: entry.reasoningSummary || '',
    toolsCalledRu: entry.toolsCalledRu || [],
    status: entry.status || 'info',
    model: entry.model || '',
    promptTokens: Number(entry.promptTokens || 0),
    completionTokens: Number(entry.completionTokens || 0),
    totalTokens: Number(entry.totalTokens || 0),
    durationSec: Number(entry.durationSec || 0),
    costUsd: costUsd,
    costRub: fdUsdToRub_(costUsd),
    details: entry.details || '',
  };
  logs.unshift(full);
  if (logs.length > 80) logs = logs.slice(0, 80);
  fdWriteJson_('fd_logs', logs);
  return full;
}

// ---------------------------------------------------------------------------
// Unified HTTP-like API Router (called from index.html fetch shim)
// ---------------------------------------------------------------------------

function fdApiDispatch(method, rawUrl, bodyJson) {
  var m = String(method || 'GET').toUpperCase();
  var parsed = fdParseUrl_(rawUrl);
  var p = parsed.path;
  var q = parsed.query;
  var body = {};
  if (bodyJson && typeof bodyJson === 'string') {
    try {
      body = JSON.parse(bodyJson);
    } catch (e) {
      body = {};
    }
  } else if (bodyJson && typeof bodyJson === 'object') {
    body = bodyJson;
  }

  try {
    // Bootstrap & Logs
    if (m === 'GET' && p === '/api/bootstrap') {
      return fdOk_(fdBootstrap());
    }
    if (m === 'GET' && p === '/api/logs') {
      return fdOk_({ logs: fdReadJson_('fd_logs', []) });
    }
    if (m === 'DELETE' && p === '/api/logs') {
      return fdOk_(fdClearLogs());
    }

    // Chats
    if (m === 'POST' && p === '/api/chats') {
      return fdOk_(fdCreateChat());
    }
    var chatMatch = p.match(/^\/api\/chats\/([^/]+)$/);
    if (chatMatch) {
      var chatId = decodeURIComponent(chatMatch[1]);
      if (m === 'PATCH') return fdOk_(fdRenameChat(chatId, body.title));
      if (m === 'DELETE') return fdOk_(fdDeleteChat(chatId));
    }
    var streamMatch = p.match(/^\/api\/chats\/([^/]+)\/messages\/stream$/);
    if (m === 'POST' && streamMatch) {
      return fdHandleChatStream_(decodeURIComponent(streamMatch[1]), body);
    }
    var formMatch = p.match(/^\/api\/chats\/([^/]+)\/forms\/([^/]+)$/);
    if (m === 'POST' && formMatch) {
      return fdHandleFormAction_(decodeURIComponent(formMatch[1]), decodeURIComponent(formMatch[2]), body);
    }

    // Settings
    if (m === 'POST' && p === '/api/settings/model-preferences') {
      return fdOk_(fdSaveModelPreferences(body));
    }
    if (m === 'POST' && p === '/api/settings/currency-rate') {
      return fdOk_(fdSaveCurrencyRate_(body));
    }
    if (m === 'POST' && p === '/api/settings/openai') {
      return fdOk_(fdSaveOpenAi(body));
    }
    if (m === 'POST' && p === '/api/settings/openai/verify') {
      return fdOk_(fdVerifyOpenAi(body));
    }
    if (m === 'POST' && p === '/api/settings/stt') {
      return fdOk_(fdSaveStt(body));
    }
    if (m === 'POST' && p === '/api/settings/stt/verify') {
      return fdOk_(fdVerifyStt(body));
    }
    if (m === 'GET' && p === '/api/settings/stt/nemotron/status') {
      return fdOk_({ nemotronStatus: fdNemotronStatus_(), settings: fdGetPublicSettings_() });
    }
    if (m === 'POST' && p === '/api/settings/stt/nemotron/download') {
      return fdOk_({
        nemotronStatus: fdNemotronStatus_('Локальные веса Nemotron ONNX поддерживаются только в Node.js-версии сервера. В Apps Script выберите OpenAI Whisper API.'),
        settings: fdGetPublicSettings_(),
      });
    }
    if (m === 'POST' && p === '/api/settings/call') {
      return fdOk_(fdSaveCall(body));
    }
    if (m === 'POST' && p === '/api/settings/call/verify') {
      return fdOk_(fdVerifyCall(body));
    }
    if (m === 'POST' && p === '/api/settings/todoist') {
      return fdOk_(fdSaveTodoist(body));
    }
    if (m === 'POST' && p === '/api/settings/todoist/verify') {
      return fdOk_(fdVerifyTodoist(body));
    }
    if (m === 'POST' && p === '/api/settings/telegram') {
      return fdOk_(fdSaveTelegram(body));
    }
    if (m === 'POST' && p === '/api/settings/telegram/verify') {
      return fdOk_(fdVerifyTelegram(body));
    }
    if (m === 'POST' && p === '/api/settings/google') {
      return fdOk_(fdSaveGoogle_(body));
    }
    if (m === 'POST' && p === '/api/settings/google/verify') {
      return fdOk_(fdVerifyGoogle_());
    }
    if (m === 'GET' && p === '/api/settings/google/auth-url') {
      return fdOk_({ url: '', error: 'В Apps Script используется встроенный доступ к Google Календарю (отдельный OAuth не требуется).' });
    }

    // Todoist & Suggested Tasks
    if (m === 'GET' && p === '/api/todoist/data') {
      return fdOk_(fdGetTodoistData_());
    }
    if (m === 'POST' && p === '/api/todoist/tasks') {
      return fdOk_(fdCreateTodoistTask_(body));
    }
    var todoistToggle = p.match(/^\/api\/todoist\/tasks\/([^/]+)\/toggle$/);
    if (m === 'POST' && todoistToggle) {
      return fdOk_(fdToggleTodoistTask_(decodeURIComponent(todoistToggle[1]), Boolean(body.complete)));
    }
    var todoistDel = p.match(/^\/api\/todoist\/tasks\/([^/]+)$/);
    if (m === 'DELETE' && todoistDel) {
      return fdOk_(fdDeleteTodoistTask_(decodeURIComponent(todoistDel[1])));
    }
    var sugCreate = p.match(/^\/api\/suggested-tasks\/([^/]+)\/create$/);
    if (m === 'POST' && sugCreate) {
      return fdOk_(fdCreateFromSuggested_(decodeURIComponent(sugCreate[1]), body));
    }
    var sugDismiss = p.match(/^\/api\/suggested-tasks\/([^/]+)\/dismiss$/);
    if (m === 'POST' && sugDismiss) {
      return fdOk_(fdDismissSuggested_(decodeURIComponent(sugDismiss[1])));
    }

    // Calendar (Native CalendarApp)
    if (m === 'GET' && p === '/api/calendar/events') {
      return fdOk_(fdGetCalendarEventsRange_(q.timeMin, q.timeMax));
    }
    if (m === 'POST' && p === '/api/calendar/events') {
      return fdOk_(fdCreateCalendarEventApi_(body));
    }
    var calDel = p.match(/^\/api\/calendar\/events\/([^/]+)$/);
    if (m === 'DELETE' && calDel) {
      return fdOk_(fdDeleteCalendarEvent_(decodeURIComponent(calDel[1])));
    }

    // Test Samples
    if (m === 'GET' && p === '/api/test-samples') {
      return fdOk_({ documents: [], meetings: [] });
    }
    if (m === 'POST' && p === '/api/test-samples/documents/import') {
      return fdErr_(400, 'Встроенные тестовые файлы доступны только в Node.js-версии. Загрузите свой файл или ссылку на Google Docs.');
    }
    if (m === 'POST' && p === '/api/test-samples/meetings/import') {
      return fdErr_(400, 'Встроенные тестовые аудиофайлы доступны только в Node.js-версии. Загрузите текстовую расшифровку (.txt / .md).');
    }

    // Documents & RAG
    if (m === 'POST' && p === '/api/documents') {
      return fdOk_(fdCreateDocumentApi_(body));
    }
    if (m === 'POST' && p === '/api/documents/upload') {
      return fdUploadDocumentsApi_(body);
    }
    if (m === 'POST' && p === '/api/documents/google-link') {
      return fdOk_(fdImportGoogleLinkApi_(body));
    }
    var docSync = p.match(/^\/api\/documents\/([^/]+)\/sync$/);
    if (m === 'POST' && docSync) {
      return fdOk_(fdSyncDocumentApi_(decodeURIComponent(docSync[1])));
    }
    var docMatch = p.match(/^\/api\/documents\/([^/]+)$/);
    if (docMatch) {
      var docId = decodeURIComponent(docMatch[1]);
      if (m === 'PUT') return fdOk_(fdUpdateDocumentApi_(docId, body));
      if (m === 'DELETE') return fdOk_(fdDeleteDocumentApi_(docId));
    }
    if (m === 'POST' && p === '/api/rag/search') {
      return fdOk_({ hits: fdSearchRag_(body.query || '', Number(body.topK || 8)), usedOpenAi: false });
    }

    // Meetings
    if (m === 'POST' && p === '/api/meetings/upload') {
      return fdUploadMeetingsApi_(body);
    }
    var mtgDel = p.match(/^\/api\/meetings\/([^/]+)$/);
    if (m === 'DELETE' && mtgDel) {
      return fdOk_(fdDeleteMeetingApi_(decodeURIComponent(mtgDel[1])));
    }

    // Telegram
    if (m === 'GET' && p === '/api/telegram/state') {
      return fdOk_(fdGetTelegramState_(q.chatId));
    }
    if (m === 'POST' && p === '/api/telegram/sync') {
      return fdOk_(fdSyncTelegramApi_(body));
    }
    var tgAnalyze = p.match(/^\/api\/telegram\/groups\/([^/]+)\/analyze$/);
    if (m === 'POST' && tgAnalyze) {
      return fdOk_(fdAnalyzeTelegramGroup_(decodeURIComponent(tgAnalyze[1])));
    }
    var tgSend = p.match(/^\/api\/telegram\/groups\/([^/]+)\/send$/);
    if (m === 'POST' && tgSend) {
      return fdOk_(fdSendTelegramGroup_(decodeURIComponent(tgSend[1]), body));
    }

    // Voice Transcribe
    if (m === 'POST' && p === '/api/voice/transcribe') {
      return fdErr_(400, 'Потоковая расшифровка аудиофайлов с микрофона выполняется на Node.js-сервере. В Apps Script доступен текстовый ввод.');
    }

    return fdErr_(404, 'Неизвестный маршрут API: ' + m + ' ' + p);
  } catch (err) {
    return fdErr_(400, err && err.message ? err.message : String(err));
  }
}

// ---------------------------------------------------------------------------
// Bootstrap & Chats
// ---------------------------------------------------------------------------

function fdBootstrap() {
  var chats = fdEnsureSeed_();
  var messages = {};
  for (var i = 0; i < chats.length; i++) {
    messages[chats[i].id] = fdReadJson_('fd_msgs_' + chats[i].id, []);
  }
  return {
    settings: fdGetPublicSettings_(),
    chats: chats,
    messages: messages,
    suggestedTasks: fdReadJson_('fd_suggested', []),
    documents: fdReadJson_('fd_docs', []),
    meetings: fdReadJson_('fd_meetings', []),
    logs: fdReadJson_('fd_logs', []),
    ragChunkCount: fdChunkCount_(),
  };
}

function fdCreateChat() {
  var chats = fdEnsureSeed_();
  var now = fdNowIso_();
  var chat = {
    id: fdId_('chat'),
    title: 'Новый чат',
    kind: 'general',
    autoTitled: false,
    createdAt: now,
    updatedAt: now,
  };
  chats.unshift(chat);
  fdWriteJson_('fd_chats', chats);
  fdWriteJson_('fd_msgs_' + chat.id, []);
  return { chat: chat };
}

function fdRenameChat(chatId, title) {
  var clean = String(title || '').trim();
  if (!clean) throw new Error('Название чата не может быть пустым');
  var chats = fdEnsureSeed_();
  for (var i = 0; i < chats.length; i++) {
    if (chats[i].id === chatId) {
      chats[i].title = clean.slice(0, 120);
      chats[i].autoTitled = true;
      chats[i].updatedAt = fdNowIso_();
      fdWriteJson_('fd_chats', chats);
      return { chat: chats[i] };
    }
  }
  throw new Error('Чат не найден');
}

function fdDeleteChat(chatId) {
  var chats = fdEnsureSeed_();
  var next = chats.filter(function (c) { return c.kind === 'tool' || c.id !== chatId; });
  fdWriteJson_('fd_chats', next);
  fdDeleteChunked_('fd_msgs_' + chatId);
  return { ok: true };
}

function fdClearLogs() {
  fdWriteJson_('fd_logs', []);
  return { logs: [] };
}

// ---------------------------------------------------------------------------
// Settings Handlers
// ---------------------------------------------------------------------------

function fdSaveModelPreferences(payload) {
  var s = fdGetSettingsRaw_();
  if (payload && typeof payload.openaiModel === 'string' && payload.openaiModel.trim()) {
    s.openaiModel = payload.openaiModel.trim();
  }
  if (payload && payload.reasoningByModel && typeof payload.reasoningByModel === 'object') {
    s.reasoningByModel = Object.assign({}, s.reasoningByModel || {}, payload.reasoningByModel);
  }
  if (payload && typeof payload.reasoningEffort === 'string') {
    s.reasoningEffort = payload.reasoningEffort;
    s.reasoningByModel = s.reasoningByModel || {};
    if (s.openaiModel) {
      s.reasoningByModel[s.openaiModel] = payload.reasoningEffort;
    }
  }
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdSaveCurrencyRate_(payload) {
  var raw = payload ? payload.usdToRubRate : NaN;
  var rate = typeof raw === 'number' ? raw : Number(raw);
  if (!isFinite(rate) || rate <= 0 || rate > 100000) {
    throw new Error('Укажите корректный курс USD → RUB (от 0.01 до 100000)');
  }
  var normalized = Math.round(rate * 100) / 100;
  var s = fdGetSettingsRaw_();
  s.usdToRubRate = normalized;
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdSaveOpenAi(payload) {
  var s = fdGetSettingsRaw_();
  if (typeof payload.openaiBaseUrl === 'string' && payload.openaiBaseUrl.trim()) {
    var nextBase = fdValidateBaseUrl_(payload.openaiBaseUrl);
    if (nextBase !== s.openaiBaseUrl) {
      s.availableModels = [];
      s.openaiVerified = false;
    }
    s.openaiBaseUrl = nextBase;
  }
  if (typeof payload.openaiCheckModel === 'string' && payload.openaiCheckModel.trim()) {
    s.openaiCheckModel = payload.openaiCheckModel.trim();
  }
  if (typeof payload.openaiModel === 'string' && payload.openaiModel.trim()) {
    s.openaiModel = payload.openaiModel.trim();
  }
  if (typeof payload.mcpServerUrl === 'string') {
    s.openaiMcpServerUrl = payload.mcpServerUrl.trim();
  }
  if (payload.clearApiKey) {
    fdSetSecret_('openai', '');
    s.openaiVerified = false;
    s.openaiVerifyMessage = 'API-токен удалён';
  } else if (typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
    fdSetSecret_('openai', payload.apiKey.trim());
    s.openaiVerified = false;
    s.openaiVerifyMessage = 'Токен сохранён, ожидает проверки';
  }
  if (typeof payload.mcpAuthToken === 'string' && payload.mcpAuthToken.trim()) {
    fdSetSecret_('mcp', payload.mcpAuthToken.trim());
  }
  fdWriteJson_('fd_settings', s);
  fdAddLog_({
    module: 'settings',
    actionType: 'Сохранение API настроек',
    decisionSummary: 'Обновлены параметры LLM (' + s.openaiBaseUrl + ')',
    status: 'info',
  });
  return { settings: fdGetPublicSettings_() };
}

function fdVerifyOpenAi(payload) {
  var started = new Date().getTime();
  var s = fdGetSettingsRaw_();
  var baseUrl = s.openaiBaseUrl || FD_PROVIDER_URLS.openai;
  if (payload && typeof payload.openaiBaseUrl === 'string' && payload.openaiBaseUrl.trim()) {
    baseUrl = fdValidateBaseUrl_(payload.openaiBaseUrl);
    if (baseUrl !== s.openaiBaseUrl) {
      s.availableModels = [];
    }
    s.openaiBaseUrl = baseUrl;
  }
  if (payload && typeof payload.mcpServerUrl === 'string') {
    s.openaiMcpServerUrl = payload.mcpServerUrl.trim();
  }
  if (payload && typeof payload.mcpAuthToken === 'string' && payload.mcpAuthToken.trim()) {
    fdSetSecret_('mcp', payload.mcpAuthToken.trim());
  }
  var apiKey = (payload && typeof payload.apiKey === 'string' && payload.apiKey.trim())
    ? payload.apiKey.trim()
    : fdGetSecret_('openai');
  if (payload && typeof payload.apiKey === 'string' && payload.apiKey.trim()) {
    fdSetSecret_('openai', apiKey);
  }
  var checkModel = (payload && typeof payload.checkModel === 'string' && payload.checkModel.trim())
    ? payload.checkModel.trim()
    : (s.openaiCheckModel || 'gpt-6-luna');
  s.openaiCheckModel = checkModel;

  if (!apiKey) {
    s.openaiVerified = false;
    s.openaiVerifyMessage = 'Укажите API-токен перед проверкой';
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.openaiVerifyMessage, settings: fdGetPublicSettings_() };
  }

  try {
    var modelsResp = UrlFetchApp.fetch(baseUrl + '/models', {
      method: 'get',
      headers: { Authorization: 'Bearer ' + apiKey },
      muteHttpExceptions: true,
    });
    var code = modelsResp.getResponseCode();
    var text = modelsResp.getContentText();
    if (code >= 200 && code < 300) {
      var parsed = {};
      try { parsed = JSON.parse(text); } catch (e) {}
      var list = Array.isArray(parsed.data) ? parsed.data : [];
      var ids = [];
      for (var i = 0; i < list.length; i++) {
        var mid = list[i] && (list[i].id || list[i].name);
        if (mid && fdIsChatModel_(mid)) {
          ids.push(String(mid).replace(/^models\//, ''));
        }
      }
      if (ids.length > 0) {
        s.availableModels = ids.slice(0, 120);
      }
      s.openaiVerified = true;
      s.openaiVerifyMessage = 'Подключение подтверждено (' + (ids.length || 'OK') + ' моделей доступно)';
      fdWriteJson_('fd_settings', s);
      fdAddLog_({
        module: 'settings',
        actionType: 'Проверка API-токена',
        decisionSummary: s.openaiVerifyMessage + ' · ' + baseUrl,
        status: 'success',
        model: checkModel,
        durationSec: fdRoundSec_(new Date().getTime() - started),
      });
      return { ok: true, message: s.openaiVerifyMessage, settings: fdGetPublicSettings_() };
    }
    var errMsg = 'Ошибка ' + code + ': ' + text.slice(0, 220);
    s.openaiVerified = false;
    s.openaiVerifyMessage = errMsg;
    fdWriteJson_('fd_settings', s);
    fdAddLog_({
      module: 'settings',
      actionType: 'Проверка API-токена',
      decisionSummary: errMsg,
      status: 'error',
      model: checkModel,
      durationSec: fdRoundSec_(new Date().getTime() - started),
    });
    return { ok: false, message: errMsg, settings: fdGetPublicSettings_() };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
    s.openaiVerified = false;
    s.openaiVerifyMessage = msg;
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: msg, settings: fdGetPublicSettings_() };
  }
}

function fdSaveStt(payload) {
  var s = fdGetSettingsRaw_();
  if (payload.sttProvider === 'openai_whisper' || payload.sttProvider === 'nemotron') {
    s.sttProvider = payload.sttProvider;
  }
  if (fdIsEndpointMode_(payload.sttEndpointMode)) {
    s.sttEndpointMode = payload.sttEndpointMode;
    s.sttOpenaiVerified = false;
  }
  if (typeof payload.sttBaseUrl === 'string') {
    s.sttBaseUrl = payload.sttBaseUrl.trim() ? fdValidateBaseUrl_(payload.sttBaseUrl) : '';
    s.sttOpenaiVerified = false;
  }
  if (payload.clearSttApiKey) {
    fdSetSecret_('stt', '');
    s.sttOpenaiVerified = false;
    s.sttOpenaiVerifyMessage = 'Отдельный токен удалён';
  } else if (typeof payload.sttApiKey === 'string' && payload.sttApiKey.trim()) {
    fdSetSecret_('stt', payload.sttApiKey.trim());
    s.sttOpenaiVerified = false;
    s.sttOpenaiVerifyMessage = 'Токен сохранён, ожидает проверки';
  }
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdVerifyStt(payload) {
  var s = fdGetSettingsRaw_();
  if (payload.sttProvider === 'openai_whisper' || payload.sttProvider === 'nemotron') {
    s.sttProvider = payload.sttProvider;
  }
  if (fdIsEndpointMode_(payload.sttEndpointMode)) s.sttEndpointMode = payload.sttEndpointMode;
  if (typeof payload.sttBaseUrl === 'string') {
    s.sttBaseUrl = payload.sttBaseUrl.trim() ? fdValidateBaseUrl_(payload.sttBaseUrl) : '';
  }
  if (typeof payload.sttApiKey === 'string' && payload.sttApiKey.trim()) {
    fdSetSecret_('stt', payload.sttApiKey.trim());
  }
  var mode = fdIsEndpointMode_(s.sttEndpointMode) ? s.sttEndpointMode : 'default';
  var baseUrl = mode === 'default'
    ? (s.openaiBaseUrl || FD_PROVIDER_URLS.openai)
    : mode === 'provider'
      ? FD_PROVIDER_URLS.openai
      : s.sttBaseUrl;
  var key = mode === 'default' ? fdGetSecret_('openai') : fdGetSecret_('stt');

  if (mode === 'custom' && !baseUrl) {
    s.sttOpenaiVerified = false;
    s.sttOpenaiVerifyMessage = 'Укажите кастомный Base URL для STT';
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.sttOpenaiVerifyMessage, settings: fdGetPublicSettings_() };
  }
  if (!key) {
    s.sttOpenaiVerified = false;
    s.sttOpenaiVerifyMessage = mode === 'default'
      ? 'Задайте общий API-токен в блоке «Доступы»'
      : 'Укажите отдельный токен для STT (общий токен в этом режиме не используется)';
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.sttOpenaiVerifyMessage, settings: fdGetPublicSettings_() };
  }
  try {
    var resp = UrlFetchApp.fetch(baseUrl + '/models', {
      method: 'get',
      headers: { Authorization: 'Bearer ' + key },
      muteHttpExceptions: true,
    });
    var ok = resp.getResponseCode() >= 200 && resp.getResponseCode() < 300;
    s.sttOpenaiVerified = ok;
    s.sttOpenaiVerifyMessage = ok
      ? 'Подключение STT подтверждено (' + baseUrl + ')'
      : 'Ошибка ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 180);
    fdWriteJson_('fd_settings', s);
    return { ok: ok, message: s.sttOpenaiVerifyMessage, settings: fdGetPublicSettings_() };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
    s.sttOpenaiVerified = false;
    s.sttOpenaiVerifyMessage = msg;
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: msg, settings: fdGetPublicSettings_() };
  }
}

function fdSaveCall(payload) {
  var s = fdGetSettingsRaw_();
  var targetModel = s.callModel || 'gemini-4-live';
  if (payload.callModel !== undefined) {
    if (FD_CALL_MODELS.indexOf(payload.callModel) < 0) {
      throw new Error('Неподдерживаемая модель звонка');
    }
    targetModel = payload.callModel;
    s.callModel = targetModel;
  }
  var cfg = s.callConfigs[targetModel] || { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' };
  if (fdIsEndpointMode_(payload.callEndpointMode)) {
    cfg.endpointMode = payload.callEndpointMode;
    cfg.verified = false;
  }
  if (typeof payload.callBaseUrl === 'string') {
    cfg.baseUrl = payload.callBaseUrl.trim() ? fdValidateBaseUrl_(payload.callBaseUrl) : '';
    cfg.verified = false;
  }
  if (payload.clearCallApiKey) {
    fdSetSecret_('call_' + targetModel, '');
    cfg.verified = false;
    cfg.verifyMessage = 'Отдельный токен удалён';
  } else if (typeof payload.callApiKey === 'string' && payload.callApiKey.trim()) {
    fdSetSecret_('call_' + targetModel, payload.callApiKey.trim());
    cfg.verified = false;
    cfg.verifyMessage = 'Токен сохранён, ожидает проверки';
  }
  s.callConfigs[targetModel] = cfg;
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdVerifyCall(payload) {
  var s = fdGetSettingsRaw_();
  var targetModel = (payload.callModel && FD_CALL_MODELS.indexOf(payload.callModel) >= 0)
    ? payload.callModel
    : s.callModel;
  s.callModel = targetModel;
  var cfg = s.callConfigs[targetModel] || { endpointMode: 'default', baseUrl: '', verified: false, verifyMessage: '' };
  if (fdIsEndpointMode_(payload.callEndpointMode)) cfg.endpointMode = payload.callEndpointMode;
  if (typeof payload.callBaseUrl === 'string') {
    cfg.baseUrl = payload.callBaseUrl.trim() ? fdValidateBaseUrl_(payload.callBaseUrl) : '';
  }
  if (typeof payload.callApiKey === 'string' && payload.callApiKey.trim()) {
    fdSetSecret_('call_' + targetModel, payload.callApiKey.trim());
  }
  var mode = fdIsEndpointMode_(cfg.endpointMode) ? cfg.endpointMode : 'default';
  var baseUrl = mode === 'default'
    ? (s.openaiBaseUrl || FD_PROVIDER_URLS.openai)
    : mode === 'provider'
      ? fdCallModelOfficialUrl_(targetModel)
      : cfg.baseUrl;
  var key = mode === 'default' ? fdGetSecret_('openai') : fdGetSecret_('call_' + targetModel);

  if (mode === 'custom' && !baseUrl) {
    cfg.verified = false;
    cfg.verifyMessage = 'Укажите кастомный Base URL для модели звонка';
    s.callConfigs[targetModel] = cfg;
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: cfg.verifyMessage, settings: fdGetPublicSettings_() };
  }
  if (!key) {
    cfg.verified = false;
    cfg.verifyMessage = mode === 'default'
      ? 'Задайте общий API-токен в блоке «Доступы»'
      : 'Укажите отдельный токен для звонка (общий токен в этом режиме не используется)';
    s.callConfigs[targetModel] = cfg;
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: cfg.verifyMessage, settings: fdGetPublicSettings_() };
  }
  try {
    var checkUrl = (targetModel === 'gemini-4-live' && baseUrl.indexOf('generativelanguage.googleapis.com') >= 0 && baseUrl.indexOf('/openai') < 0)
      ? baseUrl + '/v1beta/models?key=' + encodeURIComponent(key)
      : baseUrl + '/models';
    var opts = { method: 'get', muteHttpExceptions: true };
    if (checkUrl.indexOf('?key=') < 0) {
      opts.headers = { Authorization: 'Bearer ' + key };
    }
    var resp = UrlFetchApp.fetch(checkUrl, opts);
    var ok = resp.getResponseCode() >= 200 && resp.getResponseCode() < 300;
    cfg.verified = ok;
    cfg.verifyMessage = ok
      ? 'Подключение ' + (targetModel === 'gpt-live-1.1' ? 'GPT Live 1.1' : 'Gemini 4 Live') + ' подтверждено'
      : 'Ошибка ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 180);
    s.callConfigs[targetModel] = cfg;
    fdWriteJson_('fd_settings', s);
    return { ok: ok, message: cfg.verifyMessage, settings: fdGetPublicSettings_() };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
    cfg.verified = false;
    cfg.verifyMessage = msg;
    s.callConfigs[targetModel] = cfg;
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: msg, settings: fdGetPublicSettings_() };
  }
}

function fdSaveGoogle_(payload) {
  var s = fdGetSettingsRaw_();
  if (typeof payload.clientId === 'string') s.googleClientId = payload.clientId.trim();
  if (typeof payload.redirectUri === 'string') s.googleRedirectUri = payload.redirectUri.trim();
  if (typeof payload.clientSecret === 'string' && payload.clientSecret.trim()) {
    fdSetSecret_('google_secret', payload.clientSecret.trim());
  }
  s.googleConnected = true;
  s.googleVerifyMessage = 'В Apps Script используется встроенный доступ к Google Календарю.';
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdVerifyGoogle_() {
  var s = fdGetSettingsRaw_();
  try {
    var cal = CalendarApp.getDefaultCalendar();
    var name = cal ? cal.getName() : 'Основной календарь';
    s.googleConnected = true;
    s.googleVerifyMessage = 'Подключён Google Календарь: ' + name;
    fdWriteJson_('fd_settings', s);
    return { ok: true, message: s.googleVerifyMessage, settings: fdGetPublicSettings_() };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
    return { ok: false, message: msg, settings: fdGetPublicSettings_() };
  }
}

// ---------------------------------------------------------------------------
// RAG Search
// ---------------------------------------------------------------------------

function fdSearchRag_(query, limit) {
  var qTerms = String(query || '').toLowerCase().split(/[\s,.;:!?()«»"']+/).filter(function (w) { return w.length > 2; });
  if (qTerms.length === 0) return [];
  var docs = fdReadJson_('fd_docs', []);
  var meetings = fdReadJson_('fd_meetings', []);
  var tgMsgs = fdReadJson_('fd_tg_msgs', {});
  var tgGroups = fdReadJson_('fd_tg_groups', []);
  var pool = [];
  docs.forEach(function (d) {
    pool.push({ id: 'rag-' + d.id + '-0', sourceType: 'document', sourceId: d.id, sourceTitle: d.title, chunkIndex: 0, text: d.content || '' });
  });
  meetings.forEach(function (m) {
    pool.push({ id: 'rag-' + m.id + '-0', sourceType: 'meeting', sourceId: m.id, sourceTitle: m.title, chunkIndex: 0, text: (m.summary || '') + '\n' + (m.transcript || '') });
  });
  Object.keys(tgMsgs).forEach(function (cid) {
    var grp = tgGroups.filter(function (g) { return String(g.chatId) === String(cid); })[0];
    var title = (grp && grp.title) || ('Telegram ' + cid);
    var arr = tgMsgs[cid] || [];
    if (arr.length > 0) {
      var joined = arr.slice(-20).map(function (m) { return (m.senderName || 'User') + ': ' + m.text; }).join('\n');
      pool.push({ id: 'rag-tg-' + cid + '-0', sourceType: 'telegram', sourceId: String(cid), sourceTitle: title, chunkIndex: 0, text: joined });
    }
  });
  var hits = [];
  pool.forEach(function (item) {
    var lower = (item.sourceTitle + '\n' + item.text).toLowerCase();
    var score = 0;
    qTerms.forEach(function (term) {
      if (lower.indexOf(term) >= 0) score += 1;
    });
    if (score > 0) {
      hits.push({
        id: item.id,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        sourceTitle: item.sourceTitle,
        chunkIndex: item.chunkIndex,
        text: item.text.slice(0, 600),
        score: Math.round((score / qTerms.length) * 100) / 100,
      });
    }
  });
  hits.sort(function (a, b) { return b.score - a.score; });
  return hits.slice(0, limit || 4);
}

// ---------------------------------------------------------------------------
// AI Chat Stream & Forms
// ---------------------------------------------------------------------------

function fdHandleChatStream_(chatId, payload) {
  var started = new Date().getTime();
  var text = String(payload.text || payload.content || '').trim();
  if (!chatId || !text) return fdErr_(400, 'Пустое сообщение');

  var s = fdGetSettingsRaw_();
  var model = String(payload.model || s.openaiModel || 'gpt-6-luna').trim();
  var effort = String(payload.reasoningEffort || s.reasoningEffort || 'medium');
  s.openaiModel = model;
  s.reasoningEffort = effort;
  s.reasoningByModel = s.reasoningByModel || {};
  s.reasoningByModel[model] = effort;
  fdWriteJson_('fd_settings', s);

  var chats = fdEnsureSeed_();
  var msgs = fdReadJson_('fd_msgs_' + chatId, []);
  var now = fdNowIso_();
  var userMsg = { id: fdId_('msg'), chatId: chatId, role: 'user', content: text, createdAt: now };
  msgs.push(userMsg);

  var chatObj = null;
  for (var i = 0; i < chats.length; i++) {
    if (chats[i].id === chatId) {
      chatObj = chats[i];
      if (chatObj.kind === 'general' && !chatObj.autoTitled) {
        chatObj.title = text.slice(0, 42) + (text.length > 42 ? '…' : '');
        chatObj.autoTitled = true;
      }
      chatObj.updatedAt = now;
      break;
    }
  }
  fdWriteJson_('fd_chats', chats);

  var streamMsgId = 'stream-' + fdId_('asst');
  var sseEvents = [
    { type: 'start', userMessage: userMsg, streamMessageId: streamMsgId },
    { type: 'status', text: 'Поиск по базе знаний и подготовка контекста…' },
  ];

  var apiKey = fdGetSecret_('openai');
  var baseUrl = s.openaiBaseUrl || FD_PROVIDER_URLS.openai;
  var ragHits = fdSearchRag_(text, 3);
  var reasoningSteps = [];
  if (ragHits.length > 0) {
    var ragStep = {
      id: fdId_('step'),
      stepTitle: 'Поиск по базе знаний',
      toolNameRu: 'База знаний (RAG)',
      thought: 'Найдено релевантных фрагментов: ' + ragHits.length,
      outcome: ragHits.map(function (h) { return h.sourceTitle; }).join(', '),
      durationMs: 42,
    };
    reasoningSteps.push(ragStep);
    sseEvents.push({ type: 'step', step: ragStep });
  }

  var replyText = '';
  var promptTokens = 0;
  var completionTokens = 0;
  var totalTokens = 0;
  var status = 'success';

  if (!apiKey) {
    status = 'info';
    replyText = 'API-токен не задан. Откройте «Настройки → Доступы → API / LLM», укажите провайдер и токен, затем повторите запрос.';
    if (ragHits.length > 0) {
      replyText += '\n\nНайденные фрагменты в базе знаний:\n- ' + ragHits.map(function (h) { return h.sourceTitle + ': ' + h.text.slice(0, 140) + '…'; }).join('\n- ');
    }
  } else {
    var systemPrompt = 'Ты — FocusDesk, личный AI-помощник. Отвечай чётко, кратко и по делу на языке пользователя.';
    if (chatObj && chatObj.toolId) {
      systemPrompt += '\nТекущий раздел: ' + chatObj.title + '.';
    }
    if (ragHits.length > 0) {
      systemPrompt += '\n\nКонтекст из базы знаний:\n' + ragHits.map(function (h) {
        return '[' + h.sourceTitle + ']\n' + h.text;
      }).join('\n---\n');
    }
    var history = msgs.slice(-12).map(function (m) {
      return { role: m.role, content: m.content };
    });
    var reqBody = {
      model: model,
      messages: [{ role: 'system', content: systemPrompt }].concat(history),
    };
    var modelProvider = fdDetectModelProvider_(model, baseUrl);
    if (modelProvider === 'openai' && effort !== 'off') {
      reqBody.reasoning_effort = effort;
    }

    try {
      var resp = UrlFetchApp.fetch(baseUrl + '/chat/completions', {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + apiKey },
        payload: JSON.stringify(reqBody),
        muteHttpExceptions: true,
      });
      var code = resp.getResponseCode();
      var rawText = resp.getContentText();
      if (code >= 200 && code < 300) {
        var json = JSON.parse(rawText);
        var choice = json.choices && json.choices[0];
        replyText = (choice && choice.message && choice.message.content) || '(пустой ответ)';
        var usage = json.usage || {};
        promptTokens = Number(usage.prompt_tokens || 0);
        completionTokens = Number(usage.completion_tokens || 0);
        totalTokens = Number(usage.total_tokens || (promptTokens + completionTokens));
        var llmStep = {
          id: fdId_('step'),
          stepTitle: 'Ответ модели',
          toolNameRu: model,
          thought: 'Запрос выполнен через ' + baseUrl,
          outcome: totalTokens + ' ток.',
          durationMs: new Date().getTime() - started,
        };
        reasoningSteps.push(llmStep);
        sseEvents.push({ type: 'step', step: llmStep });
      } else {
        status = 'error';
        replyText = 'Ошибка API (' + code + '): ' + rawText.slice(0, 320);
      }
    } catch (err) {
      status = 'error';
      replyText = 'Ошибка запроса: ' + (err && err.message ? err.message : String(err));
    }
  }

  var durationSec = fdRoundSec_(new Date().getTime() - started);
  var costUsd = fdCalcCostUsd_(model, promptTokens, completionTokens);
  var costRub = fdUsdToRub_(costUsd);

  var deltas = fdSplitIntoDeltas_(replyText, 28);
  for (var d = 0; d < deltas.length; d++) {
    sseEvents.push({ type: 'delta', delta: deltas[d] });
  }

  var assistantMsg = {
    id: fdId_('msg'),
    chatId: chatId,
    role: 'assistant',
    content: replyText,
    createdAt: fdNowIso_(),
    reasoningSteps: reasoningSteps,
    metrics: {
      promptTokens: promptTokens,
      completionTokens: completionTokens,
      totalTokens: totalTokens,
      durationSec: durationSec,
      costUsd: costUsd,
      costRub: costRub,
      model: model,
      reasoningEffort: effort,
    },
  };
  msgs.push(assistantMsg);
  fdWriteJson_('fd_msgs_' + chatId, msgs);

  fdAddLog_({
    module: chatObj && chatObj.toolId ? chatObj.toolId : 'chat',
    actionType: 'Ответ ассистента',
    decisionSummary: text.slice(0, 90),
    reasoningSummary: replyText.slice(0, 140),
    toolsCalledRu: ragHits.length ? ['База знаний (RAG)', model] : [model],
    status: status,
    model: model,
    promptTokens: promptTokens,
    completionTokens: completionTokens,
    totalTokens: totalTokens,
    durationSec: durationSec,
    costUsd: costUsd,
  });

  sseEvents.push({
    type: status === 'error' ? 'error' : 'done',
    userMessage: userMsg,
    assistantMessage: assistantMsg,
    chat: chatObj,
    mutatedState: false,
  });

  return { status: 200, isSse: true, sseEvents: sseEvents };
}

function fdHandleFormAction_(chatId, formId, body) {
  var action = body && body.action === 'cancel' ? 'cancel' : 'submit';
  var values = (body && body.values) || {};
  var msgs = fdReadJson_('fd_msgs_' + chatId, []);
  var updated = null;
  for (var i = 0; i < msgs.length; i++) {
    if (msgs[i].form && msgs[i].form.formId === formId) {
      msgs[i].form.submitted = action === 'submit';
      msgs[i].form.cancelled = action === 'cancel';
      msgs[i].form.submittedValues = values;
      updated = msgs[i];
      break;
    }
  }
  var reply = {
    id: fdId_('msg'),
    chatId: chatId,
    role: 'assistant',
    createdAt: fdNowIso_(),
    content: action === 'cancel' ? 'Действие отменено.' : 'Форма обработана.',
  };
  msgs.push(reply);
  fdWriteJson_('fd_msgs_' + chatId, msgs);
  return fdOk_({ updatedMessage: updated, replyMessage: reply, mutatedState: false });
}

// ---------------------------------------------------------------------------
// Google Calendar (Native CalendarApp)
// ---------------------------------------------------------------------------

function fdGetCalendarEventsRange_(timeMin, timeMax) {
  try {
    var cal = CalendarApp.getDefaultCalendar();
    var start = timeMin ? new Date(timeMin) : new Date();
    var end = timeMax ? new Date(timeMax) : new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
    if (isNaN(start.getTime())) start = new Date();
    if (isNaN(end.getTime())) end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
    var events = cal.getEvents(start, end).slice(0, 120).map(function (ev) {
      return {
        id: ev.getId(),
        summary: ev.getTitle() || '(без названия)',
        description: ev.getDescription() || '',
        location: ev.getLocation() || '',
        start: ev.getStartTime().toISOString(),
        end: ev.getEndTime().toISOString(),
        allDay: ev.isAllDayEvent(),
        colorId: ev.getColor() || '',
      };
    });
    return { configured: true, events: events };
  } catch (err) {
    return { configured: true, events: [], error: err && err.message ? err.message : String(err) };
  }
}

function fdCreateCalendarEventApi_(payload) {
  var title = String(payload.summary || '').trim();
  if (!title) throw new Error('Укажите название события');
  var start = new Date(payload.start);
  var end = new Date(payload.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new Error('Некорректные дата или время');
  }
  var cal = CalendarApp.getDefaultCalendar();
  var ev = cal.createEvent(title, start, end, {
    description: String(payload.description || ''),
    location: String(payload.location || ''),
  });
  fdAddLog_({
    module: 'calendar',
    actionType: 'Создание события',
    decisionSummary: 'Добавлено событие: ' + title,
    toolsCalledRu: ['Google Календарь'],
    status: 'success',
  });
  return {
    event: {
      id: ev.getId(),
      summary: ev.getTitle(),
      description: ev.getDescription() || '',
      location: ev.getLocation() || '',
      start: ev.getStartTime().toISOString(),
      end: ev.getEndTime().toISOString(),
      allDay: ev.isAllDayEvent(),
    },
  };
}

function fdDeleteCalendarEvent_(eventId) {
  var cal = CalendarApp.getDefaultCalendar();
  var ev = cal.getEventById(eventId);
  if (ev) {
    ev.deleteEvent();
  }
  fdAddLog_({
    module: 'calendar',
    actionType: 'Удаление события',
    decisionSummary: 'Удалено событие ' + eventId,
    toolsCalledRu: ['Google Календарь'],
    status: 'info',
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Documents & Google Docs/Sheets/Slides
// ---------------------------------------------------------------------------

function fdReadGoogleUrl_(sourceUrl) {
  var title = '';
  var content = '';
  var sourceType = 'google_doc';
  if (sourceUrl.indexOf('/document/') >= 0) {
    var doc = DocumentApp.openByUrl(sourceUrl);
    title = doc.getName();
    content = doc.getBody().getText();
    sourceType = 'google_doc';
  } else if (sourceUrl.indexOf('/spreadsheets/') >= 0) {
    var ss = SpreadsheetApp.openByUrl(sourceUrl);
    title = ss.getName();
    var sheets = ss.getSheets().slice(0, 5);
    content = sheets.map(function (sh) {
      return '## ' + sh.getName() + '\n' + sh.getDataRange().getDisplayValues().slice(0, 60).map(function (r) {
        return r.join(' | ');
      }).join('\n');
    }).join('\n\n');
    sourceType = 'google_sheet';
  } else if (sourceUrl.indexOf('/presentation/') >= 0) {
    var pres = SlidesApp.openByUrl(sourceUrl);
    title = pres.getName();
    content = pres.getSlides().map(function (sl, idx) {
      var txt = sl.getShapes().map(function (sh) {
        try { return sh.getText().asString().trim(); } catch (e) { return ''; }
      }).filter(Boolean).join('\n');
      return 'Слайд ' + (idx + 1) + ':\n' + txt;
    }).join('\n\n');
    sourceType = 'google_slide';
  } else {
    throw new Error('Поддерживаются ссылки Google Docs, Sheets и Slides');
  }
  return { title: title, content: content, sourceType: sourceType };
}

function fdCreateDocumentApi_(payload) {
  var title = String(payload.title || '').trim() || 'Новый документ';
  var content = String(payload.content || '').trim();
  var now = fdNowIso_();
  var item = {
    id: fdId_('doc'),
    title: title,
    sourceType: payload.sourceType || 'text',
    sourceUrl: payload.sourceUrl || '',
    content: content.slice(0, 14000),
    richHtml: payload.richHtml || '',
    chunkCount: fdEstimateChunks_(content),
    createdAt: now,
    updatedAt: now,
  };
  var docs = fdReadJson_('fd_docs', []);
  docs.unshift(item);
  fdWriteJson_('fd_docs', docs);
  fdAddLog_({
    module: 'documents',
    actionType: 'Добавление документа',
    decisionSummary: 'Индексирован документ: ' + title,
    toolsCalledRu: ['База знаний (RAG)'],
    status: 'success',
  });
  return { document: item, ragChunkCount: fdChunkCount_() };
}

function fdUploadDocumentsApi_(payload) {
  var files = Array.isArray(payload.files) ? payload.files : [];
  if (files.length === 0) {
    return fdErr_(400, 'В Apps Script поддерживается загрузка текстовых файлов (.txt, .md, .csv, .json).');
  }
  var docs = fdReadJson_('fd_docs', []);
  var added = [];
  var now = fdNowIso_();
  for (var i = 0; i < files.length; i++) {
    var f = files[i] || {};
    var content = String(f.content || '').slice(0, 14000);
    if (!content.trim()) continue;
    var item = {
      id: fdId_('doc'),
      title: String(f.name || 'Документ').trim(),
      sourceType: 'file',
      mimeType: String(f.type || 'text/plain'),
      content: content,
      chunkCount: fdEstimateChunks_(content),
      createdAt: now,
      updatedAt: now,
    };
    docs.unshift(item);
    added.push(item);
  }
  fdWriteJson_('fd_docs', docs);
  if (added.length === 0) {
    return fdErr_(400, 'Не удалось прочитать текстовое содержимое загруженных файлов.');
  }
  return fdOk_({ documents: added, ragChunkCount: fdChunkCount_() });
}

function fdImportGoogleLinkApi_(payload) {
  var url = String(payload.url || '').trim();
  if (!/^https:\/\/docs\.google\.com\//i.test(url)) {
    throw new Error('Укажите ссылку формата https://docs.google.com/...');
  }
  var loaded = fdReadGoogleUrl_(url);
  var now = fdNowIso_();
  var item = {
    id: fdId_('doc'),
    title: loaded.title || 'Google Документ',
    sourceType: loaded.sourceType,
    sourceUrl: url,
    content: loaded.content.slice(0, 14000),
    chunkCount: fdEstimateChunks_(loaded.content),
    lastSyncedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  var docs = fdReadJson_('fd_docs', []);
  docs.unshift(item);
  fdWriteJson_('fd_docs', docs);
  fdAddLog_({
    module: 'documents',
    actionType: 'Импорт Google Docs/Sheets/Slides',
    decisionSummary: 'Импортирован: ' + item.title,
    toolsCalledRu: ['Google Workspace', 'База знаний (RAG)'],
    status: 'success',
  });
  return { document: item, ragChunkCount: fdChunkCount_() };
}

function fdSyncDocumentApi_(docId) {
  var docs = fdReadJson_('fd_docs', []);
  for (var i = 0; i < docs.length; i++) {
    if (docs[i].id === docId) {
      if (!docs[i].sourceUrl) throw new Error('У документа нет ссылки Google для синхронизации');
      var loaded = fdReadGoogleUrl_(docs[i].sourceUrl);
      var now = fdNowIso_();
      docs[i].title = loaded.title || docs[i].title;
      docs[i].content = loaded.content.slice(0, 14000);
      docs[i].chunkCount = fdEstimateChunks_(docs[i].content);
      docs[i].lastSyncedAt = now;
      docs[i].updatedAt = now;
      fdWriteJson_('fd_docs', docs);
      return { document: docs[i], ragChunkCount: fdChunkCount_() };
    }
  }
  throw new Error('Документ не найден');
}

function fdUpdateDocumentApi_(docId, payload) {
  var docs = fdReadJson_('fd_docs', []);
  for (var i = 0; i < docs.length; i++) {
    if (docs[i].id === docId) {
      if (typeof payload.title === 'string' && payload.title.trim()) docs[i].title = payload.title.trim();
      if (typeof payload.content === 'string') docs[i].content = payload.content.slice(0, 14000);
      docs[i].chunkCount = fdEstimateChunks_(docs[i].content);
      docs[i].updatedAt = fdNowIso_();
      fdWriteJson_('fd_docs', docs);
      return { document: docs[i], ragChunkCount: fdChunkCount_() };
    }
  }
  throw new Error('Документ не найден');
}

function fdDeleteDocumentApi_(docId) {
  var docs = fdReadJson_('fd_docs', []).filter(function (d) { return d.id !== docId; });
  fdWriteJson_('fd_docs', docs);
  return { ragChunkCount: fdChunkCount_() };
}

// ---------------------------------------------------------------------------
// Meetings
// ---------------------------------------------------------------------------

function fdUploadMeetingsApi_(payload) {
  var files = Array.isArray(payload.files) ? payload.files : [];
  var errors = Array.isArray(payload.errors) ? payload.errors.slice() : [];
  var meetings = fdReadJson_('fd_meetings', []);
  var suggested = fdReadJson_('fd_suggested', []);
  var addedMeetings = [];
  var now = fdNowIso_();

  for (var i = 0; i < files.length; i++) {
    var f = files[i] || {};
    var transcript = String(f.content || '').trim();
    if (!transcript) continue;
    var lines = transcript.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
    var summary = lines.slice(0, 3).join(' ').slice(0, 360);
    var title = String(f.name || 'Встреча').replace(/\.(txt|md|vtt|srt)$/i, '');
    var mtg = {
      id: fdId_('mtg'),
      title: title,
      startedAt: now,
      durationLabel: 'Расшифровка',
      mediaType: 'transcript',
      fileName: String(f.name || 'transcript.txt'),
      summary: summary,
      transcript: transcript.slice(0, 14000),
      keyDecisions: lines.filter(function (l) { return /(решили|договорились|нужно|задача|todo|action)/i.test(l); }).slice(0, 6),
      suggestedTaskIds: [],
      proposedDocSpecs: [],
      chunkCount: fdEstimateChunks_(transcript),
      createdAt: now,
    };
    var taskLines = lines.filter(function (l) { return /(нужно|сделать|подготовить|отправить|проверить|todo|action)/i.test(l); }).slice(0, 3);
    taskLines.forEach(function (tl) {
      var st = {
        id: fdId_('sug'),
        meetingId: mtg.id,
        meetingTitle: mtg.title,
        title: tl.replace(/^[-*•\d.)\s]+/, '').slice(0, 110),
        description: 'Из расшифровки встречи: ' + mtg.title,
        suggestedProject: 'Входящие',
        priority: 2,
        dueDate: '',
        status: 'pending',
        sourceType: 'meeting',
      };
      suggested.unshift(st);
      mtg.suggestedTaskIds.push(st.id);
    });
    meetings.unshift(mtg);
    addedMeetings.push(mtg);
  }

  fdWriteJson_('fd_meetings', meetings);
  fdWriteJson_('fd_suggested', suggested);

  if (addedMeetings.length === 0) {
    return fdErr_(400, errors.join('; ') || 'В Apps Script поддерживаются текстовые расшифровки (.txt, .md, .vtt, .srt). Для аудио/видео используйте Node.js-сервер.', { errors: errors });
  }

  var mtgChatMsgs = fdReadJson_('fd_msgs_tool-meetings', []);
  mtgChatMsgs.push({
    id: fdId_('msg'),
    chatId: 'tool-meetings',
    role: 'assistant',
    createdAt: now,
    content: 'Обработано встреч: ' + addedMeetings.length + '. Новые материалы добавлены в базу знаний и список предлагаемых задач.',
  });
  fdWriteJson_('fd_msgs_tool-meetings', mtgChatMsgs);

  return fdOk_({
    meetings: addedMeetings,
    suggestedTasks: suggested,
    meetingsChatMessages: mtgChatMsgs,
    ragChunkCount: fdChunkCount_(),
    errors: errors,
  });
}

function fdDeleteMeetingApi_(id) {
  var meetings = fdReadJson_('fd_meetings', []).filter(function (m) { return m.id !== id; });
  fdWriteJson_('fd_meetings', meetings);
  return { ragChunkCount: fdChunkCount_() };
}

// ---------------------------------------------------------------------------
// Todoist Unified API v1 & Suggested Tasks
// ---------------------------------------------------------------------------

function fdSaveTodoist(payload) {
  var s = fdGetSettingsRaw_();
  if (payload.clearToken) {
    fdSetSecret_('todoist', '');
    s.todoistVerified = false;
    s.todoistVerifyMessage = 'Токен удалён';
  } else if (typeof payload.token === 'string' && payload.token.trim()) {
    fdSetSecret_('todoist', payload.token.trim());
    s.todoistVerified = false;
    s.todoistVerifyMessage = 'Токен сохранён, ожидает проверки';
  }
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdTodoistList_(token, pathPrefix) {
  var all = [];
  var cursor = null;
  var guard = 0;
  do {
    var sep = pathPrefix.indexOf('?') >= 0 ? '&' : '?';
    var url = FD_TODOIST_BASE + pathPrefix + sep + 'limit=200' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    var resp = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true,
    });
    var code = resp.getResponseCode();
    if (code < 200 || code >= 300) {
      throw new Error('Todoist API (' + code + '): ' + resp.getContentText().slice(0, 180));
    }
    var json = JSON.parse(resp.getContentText() || '{}');
    if (Array.isArray(json)) {
      all = all.concat(json);
      cursor = null;
    } else {
      if (Array.isArray(json.results)) all = all.concat(json.results);
      cursor = json.next_cursor || null;
    }
    guard += 1;
  } while (cursor && guard < 10);
  return all;
}

function fdVerifyTodoist(payload) {
  var s = fdGetSettingsRaw_();
  var token = (payload && typeof payload.token === 'string' && payload.token.trim())
    ? payload.token.trim()
    : fdGetSecret_('todoist');
  if (payload && typeof payload.token === 'string' && payload.token.trim()) {
    fdSetSecret_('todoist', token);
  }
  if (!token) {
    s.todoistVerified = false;
    s.todoistVerifyMessage = 'Укажите токен Todoist';
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.todoistVerifyMessage, settings: fdGetPublicSettings_() };
  }
  try {
    var projects = fdTodoistList_(token, '/projects');
    s.todoistVerified = true;
    s.todoistVerifyMessage = 'Todoist подключён (проектов: ' + projects.length + ')';
    fdWriteJson_('fd_settings', s);
    return { ok: true, message: s.todoistVerifyMessage, settings: fdGetPublicSettings_() };
  } catch (err) {
    s.todoistVerified = false;
    s.todoistVerifyMessage = err && err.message ? err.message : String(err);
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.todoistVerifyMessage, settings: fdGetPublicSettings_() };
  }
}

function fdGetTodoistData_() {
  var token = fdGetSecret_('todoist');
  if (!token) return { configured: false, projects: [], tasks: [] };
  try {
    return {
      configured: true,
      projects: fdTodoistList_(token, '/projects'),
      tasks: fdTodoistList_(token, '/tasks'),
    };
  } catch (err) {
    return { configured: true, projects: [], tasks: [], error: err && err.message ? err.message : String(err) };
  }
}

function fdCreateTodoistTask_(payload) {
  var token = fdGetSecret_('todoist');
  if (!token) throw new Error('Подключите токен Todoist в Настройках');
  var content = String(payload.content || '').trim();
  if (!content) throw new Error('Укажите текст задачи');
  var body = { content: content, priority: Number(payload.priority || 1) };
  if (payload.description) body.description = String(payload.description);
  if (payload.project_id) body.project_id = String(payload.project_id);
  if (payload.due_date) body.due_date = String(payload.due_date);
  var resp = UrlFetchApp.fetch(FD_TODOIST_BASE + '/tasks', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
    throw new Error('Ошибка Todoist (' + resp.getResponseCode() + '): ' + resp.getContentText().slice(0, 180));
  }
  var task = JSON.parse(resp.getContentText());
  fdAddLog_({ module: 'tasks', actionType: 'Создание задачи', decisionSummary: content, toolsCalledRu: ['Todoist'], status: 'success' });
  return { task: task };
}

function fdToggleTodoistTask_(taskId, complete) {
  var token = fdGetSecret_('todoist');
  if (!token) throw new Error('Подключите токен Todoist');
  var action = complete ? 'close' : 'reopen';
  var resp = UrlFetchApp.fetch(FD_TODOIST_BASE + '/tasks/' + encodeURIComponent(taskId) + '/' + action, {
    method: 'post',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
    throw new Error('Ошибка Todoist (' + resp.getResponseCode() + ')');
  }
  return { ok: true };
}

function fdDeleteTodoistTask_(taskId) {
  var token = fdGetSecret_('todoist');
  if (!token) throw new Error('Подключите токен Todoist');
  UrlFetchApp.fetch(FD_TODOIST_BASE + '/tasks/' + encodeURIComponent(taskId), {
    method: 'delete',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
  });
  return { ok: true };
}

function fdCreateFromSuggested_(sugId, payload) {
  var list = fdReadJson_('fd_suggested', []);
  var target = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === sugId) {
      target = list[i];
      break;
    }
  }
  if (!target) throw new Error('Предлагаемая задача не найдена');
  var createdTask = fdCreateTodoistTask_({
    content: (payload && payload.title) || target.title,
    description: (payload && payload.description) || target.description,
    project_id: payload && payload.projectId ? payload.projectId : undefined,
    priority: (payload && payload.priority) || target.priority || 1,
    due_date: (payload && payload.dueDate) || target.dueDate || undefined,
  }).task;
  target.status = 'created';
  target.createdTaskId = createdTask && createdTask.id;
  fdWriteJson_('fd_suggested', list);
  return { suggestedTask: target, createdTask: createdTask };
}

function fdDismissSuggested_(sugId) {
  var list = fdReadJson_('fd_suggested', []);
  var target = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === sugId) {
      list[i].status = 'dismissed';
      target = list[i];
      break;
    }
  }
  fdWriteJson_('fd_suggested', list);
  return { suggestedTask: target };
}

// ---------------------------------------------------------------------------
// Telegram Bot API
// ---------------------------------------------------------------------------

function fdSaveTelegram(payload) {
  var s = fdGetSettingsRaw_();
  if (payload.clearToken) {
    fdSetSecret_('telegram', '');
    s.telegramVerified = false;
    s.telegramBotName = '';
    s.telegramBotUsername = '';
    s.telegramVerifyMessage = 'Токен удалён';
  } else if (typeof payload.token === 'string' && payload.token.trim()) {
    fdSetSecret_('telegram', payload.token.trim());
    s.telegramVerified = false;
    s.telegramVerifyMessage = 'Токен сохранён, ожидает проверки';
  }
  fdWriteJson_('fd_settings', s);
  return { settings: fdGetPublicSettings_() };
}

function fdVerifyTelegram(payload) {
  var s = fdGetSettingsRaw_();
  var token = (payload && typeof payload.token === 'string' && payload.token.trim())
    ? payload.token.trim()
    : fdGetSecret_('telegram');
  if (payload && typeof payload.token === 'string' && payload.token.trim()) {
    fdSetSecret_('telegram', token);
  }
  if (!token) {
    s.telegramVerified = false;
    s.telegramVerifyMessage = 'Укажите токен Telegram-бота';
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.telegramVerifyMessage, settings: fdGetPublicSettings_() };
  }
  try {
    var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(token) + '/getMe', {
      method: 'get',
      muteHttpExceptions: true,
    });
    var json = JSON.parse(resp.getContentText());
    if (json && json.ok && json.result) {
      s.telegramVerified = true;
      s.telegramBotName = json.result.first_name || '';
      s.telegramBotUsername = json.result.username || '';
      s.telegramVerifyMessage = 'Бот @' + s.telegramBotUsername + ' подключён';
      fdWriteJson_('fd_settings', s);
      return { ok: true, message: s.telegramVerifyMessage, settings: fdGetPublicSettings_() };
    }
    s.telegramVerified = false;
    s.telegramVerifyMessage = (json && json.description) || 'Ошибка Telegram API';
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.telegramVerifyMessage, settings: fdGetPublicSettings_() };
  } catch (err) {
    s.telegramVerified = false;
    s.telegramVerifyMessage = err && err.message ? err.message : String(err);
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.telegramVerifyMessage, settings: fdGetPublicSettings_() };
  }
}

function fdGetTelegramState_(chatIdParam) {
  var groups = fdReadJson_('fd_tg_groups', []);
  var msgsByChat = fdReadJson_('fd_tg_msgs', {});
  var selected = chatIdParam !== undefined && chatIdParam !== '' ? Number(chatIdParam) : (groups[0] ? groups[0].chatId : null);
  var messages = selected !== null ? (msgsByChat[String(selected)] || []) : [];
  return {
    configured: Boolean(fdGetSecret_('telegram')),
    groups: groups,
    selectedChatId: selected,
    messages: messages,
    suggestedTasks: fdReadJson_('fd_suggested', []),
    ragChunkCount: fdChunkCount_(),
  };
}

function fdSyncTelegramApi_(payload) {
  var token = fdGetSecret_('telegram');
  if (!token) return { ok: false, error: 'Подключите токен Telegram-бота в Настройках' };
  var s = fdGetSettingsRaw_();
  var offset = Number(s.telegramUpdateOffset || 0);
  var resp = UrlFetchApp.fetch(
    'https://api.telegram.org/bot' + encodeURIComponent(token) + '/getUpdates?offset=' + offset + '&timeout=0',
    { method: 'get', muteHttpExceptions: true }
  );
  var json = JSON.parse(resp.getContentText() || '{}');
  var groups = fdReadJson_('fd_tg_groups', []);
  var msgsByChat = fdReadJson_('fd_tg_msgs', {});
  var newCount = 0;
  var discovered = 0;
  if (json && json.ok && Array.isArray(json.result)) {
    json.result.forEach(function (u) {
      if (u.update_id >= offset) offset = u.update_id + 1;
      var msg = u.message || u.channel_post;
      if (!msg || !msg.chat) return;
      var cid = msg.chat.id;
      var key = String(cid);
      var existing = groups.filter(function (g) { return g.chatId === cid; })[0];
      if (!existing) {
        existing = {
          chatId: cid,
          title: msg.chat.title || msg.chat.username || msg.chat.first_name || ('Chat ' + cid),
          username: msg.chat.username || '',
          type: msg.chat.type || 'group',
          discoveredAt: fdNowIso_(),
          messageCount: 0,
          indexedChunkCount: 0,
        };
        groups.push(existing);
        discovered += 1;
      }
      if (!msgsByChat[key]) msgsByChat[key] = [];
      if (msg.text) {
        var created = new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000).toISOString();
        msgsByChat[key].push({
          id: fdId_('tgm'),
          chatId: cid,
          messageId: msg.message_id || 0,
          senderName: (msg.from && (msg.from.first_name || msg.from.username)) || 'User',
          senderUsername: (msg.from && msg.from.username) || '',
          fromBot: Boolean(msg.from && msg.from.is_bot),
          text: msg.text,
          createdAt: created,
        });
        if (msgsByChat[key].length > 50) msgsByChat[key] = msgsByChat[key].slice(-50);
        existing.messageCount = msgsByChat[key].length;
        existing.indexedChunkCount = Math.ceil(existing.messageCount / 5);
        existing.lastMessageAt = created;
        existing.lastMessagePreview = msg.text.slice(0, 80);
        newCount += 1;
      }
    });
    s.telegramUpdateOffset = offset;
    fdWriteJson_('fd_settings', s);
    fdWriteJson_('fd_tg_groups', groups);
    fdWriteJson_('fd_tg_msgs', msgsByChat);
  }
  var sel = (payload && payload.chatId) ? Number(payload.chatId) : (groups[0] ? groups[0].chatId : null);
  return {
    ok: true,
    newMessagesCount: newCount,
    discoveredGroupsCount: discovered,
    groups: groups,
    selectedChatId: sel,
    messages: sel !== null ? (msgsByChat[String(sel)] || []) : [],
    suggestedTasks: fdReadJson_('fd_suggested', []),
    ragChunkCount: fdChunkCount_(),
  };
}

function fdAnalyzeTelegramGroup_(chatIdStr) {
  var cid = Number(chatIdStr);
  var groups = fdReadJson_('fd_tg_groups', []);
  var msgsByChat = fdReadJson_('fd_tg_msgs', {});
  var messages = msgsByChat[String(cid)] || [];
  var suggested = fdReadJson_('fd_suggested', []);
  var grp = groups.filter(function (g) { return g.chatId === cid; })[0];
  var proposed = [];
  messages.slice(-20).forEach(function (m) {
    if (m.fromBot || m.analyzedForTasks) return;
    if (/(нужно|сделать|подготовить|отправить|проверить|надо|todo|задач)/i.test(m.text)) {
      var st = {
        id: fdId_('sug'),
        meetingId: 'tg-' + cid,
        meetingTitle: (grp && grp.title) || ('Telegram ' + cid),
        title: m.text.slice(0, 110),
        description: 'Из сообщения от ' + m.senderName + ': ' + m.text,
        suggestedProject: 'Входящие',
        priority: 2,
        dueDate: '',
        status: 'pending',
        sourceType: 'telegram',
        telegramChatId: cid,
        telegramMessageId: m.messageId,
      };
      suggested.unshift(st);
      proposed.push(st);
      m.analyzedForTasks = true;
      m.linkedSuggestedTaskId = st.id;
    }
  });
  fdWriteJson_('fd_tg_msgs', msgsByChat);
  fdWriteJson_('fd_suggested', suggested);
  return {
    ok: true,
    proposedTasks: proposed,
    groups: groups,
    messages: messages,
    suggestedTasks: suggested,
    ragChunkCount: fdChunkCount_(),
  };
}

function fdSendTelegramGroup_(chatIdStr, payload) {
  var token = fdGetSecret_('telegram');
  if (!token) return { ok: false, error: 'Подключите токен Telegram-бота в Настройках' };
  var cid = Number(chatIdStr);
  var text = String((payload && payload.text) || '').trim();
  if (!text) return { ok: false, error: 'Пустое сообщение' };
  var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(token) + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: cid, text: text }),
    muteHttpExceptions: true,
  });
  var json = JSON.parse(resp.getContentText() || '{}');
  if (!json || !json.ok) {
    return { ok: false, error: (json && json.description) || 'Не удалось отправить сообщение' };
  }
  var groups = fdReadJson_('fd_tg_groups', []);
  var msgsByChat = fdReadJson_('fd_tg_msgs', {});
  var key = String(cid);
  if (!msgsByChat[key]) msgsByChat[key] = [];
  var now = fdNowIso_();
  msgsByChat[key].push({
    id: fdId_('tgm'),
    chatId: cid,
    messageId: (json.result && json.result.message_id) || 0,
    senderName: 'Bot',
    fromBot: true,
    text: text,
    createdAt: now,
  });
  fdWriteJson_('fd_tg_msgs', msgsByChat);
  return {
    ok: true,
    groups: groups,
    messages: msgsByChat[key],
    suggestedTasks: fdReadJson_('fd_suggested', []),
    ragChunkCount: fdChunkCount_(),
  };
}
