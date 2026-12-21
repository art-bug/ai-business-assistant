/**
 * FocusDesk — Google Apps Script Web App Backend (Code.gs)
 *
 * Как развернуть:
 * 1. Откройте https://script.google.com и создайте новый проект.
 * 2. Замените содержимое файла Code.gs на этот код.
 * 3. Создайте HTML-файл с именем "index" (index.html) и вставьте туда содержимое index.html.
 * 4. Нажмите "Начать развёртывание" -> "Новое развёртывание" -> тип "Веб-приложение".
 *    - Выполнять от имени: "Меня" (или "Пользователя, открывающего веб-приложение")
 *    - У кого есть доступ: "Только я" (или нужная аудитория)
 * 5. Откройте полученную ссылку веб-приложения.
 *
 * Все API-ключи хранятся только на стороне сервера в PropertiesService.getUserProperties()
 * и никогда не возвращаются в браузер.
 */

var FD_USD_TO_RUB = 80;
var FD_CHUNK_SIZE = 7500; // безопасный запас до лимита 9 КБ на свойство Apps Script

var FD_PROVIDER_URLS = {
  openai: 'https://api.openai.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta/openai',
  anthropic: 'https://api.anthropic.com/v1',
  deepseek: 'https://api.deepseek.com/v1',
  xai: 'https://api.x.ai/v1',
  qwen: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  mistral: 'https://api.mistral.ai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  routerai: 'https://routerai.ru/api/v1',
};

var FD_GOOGLE_LIVE_URL = 'https://generativelanguage.googleapis.com';

var FD_DIALOG_MODELS = [
  { id: 'gpt-6-luna', provider: 'openai', providerLabel: 'OpenAI', labelRu: 'GPT-6 Luna', labelEn: 'GPT-6 Luna', tierRu: 'Быстрая · повседневные задачи', tierEn: 'Fast · daily tasks', inRate: 0.15, outRate: 0.6 },
  { id: 'gpt-6.1-terra', provider: 'openai', providerLabel: 'OpenAI', labelRu: 'GPT-6.1 Terra', labelEn: 'GPT-6.1 Terra', tierRu: 'Универсальная · высокая точность', tierEn: 'All-round · reasoning & vision', inRate: 0.6, outRate: 2.4 },
  { id: 'gpt-6.2-sol', provider: 'openai', providerLabel: 'OpenAI', labelRu: 'GPT-6.2 Sol', labelEn: 'GPT-6.2 Sol', tierRu: 'Новейшая · сложные задачи', tierEn: 'Latest balanced · complex tasks', inRate: 2.5, outRate: 12.0 },
  { id: 'gemini-4-hydrogen', provider: 'google', providerLabel: 'Google', labelRu: 'Gemini 4 Hydrogen', labelEn: 'Gemini 4 Hydrogen', tierRu: 'Быстрая · повседневные задачи', tierEn: 'Fast · everyday tasks', inRate: 0.5, outRate: 2.5 },
  { id: 'gemini-4-argon', provider: 'google', providerLabel: 'Google', labelRu: 'Gemini 4 Argon', labelEn: 'Gemini 4 Argon', tierRu: 'Эффективная · точный анализ', tierEn: 'Efficient · crisp reasoning', inRate: 0.8, outRate: 3.5 },
  { id: 'gemini-4-neon', provider: 'google', providerLabel: 'Google', labelRu: 'Gemini 4 Neon', labelEn: 'Gemini 4 Neon', tierRu: 'Продвинутая · код и глубокий анализ', tierEn: 'Advanced · coding & deep analysis', inRate: 2.0, outRate: 10.0 },
  { id: 'claude-haiku-5-5', provider: 'anthropic', providerLabel: 'Anthropic', labelRu: 'Claude 5.5 Haiku', labelEn: 'Claude 5.5 Haiku', tierRu: 'Быстрая · повседневные задачи', tierEn: 'Fast · daily tasks', inRate: 0.8, outRate: 4.0 },
  { id: 'claude-sonnet-5-5', provider: 'anthropic', providerLabel: 'Anthropic', labelRu: 'Claude 5.5 Sonnet', labelEn: 'Claude 5.5 Sonnet', tierRu: 'Универсальная · высокая точность', tierEn: 'All-round · high accuracy', inRate: 3.0, outRate: 15.0 },
  { id: 'deepseek-flash', provider: 'deepseek', providerLabel: 'DeepSeek', labelRu: 'DeepSeek Flash', labelEn: 'DeepSeek Flash', tierRu: 'Быстрая · DeepSeek V4.1 Flash', tierEn: 'Fast · DeepSeek V4.1 Flash', inRate: 0.2, outRate: 0.8 },
  { id: 'deepseek-v4-pro', provider: 'deepseek', providerLabel: 'DeepSeek', labelRu: 'DeepSeek V4 Pro', labelEn: 'DeepSeek V4 Pro', tierRu: 'Продвинутая · рассуждения и код', tierEn: 'Flagship · deep reasoning & coding', inRate: 0.55, outRate: 2.19 },
  { id: 'grok-4-3', provider: 'xai', providerLabel: 'xAI', labelRu: 'Grok 4.3', labelEn: 'Grok 4.3', tierRu: 'Быстрая · контекст 1M токенов', tierEn: 'Fast · 1M context workhorse', inRate: 0.6, outRate: 2.4 },
  { id: 'grok-4-7', provider: 'xai', providerLabel: 'xAI', labelRu: 'Grok 4.7', labelEn: 'Grok 4.7', tierRu: 'Универсальная · сложный анализ', tierEn: 'All-round · complex work', inRate: 3.0, outRate: 15.0 },
  { id: 'qwen4-35b-a3b', provider: 'qwen', providerLabel: 'Qwen', labelRu: 'Qwen4 35B A3B', labelEn: 'Qwen4 35B A3B', tierRu: 'Быстрая · новейшая MoE', tierEn: 'Fast · latest MoE', inRate: 0.15, outRate: 0.6 },
  { id: 'qwen4-max', provider: 'qwen', providerLabel: 'Qwen', labelRu: 'Qwen4 Max', labelEn: 'Qwen4 Max', tierRu: 'Универсальная · высокая точность', tierEn: 'All-round · high accuracy', inRate: 0.8, outRate: 3.2 },
  { id: 'mistral-5-nano', provider: 'mistral', providerLabel: 'Mistral', labelRu: 'Mistral 5 Nano', labelEn: 'Mistral 5 Nano', tierRu: 'Быстрая · повседневные задачи', tierEn: 'Fast · daily tasks', inRate: 0.1, outRate: 0.4 },
  { id: 'mistral-5-flash', provider: 'mistral', providerLabel: 'Mistral', labelRu: 'Mistral 5 Flash', labelEn: 'Mistral 5 Flash', tierRu: 'Универсальная · высокая точность', tierEn: 'All-round · high accuracy', inRate: 0.3, outRate: 1.2 },
  { id: 'mistral-small-4', provider: 'mistral', providerLabel: 'Mistral', labelRu: 'Mistral Small 4', labelEn: 'Mistral Small 4', tierRu: 'Компактная · высокая эффективность', tierEn: 'Compact · high efficiency', inRate: 0.15, outRate: 0.6 },
];

var FD_CALL_MODELS = ['gemini-4-live', 'gpt-live-1.1'];

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('FocusDesk')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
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

function fdUsdToRub_(usd) {
  return Math.round(usd * FD_USD_TO_RUB * 100) / 100;
}

// ---------------------------------------------------------------------------
// Seed & Default Data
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
    googleRedirectUri: s.googleRedirectUri || callbackUrl,
    googleConnected: true,
    googleVerifyMessage: s.googleVerifyMessage || '',
    effectiveCallbackUrl: callbackUrl,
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
      content: 'Это раздел «Встречи». Вставьте расшифровку встречи, чтобы сохранить конспект и извлечь задачи.'
    }]);
    fdWriteJson_('fd_msgs_tool-telegram', [{
      id: 'msg-tool-tg-1', chatId: 'tool-telegram', role: 'assistant', createdAt: now,
      content: 'Это раздел «Telegram». Подключите токен бота в Настройках, чтобы получать обновления групп и отправлять сообщения.'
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
// Public RPC Methods (called from index.html via google.script.run)
// ---------------------------------------------------------------------------

function fdBootstrap() {
  var chats = fdEnsureSeed_();
  var messages = {};
  for (var i = 0; i < chats.length; i++) {
    messages[chats[i].id] = fdReadJson_('fd_msgs_' + chats[i].id, []);
  }
  var calResult = fdGetCalendarEvents();
  return {
    settings: fdGetPublicSettings_(),
    chats: chats,
    messages: messages,
    documents: fdReadJson_('fd_docs', []),
    meetings: fdReadJson_('fd_meetings', []),
    suggestedTasks: fdReadJson_('fd_suggested', []),
    telegramGroups: fdReadJson_('fd_tg_groups', []),
    telegramMessages: fdReadJson_('fd_tg_msgs', {}),
    calendarEvents: calResult.events || [],
    calendarError: calResult.error || '',
    logs: fdReadJson_('fd_logs', []),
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

function fdSaveModelPreferences(payload) {
  var s = fdGetSettingsRaw_();
  if (payload && typeof payload.openaiModel === 'string' && payload.openaiModel.trim()) {
    s.openaiModel = payload.openaiModel.trim();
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

// ---------------------------------------------------------------------------
// AI Chat & RAG Search
// ---------------------------------------------------------------------------

function fdSearchRag_(query, limit) {
  var qTerms = String(query || '').toLowerCase().split(/[\s,.;:!?()]+/).filter(function (w) { return w.length > 2; });
  if (qTerms.length === 0) return [];
  var docs = fdReadJson_('fd_docs', []);
  var meetings = fdReadJson_('fd_meetings', []);
  var pool = [];
  docs.forEach(function (d) {
    pool.push({ sourceType: 'document', sourceId: d.id, sourceTitle: d.title, text: d.content || '' });
  });
  meetings.forEach(function (m) {
    pool.push({ sourceType: 'meeting', sourceId: m.id, sourceTitle: m.title, text: (m.summary || '') + '\n' + (m.transcript || '') });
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
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        sourceTitle: item.sourceTitle,
        text: item.text.slice(0, 500),
        score: Math.round((score / qTerms.length) * 100) / 100,
      });
    }
  });
  hits.sort(function (a, b) { return b.score - a.score; });
  return hits.slice(0, limit || 4);
}

function fdSearchKnowledge(query) {
  return { hits: fdSearchRag_(query, 8) };
}

function fdSendMessage(payload) {
  var started = new Date().getTime();
  var chatId = String(payload.chatId || '');
  var text = String(payload.text || '').trim();
  if (!chatId || !text) throw new Error('Пустое сообщение');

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

  var apiKey = fdGetSecret_('openai');
  var baseUrl = s.openaiBaseUrl || FD_PROVIDER_URLS.openai;
  var ragHits = fdSearchRag_(text, 3);
  var reasoningSteps = [];
  if (ragHits.length > 0) {
    reasoningSteps.push({
      stepTitle: 'Поиск по базе знаний',
      toolNameRu: 'База знаний (RAG)',
      thought: 'Найдено релевантных фрагментов: ' + ragHits.length,
      outcome: ragHits.map(function (h) { return h.sourceTitle; }).join(', '),
      durationMs: 45,
    });
  }

  var replyText = '';
  var promptTokens = 0;
  var completionTokens = 0;
  var totalTokens = 0;
  var status = 'success';

  if (!apiKey) {
    status = 'info';
    replyText = 'API-токен не задан. Откройте «Настройки -> Доступы -> API / LLM», укажите провайдер и токен, затем повторите запрос.';
    if (ragHits.length > 0) {
      replyText += '\n\nНайденные фрагменты в базе знаний:\n- ' + ragHits.map(function (h) { return h.sourceTitle + ': ' + h.text.slice(0, 140) + '…'; }).join('\n- ');
    }
  } else {
    var systemPrompt = 'Ты — FocusDesk, личный AI-помощник. Отвечай чётко, кратко и по делу на языке пользователя.';
    if (ragHits.length > 0) {
      systemPrompt += '\n\nКонтекст из базы знаний:\n' + ragHits.map(function (h) {
        return '[' + h.sourceTitle + ']\n' + h.text;
      }).join('\n---\n');
    }
    var history = msgs.slice(-12).map(function (m) {
      return { role: m.role, content: m.content };
    });
    var body = {
      model: model,
      messages: [{ role: 'system', content: systemPrompt }].concat(history),
    };
    var modelProvider = fdDetectModelProvider_(model, baseUrl);
    if (modelProvider === 'openai' && effort !== 'off') {
      body.reasoning_effort = effort;
    }

    try {
      var resp = UrlFetchApp.fetch(baseUrl + '/chat/completions', {
        method: 'post',
        contentType: 'application/json',
        headers: { Authorization: 'Bearer ' + apiKey },
        payload: JSON.stringify(body),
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
        reasoningSteps.push({
          stepTitle: 'Ответ модели',
          toolNameRu: model,
          thought: 'Запрос выполнен через ' + baseUrl,
          outcome: totalTokens + ' ток.',
          durationMs: new Date().getTime() - started,
        });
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

  return {
    chat: chatObj,
    messages: msgs,
    assistantMessage: assistantMsg,
  };
}

// ---------------------------------------------------------------------------
// Google Calendar (Native CalendarApp)
// ---------------------------------------------------------------------------

function fdGetCalendarEvents() {
  try {
    var cal = CalendarApp.getDefaultCalendar();
    var start = new Date();
    start.setHours(0, 0, 0, 0);
    var end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
    var events = cal.getEvents(start, end).slice(0, 40).map(function (ev) {
      return {
        id: ev.getId(),
        summary: ev.getTitle() || '(без названия)',
        description: ev.getDescription() || '',
        location: ev.getLocation() || '',
        start: ev.getStartTime().toISOString(),
        end: ev.getEndTime().toISOString(),
        allDay: ev.isAllDayEvent(),
      };
    });
    return { events: events, error: '' };
  } catch (err) {
    return { events: [], error: err && err.message ? err.message : String(err) };
  }
}

function fdCreateCalendarEvent(payload) {
  var title = String(payload.summary || '').trim();
  if (!title) throw new Error('Укажите название события');
  var start = new Date(payload.start);
  var end = new Date(payload.end);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new Error('Некорректные дата или время');
  }
  var cal = CalendarApp.getDefaultCalendar();
  cal.createEvent(title, start, end, {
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
  return fdGetCalendarEvents();
}

// ---------------------------------------------------------------------------
// Documents & Google Docs/Sheets/Slides Import
// ---------------------------------------------------------------------------

function fdAddDocument(payload) {
  var title = String(payload.title || '').trim();
  var content = String(payload.content || '').trim();
  var sourceUrl = String(payload.sourceUrl || '').trim();
  var sourceType = payload.sourceType || 'text';

  if (sourceUrl && /^https:\/\/docs\.google\.com\//i.test(sourceUrl)) {
    if (sourceUrl.indexOf('/document/') >= 0) {
      var doc = DocumentApp.openByUrl(sourceUrl);
      if (!title) title = doc.getName();
      content = doc.getBody().getText();
      sourceType = 'google_doc';
    } else if (sourceUrl.indexOf('/spreadsheets/') >= 0) {
      var ss = SpreadsheetApp.openByUrl(sourceUrl);
      if (!title) title = ss.getName();
      var sheets = ss.getSheets().slice(0, 5);
      content = sheets.map(function (sh) {
        return '## ' + sh.getName() + '\n' + sh.getDataRange().getDisplayValues().slice(0, 60).map(function (r) {
          return r.join(' | ');
        }).join('\n');
      }).join('\n\n');
      sourceType = 'google_sheet';
    } else if (sourceUrl.indexOf('/presentation/') >= 0) {
      var pres = SlidesApp.openByUrl(sourceUrl);
      if (!title) title = pres.getName();
      content = pres.getSlides().map(function (sl, idx) {
        var txt = sl.getShapes().map(function (sh) {
          try { return sh.getText().asString().trim(); } catch (e) { return ''; }
        }).filter(Boolean).join('\n');
        return 'Слайд ' + (idx + 1) + ':\n' + txt;
      }).join('\n\n');
      sourceType = 'google_slide';
    }
  }

  if (!title) title = 'Документ';
  if (!content) throw new Error('Содержимое документа пустое');

  var docs = fdReadJson_('fd_docs', []);
  var now = fdNowIso_();
  var item = {
    id: fdId_('doc'),
    title: title,
    sourceType: sourceType,
    sourceUrl: sourceUrl,
    content: content.slice(0, 12000),
    createdAt: now,
    updatedAt: now,
  };
  docs.unshift(item);
  fdWriteJson_('fd_docs', docs);
  fdAddLog_({
    module: 'documents',
    actionType: 'Добавление документа',
    decisionSummary: 'Индексирован документ: ' + title,
    toolsCalledRu: ['База знаний (RAG)'],
    status: 'success',
  });
  return { documents: docs };
}

function fdDeleteDocument(docId) {
  var docs = fdReadJson_('fd_docs', []).filter(function (d) { return d.id !== docId; });
  fdWriteJson_('fd_docs', docs);
  return { documents: docs };
}

// ---------------------------------------------------------------------------
// Meetings
// ---------------------------------------------------------------------------

function fdAddMeeting(payload) {
  var title = String(payload.title || '').trim() || 'Встреча';
  var transcript = String(payload.transcript || '').trim();
  if (!transcript) throw new Error('Вставьте текст расшифровки встречи');
  var meetings = fdReadJson_('fd_meetings', []);
  var now = fdNowIso_();
  var lines = transcript.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
  var summary = lines.slice(0, 3).join(' ').slice(0, 320);
  var item = {
    id: fdId_('mtg'),
    title: title,
    startedAt: now,
    summary: summary,
    transcript: transcript.slice(0, 12000),
    createdAt: now,
  };
  meetings.unshift(item);
  fdWriteJson_('fd_meetings', meetings);
  fdAddLog_({
    module: 'meetings',
    actionType: 'Сохранение встречи',
    decisionSummary: 'Добавлена расшифровка: ' + title,
    status: 'success',
  });
  return { meetings: meetings };
}

function fdDeleteMeeting(id) {
  var meetings = fdReadJson_('fd_meetings', []).filter(function (m) { return m.id !== id; });
  fdWriteJson_('fd_meetings', meetings);
  return { meetings: meetings };
}

// ---------------------------------------------------------------------------
// Todoist Integration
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
    var resp = UrlFetchApp.fetch('https://api.todoist.com/rest/v2/projects', {
      method: 'get',
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true,
    });
    var ok = resp.getResponseCode() >= 200 && resp.getResponseCode() < 300;
    s.todoistVerified = ok;
    s.todoistVerifyMessage = ok
      ? 'Todoist подключён'
      : 'Ошибка ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 160);
    fdWriteJson_('fd_settings', s);
    return { ok: ok, message: s.todoistVerifyMessage, settings: fdGetPublicSettings_() };
  } catch (err) {
    s.todoistVerified = false;
    s.todoistVerifyMessage = err && err.message ? err.message : String(err);
    fdWriteJson_('fd_settings', s);
    return { ok: false, message: s.todoistVerifyMessage, settings: fdGetPublicSettings_() };
  }
}

function fdGetTodoistTasks() {
  var token = fdGetSecret_('todoist');
  if (!token) return { tasks: [], projects: [], connected: false };
  var pResp = UrlFetchApp.fetch('https://api.todoist.com/rest/v2/projects', {
    method: 'get',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
  });
  var tResp = UrlFetchApp.fetch('https://api.todoist.com/rest/v2/tasks', {
    method: 'get',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
  });
  return {
    connected: tResp.getResponseCode() >= 200 && tResp.getResponseCode() < 300,
    projects: pResp.getResponseCode() === 200 ? JSON.parse(pResp.getContentText()) : [],
    tasks: tResp.getResponseCode() === 200 ? JSON.parse(tResp.getContentText()) : [],
  };
}

function fdCreateTodoistTask(payload) {
  var token = fdGetSecret_('todoist');
  if (!token) throw new Error('Подключите токен Todoist в Настройках');
  var content = String(payload.content || '').trim();
  if (!content) throw new Error('Укажите текст задачи');
  var body = { content: content, priority: Number(payload.priority || 1) };
  if (payload.dueDate) body.due_date = String(payload.dueDate);
  var resp = UrlFetchApp.fetch('https://api.todoist.com/rest/v2/tasks', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
    throw new Error('Ошибка Todoist: ' + resp.getContentText().slice(0, 180));
  }
  fdAddLog_({ module: 'tasks', actionType: 'Создание задачи', decisionSummary: content, toolsCalledRu: ['Todoist'], status: 'success' });
  return fdGetTodoistTasks();
}

function fdCompleteTodoistTask(taskId) {
  var token = fdGetSecret_('todoist');
  if (!token) throw new Error('Подключите токен Todoist');
  UrlFetchApp.fetch('https://api.todoist.com/rest/v2/tasks/' + encodeURIComponent(taskId) + '/close', {
    method: 'post',
    headers: { Authorization: 'Bearer ' + token },
    muteHttpExceptions: true,
  });
  return fdGetTodoistTasks();
}

// ---------------------------------------------------------------------------
// Telegram Integration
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

function fdSyncTelegramUpdates() {
  var token = fdGetSecret_('telegram');
  if (!token) throw new Error('Подключите токен Telegram-бота в Настройках');
  var s = fdGetSettingsRaw_();
  var offset = Number(s.telegramUpdateOffset || 0);
  var resp = UrlFetchApp.fetch(
    'https://api.telegram.org/bot' + encodeURIComponent(token) + '/getUpdates?offset=' + offset + '&timeout=0',
    { method: 'get', muteHttpExceptions: true }
  );
  var json = JSON.parse(resp.getContentText());
  var groups = fdReadJson_('fd_tg_groups', []);
  var msgsByChat = fdReadJson_('fd_tg_msgs', {});
  if (json && json.ok && Array.isArray(json.result)) {
    json.result.forEach(function (u) {
      if (u.update_id >= offset) offset = u.update_id + 1;
      var msg = u.message || u.channel_post;
      if (!msg || !msg.chat) return;
      var cid = msg.chat.id;
      var key = String(cid);
      var existing = groups.filter(function (g) { return g.chatId === cid; })[0];
      if (!existing) {
        existing = { chatId: cid, title: msg.chat.title || msg.chat.username || msg.chat.first_name || ('Chat ' + cid), messageCount: 0 };
        groups.push(existing);
      }
      if (!msgsByChat[key]) msgsByChat[key] = [];
      if (msg.text) {
        msgsByChat[key].push({
          id: fdId_('tgm'),
          senderName: (msg.from && (msg.from.first_name || msg.from.username)) || 'User',
          text: msg.text,
          createdAt: new Date((msg.date || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
        });
        if (msgsByChat[key].length > 50) msgsByChat[key] = msgsByChat[key].slice(-50);
        existing.messageCount = msgsByChat[key].length;
        existing.lastMessagePreview = msg.text.slice(0, 80);
      }
    });
    s.telegramUpdateOffset = offset;
    fdWriteJson_('fd_settings', s);
    fdWriteJson_('fd_tg_groups', groups);
    fdWriteJson_('fd_tg_msgs', msgsByChat);
  }
  return { groups: groups, messages: msgsByChat };
}

function fdSendTelegramMessage(chatId, text) {
  var token = fdGetSecret_('telegram');
  if (!token) throw new Error('Подключите токен Telegram-бота');
  var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + encodeURIComponent(token) + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chatId, text: String(text || '') }),
    muteHttpExceptions: true,
  });
  var json = JSON.parse(resp.getContentText());
  if (!json || !json.ok) {
    throw new Error((json && json.description) || 'Не удалось отправить сообщение');
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

function fdClearLogs() {
  fdWriteJson_('fd_logs', []);
  return { logs: [] };
}
