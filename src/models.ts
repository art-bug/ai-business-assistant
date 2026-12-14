import type {
  ApiProviderId,
  CallModelId,
  DialogModelId,
  EchoCheckModelId,
  Language,
  ModelProviderId,
  ReasoningEffort,
  SttProvider,
} from './types';

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_GOOGLE_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/openai';
export const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';
export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com/v1';
export const DEFAULT_XAI_BASE_URL = 'https://api.x.ai/v1';
export const DEFAULT_QWEN_BASE_URL =
  'https://dashscope-intl.aliyuncs.com/compatible-mode/v1';
export const DEFAULT_MISTRAL_BASE_URL = 'https://api.mistral.ai/v1';
export const DEFAULT_OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_ROUTERAI_BASE_URL = 'https://routerai.ru/api/v1';

export interface ApiProviderPreset {
  id: Exclude<ApiProviderId, 'custom'>;
  label: string;
  baseUrl: string;
  isGateway?: boolean;
}

export const API_PROVIDER_PRESETS: ApiProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: DEFAULT_OPENAI_BASE_URL,
  },
  {
    id: 'google',
    label: 'Google',
    baseUrl: DEFAULT_GOOGLE_BASE_URL,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    baseUrl: DEFAULT_ANTHROPIC_BASE_URL,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
  },
  {
    id: 'xai',
    label: 'xAI',
    baseUrl: DEFAULT_XAI_BASE_URL,
  },
  {
    id: 'qwen',
    label: 'Qwen',
    baseUrl: DEFAULT_QWEN_BASE_URL,
  },
  {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: DEFAULT_MISTRAL_BASE_URL,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: DEFAULT_OPENROUTER_BASE_URL,
    isGateway: true,
  },
  {
    id: 'routerai',
    label: 'RouterAI',
    baseUrl: DEFAULT_ROUTERAI_BASE_URL,
    isGateway: true,
  },
];

export function normalizeBaseUrl(url?: string): string {
  return (url || '').trim().replace(/\/+$/, '');
}

export function detectApiProvider(baseUrl?: string): ApiProviderId {
  const clean = normalizeBaseUrl(baseUrl).toLowerCase();
  if (!clean) {
    return 'openai';
  }
  const matched = API_PROVIDER_PRESETS.find(
    (preset) => preset.baseUrl.toLowerCase() === clean,
  );
  return matched ? matched.id : 'custom';
}

export interface DialogModelMeta {
  id: DialogModelId;
  provider: ModelProviderId;
  providerLabel: string;
  labelRu: string;
  labelEn: string;
  tierRu: string;
  tierEn: string;
}

export const DIALOG_MODELS: DialogModelMeta[] = [
  // OpenAI fresh default set (newest version first, light -> balanced; heaviest excluded)
  {
    id: 'gpt-6.2-luna',
    provider: 'openai',
    providerLabel: 'OpenAI',
    labelRu: 'GPT-6.2 Luna',
    labelEn: 'GPT-6.2 Luna',
    tierRu: 'Быстрая · повседневные задачи',
    tierEn: 'Fast · daily tasks',
  },
  {
    id: 'gpt-6.2-terra',
    provider: 'openai',
    providerLabel: 'OpenAI',
    labelRu: 'GPT-6.2 Terra',
    labelEn: 'GPT-6.2 Terra',
    tierRu: 'Универсальная · высокая точность',
    tierEn: 'All-round · high accuracy',
  },
  {
    id: 'gpt-6-luna',
    provider: 'openai',
    providerLabel: 'OpenAI',
    labelRu: 'GPT-6 Luna',
    labelEn: 'GPT-6 Luna',
    tierRu: 'Быстрая · базовые задачи',
    tierEn: 'Fast · everyday tasks',
  },
  {
    id: 'gpt-6-terra',
    provider: 'openai',
    providerLabel: 'OpenAI',
    labelRu: 'GPT-6 Terra',
    labelEn: 'GPT-6 Terra',
    tierRu: 'Сбалансированная',
    tierEn: 'Balanced',
  },
  // Google fresh default set (newest version first, light -> balanced)
  {
    id: 'gemini-4-argon',
    provider: 'google',
    providerLabel: 'Google',
    labelRu: 'Gemini 4 Argon',
    labelEn: 'Gemini 4 Argon',
    tierRu: 'Быстрая · точный анализ',
    tierEn: 'Fast · crisp reasoning',
  },
  {
    id: 'gemini-4-hydrogen',
    provider: 'google',
    providerLabel: 'Google',
    labelRu: 'Gemini 4 Hydrogen',
    labelEn: 'Gemini 4 Hydrogen',
    tierRu: 'Универсальная · высокая точность',
    tierEn: 'All-round · high accuracy',
  },
  {
    id: 'gemini-4-neon',
    provider: 'google',
    providerLabel: 'Google',
    labelRu: 'Gemini 4 Neon',
    labelEn: 'Gemini 4 Neon',
    tierRu: 'Продвинутая · сложные задачи',
    tierEn: 'Advanced · complex tasks',
  },
  {
    id: 'gemini-3.5-flash',
    provider: 'google',
    providerLabel: 'Google',
    labelRu: 'Gemini 3.5 Flash',
    labelEn: 'Gemini 3.5 Flash',
    tierRu: 'Быстрая · повседневные задачи',
    tierEn: 'Fast · daily tasks',
  },
  // Anthropic fresh default set
  {
    id: 'claude-4.5-haiku',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    labelRu: 'Claude 4.5 Haiku',
    labelEn: 'Claude 4.5 Haiku',
    tierRu: 'Быстрая · повседневные задачи',
    tierEn: 'Fast · daily tasks',
  },
  {
    id: 'claude-4.5-sonnet',
    provider: 'anthropic',
    providerLabel: 'Anthropic',
    labelRu: 'Claude 4.5 Sonnet',
    labelEn: 'Claude 4.5 Sonnet',
    tierRu: 'Универсальная · высокая точность',
    tierEn: 'All-round · high accuracy',
  },
  // DeepSeek fresh default set
  {
    id: 'deepseek-chat',
    provider: 'deepseek',
    providerLabel: 'DeepSeek',
    labelRu: 'DeepSeek Chat',
    labelEn: 'DeepSeek Chat',
    tierRu: 'Быстрая · универсальная',
    tierEn: 'Fast · all-round',
  },
  {
    id: 'deepseek-reasoner',
    provider: 'deepseek',
    providerLabel: 'DeepSeek',
    labelRu: 'DeepSeek Reasoner',
    labelEn: 'DeepSeek Reasoner',
    tierRu: 'Углублённые рассуждения',
    tierEn: 'Deep reasoning',
  },
  // xAI fresh default set
  {
    id: 'grok-4-mini',
    provider: 'xai',
    providerLabel: 'xAI',
    labelRu: 'Grok 4 Mini',
    labelEn: 'Grok 4 Mini',
    tierRu: 'Быстрая · повседневные задачи',
    tierEn: 'Fast · daily tasks',
  },
  {
    id: 'grok-4',
    provider: 'xai',
    providerLabel: 'xAI',
    labelRu: 'Grok 4',
    labelEn: 'Grok 4',
    tierRu: 'Универсальная · сложный анализ',
    tierEn: 'All-round · complex work',
  },
  // Qwen fresh default set
  {
    id: 'qwen3-8b',
    provider: 'qwen',
    providerLabel: 'Qwen',
    labelRu: 'Qwen3 8B',
    labelEn: 'Qwen3 8B',
    tierRu: 'Быстрая · компактная',
    tierEn: 'Fast · compact',
  },
  {
    id: 'qwen3-32b',
    provider: 'qwen',
    providerLabel: 'Qwen',
    labelRu: 'Qwen3 32B',
    labelEn: 'Qwen3 32B',
    tierRu: 'Универсальная · высокая точность',
    tierEn: 'All-round · high accuracy',
  },
  // Mistral fresh default set
  {
    id: 'mistral-small-3.2',
    provider: 'mistral',
    providerLabel: 'Mistral',
    labelRu: 'Mistral Small 3.2',
    labelEn: 'Mistral Small 3.2',
    tierRu: 'Быстрая · повседневные задачи',
    tierEn: 'Fast · daily tasks',
  },
  {
    id: 'mistral-medium-3.1',
    provider: 'mistral',
    providerLabel: 'Mistral',
    labelRu: 'Mistral Medium 3.1',
    labelEn: 'Mistral Medium 3.1',
    tierRu: 'Универсальная · высокая точность',
    tierEn: 'All-round · high accuracy',
  },
];

export interface ReasoningMeta {
  id: ReasoningEffort;
  labelRu: string;
  shortRu: string;
  labelEn: string;
  shortEn: string;
  hintRu?: string;
  hintEn?: string;
  descRu: string;
  descEn: string;
}

export const REASONING_LEVELS: ReasoningMeta[] = [
  {
    id: 'low',
    labelRu: 'Низкий',
    shortRu: 'Низк.',
    labelEn: 'Low',
    shortEn: 'Low',
    descRu: 'Быстрый ответ без глубоких шагов',
    descEn: 'Quick response with minimal thinking',
  },
  {
    id: 'medium',
    labelRu: 'Средний',
    shortRu: 'Сред.',
    labelEn: 'Medium',
    shortEn: 'Med',
    descRu: 'Баланс скорости и качества анализа',
    descEn: 'Balanced speed and analysis depth',
  },
  {
    id: 'high',
    labelRu: 'Высокий',
    shortRu: 'Выс.',
    labelEn: 'High',
    shortEn: 'High',
    descRu: 'Подробное рассуждение и проверка фактов',
    descEn: 'Deep analysis and verification',
  },
  {
    id: 'xhigh',
    labelRu: 'Максимальный',
    shortRu: 'Макс.',
    labelEn: 'Extra high',
    shortEn: 'Max',
    descRu: 'Предельная глубина для сложных задач',
    descEn: 'Maximum reasoning depth',
  },
];

export type ProviderReasoningStyle =
  | 'openai_codex'
  | 'google_thinking'
  | 'anthropic_thinking'
  | 'deepseek_toggle'
  | 'xai_levels'
  | 'qwen_toggle'
  | 'generic_toggle';

export interface ProviderReasoningSpec {
  provider: ModelProviderId;
  supported: boolean;
  uiStyle: ProviderReasoningStyle;
  titleRu: string;
  titleEn: string;
  defaultEffort: ReasoningEffort;
  options: ReasoningMeta[];
}

export const STT_PROVIDERS: Array<{
  id: SttProvider;
  labelRu: string;
  labelEn: string;
  descRu: string;
  descEn: string;
}> = [
  {
    id: 'nemotron',
    labelRu: 'NVIDIA Nemotron',
    labelEn: 'NVIDIA Nemotron',
    descRu: 'По умолчанию · локальная модель распознавания речи',
    descEn: 'Default · local speech recognition model',
  },
  {
    id: 'openai_whisper',
    labelRu: 'OpenAI Whisper',
    labelEn: 'OpenAI Whisper',
    descRu: 'Распознавание через официальный OpenAI Whisper',
    descEn: 'Speech recognition via OpenAI Whisper',
  },
];

export const DEFAULT_CALL_MODEL: CallModelId = 'gemini-4-live';

export const CALL_MODELS: Array<{
  id: CallModelId;
  labelRu: string;
  labelEn: string;
  descRu: string;
  descEn: string;
}> = [
  {
    id: 'gemini-4-live',
    labelRu: 'Gemini 4 Live',
    labelEn: 'Gemini 4 Live',
    descRu: 'По умолчанию · голосовой диалог в реальном времени',
    descEn: 'Default · real-time voice dialogue',
  },
  {
    id: 'gpt-realtime-1.5',
    labelRu: 'GPT Realtime 1.5',
    labelEn: 'GPT Realtime 1.5',
    descRu: 'Голосовой диалог OpenAI в реальном времени',
    descEn: 'OpenAI real-time voice dialogue',
  },
];

export function isCallModelId(val: unknown): val is CallModelId {
  return val === 'gemini-4-live' || val === 'gpt-realtime-1.5';
}

const NON_CHAT_PROVIDER_PATTERN =
  /^(~|black-forest-labs\/|elevenlabs\/|deepgram\/|assemblyai\/|heygen\/|recraft\/|runway\/|meshy\/|tripo3d\/|hyper3d\/|voyageai\/|sentence-transformers\/|intfloat\/|baai\/|canopylabs\/|krea\/|sourceful\/|kwaivgi\/|thenlper\/)/i;

const NON_CHAT_MODEL_PATTERN =
  /(embedding|embed-|rerank|whisper|transcribe|\btts\b|speech|dall-e|moderation|realtime|sora|audio|video|flux|seedream|seedance|seed3d|\bveo-|\blyria|\bchirp|nano-banana|grok-stt|imagine-video|happywan|happyhorse|\bwan-\d|safeguard|orpheus|upscale|-edit$|nemotron|voyage-|mai-voice|trellis-|-asr-|parakeet-|-stt\b|kokoro-|\bcsm-|hunyuan-3d|hy-world|-guard-|-decisions\b|-decision-|-decider-|(?:^|[-_/.:])(astra|fable|deep-research|multi-agent)(?:$|[-_/.:]))/i;

const HEAVY_CHAT_MODEL_PATTERN =
  /(?:^|[-_/.:])(astra|fable|sol|carbon|opus|ultra|heavy|max|large|pro|deep-research|multi-agent)(?:$|[-_/.:])/i;

const LIGHTWEIGHT_MODEL_PATTERN =
  /(?:^|[-_/.])(luna|nano|mini|lite|flash|haiku|micro|small|argon)(?:$|[-_/.])/i;

const EXCLUDE_ECHO_PATTERN =
  /(?:^|[-_/.])(pro|max|heavy|extended|codex|decisions|decision|vision|customtools|preview|multi-agent|omni|4o|\d{4})(?:$|[-_/.])/i;

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  google: 'Google',
  models: 'Google',
  anthropic: 'Anthropic',
  deepseek: 'DeepSeek',
  'x-ai': 'xAI',
  xai: 'xAI',
  qwen: 'Qwen',
  mistralai: 'Mistral',
  'meta-llama': 'Meta',
  meta: 'Meta',
  perplexity: 'Perplexity',
  moonshotai: 'Moonshot',
  cohere: 'Cohere',
  amazon: 'Amazon',
  microsoft: 'Microsoft',
  nvidia: 'NVIDIA',
  yandex: 'Yandex',
  sber: 'Sber',
  'z-ai': 'Z.ai',
  minimax: 'MiniMax',
  tencent: 'Tencent',
  alibaba: 'Alibaba',
  baidu: 'Baidu',
  stepfun: 'StepFun',
  xiaomi: 'Xiaomi',
};

const PROVIDER_SORT_PRIORITY: Record<string, number> = {
  OpenAI: 1,
  Google: 2,
  Anthropic: 3,
  DeepSeek: 4,
  xAI: 5,
  Qwen: 6,
  Mistral: 7,
  Meta: 8,
  Perplexity: 9,
  Yandex: 10,
  Sber: 11,
};

export function isValidModelId(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.trim().length <= 160;
}

export function isDialogModelId(val: unknown): val is DialogModelId {
  return isValidModelId(val);
}

export function isEchoCheckModelId(val: unknown): val is EchoCheckModelId {
  return isValidModelId(val);
}

export function isReasoningEffort(val: unknown): val is ReasoningEffort {
  return (
    val === 'off' ||
    val === 'low' ||
    val === 'medium' ||
    val === 'high' ||
    val === 'xhigh'
  );
}

export function isChatCapableModelId(rawId: string): boolean {
  const clean = (rawId || '').trim();
  if (!clean) return false;
  if (NON_CHAT_PROVIDER_PATTERN.test(clean)) return false;
  if (NON_CHAT_MODEL_PATTERN.test(clean)) return false;
  return true;
}

export function detectModelProvider(
  modelId?: string,
  baseUrl?: string,
): ModelProviderId {
  const raw = (modelId || '').trim().toLowerCase();
  if (raw.includes('/')) {
    const prefix = raw.split('/')[0];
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
  if (/^(mistral|ministral|mixtral|magistral|codestral|pixtral|devstral)/.test(raw)) {
    return 'mistral';
  }

  const apiProvider = detectApiProvider(baseUrl);
  if (
    apiProvider === 'openai' ||
    apiProvider === 'google' ||
    apiProvider === 'anthropic' ||
    apiProvider === 'deepseek' ||
    apiProvider === 'xai' ||
    apiProvider === 'qwen' ||
    apiProvider === 'mistral'
  ) {
    return apiProvider;
  }
  return 'other';
}

export function getProviderDisplayName(rawId: string, fallbackBaseUrl?: string): string {
  const clean = (rawId || '').trim();
  if (clean.includes('/')) {
    const prefix = clean.split('/')[0].toLowerCase();
    if (PROVIDER_DISPLAY_NAMES[prefix]) return PROVIDER_DISPLAY_NAMES[prefix];
    return prefix
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  const detected = detectModelProvider(clean, fallbackBaseUrl);
  if (detected === 'openai') return 'OpenAI';
  if (detected === 'google') return 'Google';
  if (detected === 'anthropic') return 'Anthropic';
  if (detected === 'deepseek') return 'DeepSeek';
  if (detected === 'xai') return 'xAI';
  if (detected === 'qwen') return 'Qwen';
  if (detected === 'mistral') return 'Mistral';
  return 'Other';
}

export function matchDefaultModelId(rawId: string): string | null {
  const trimmed = (rawId || '').trim().toLowerCase();
  if (!trimmed) return null;

  const slashIdx = trimmed.lastIndexOf('/');
  let prefix = '';
  let bare = trimmed;
  if (slashIdx >= 0) {
    prefix = trimmed.slice(0, slashIdx);
    bare = trimmed.slice(slashIdx + 1);
  }

  let allowedProvider: ModelProviderId | null = null;
  if (prefix) {
    if (prefix === 'openai') {
      allowedProvider = 'openai';
    } else if (prefix === 'google' || prefix === 'models') {
      allowedProvider = 'google';
    } else if (prefix === 'anthropic') {
      allowedProvider = 'anthropic';
    } else if (prefix === 'deepseek') {
      allowedProvider = 'deepseek';
    } else if (prefix === 'x-ai' || prefix === 'xai') {
      allowedProvider = 'xai';
    } else if (prefix === 'qwen') {
      allowedProvider = 'qwen';
    } else if (prefix === 'mistralai' || prefix === 'mistral') {
      allowedProvider = 'mistral';
    } else {
      return null;
    }
  }

  const found = DIALOG_MODELS.find((m) => {
    if (allowedProvider && m.provider !== allowedProvider) return false;
    return m.id.toLowerCase() === bare;
  });

  return found ? found.id : null;
}

const TOKEN_FORMAT_MAP: Record<string, string> = {
  gpt: 'GPT',
  oss: 'OSS',
  ai: 'AI',
  it: 'IT',
  vl: 'VL',
  r1: 'R1',
  v1: 'V1',
  v2: 'V2',
  v3: 'V3',
  v4: 'V4',
  v5: 'V5',
  deepseek: 'DeepSeek',
  qwen: 'Qwen',
  qwq: 'QwQ',
  chatgpt: 'ChatGPT',
  glm: 'GLM',
  kimi: 'Kimi',
  yi: 'Yi',
};

function formatDynamicModelName(rawId: string): string {
  const trimmed = (rawId || '').trim();
  if (!trimmed) return '';
  const bare = trimmed.includes('/') ? trimmed.slice(trimmed.lastIndexOf('/') + 1) : trimmed;

  // Preserve hyphen in "gpt-6.1" -> "GPT-6.1"
  const parts = bare.split(/[-_]+/).filter(Boolean);
  const formatted: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const lower = p.toLowerCase();
    if (lower === 'gpt' && i + 1 < parts.length && /^\d/.test(parts[i + 1])) {
      formatted.push(`GPT-${parts[i + 1]}`);
      i++;
      continue;
    }
    if (TOKEN_FORMAT_MAP[lower]) {
      formatted.push(TOKEN_FORMAT_MAP[lower]);
    } else if (/^\d/.test(p)) {
      formatted.push(p);
    } else {
      formatted.push(p.charAt(0).toUpperCase() + p.slice(1));
    }
  }
  return formatted.join(' ');
}

export function buildDialogModelMeta(
  rawId: string,
  baseUrl?: string,
): DialogModelMeta {
  const canonical = matchDefaultModelId(rawId);
  if (canonical) {
    const known = DIALOG_MODELS.find((m) => m.id === canonical);
    if (known) {
      return {
        ...known,
        id: rawId,
      };
    }
  }
  const provider = detectModelProvider(rawId, baseUrl);
  const providerLabel = getProviderDisplayName(rawId, baseUrl);
  const label = formatDynamicModelName(rawId);
  const bare = rawId.includes('/') ? rawId.slice(rawId.lastIndexOf('/') + 1) : rawId;
  return {
    id: rawId,
    provider,
    providerLabel,
    labelRu: label,
    labelEn: label,
    tierRu: bare,
    tierEn: bare,
  };
}

/**
 * Returns ALL chat-capable dialog models for the active provider or gateway
 * without restricting to a hardcoded whitelist.
 */
export function getAvailableDialogModels(
  baseUrl?: string,
  gatewayRawModels?: string[],
): DialogModelMeta[] {
  const cleanedRaw = Array.isArray(gatewayRawModels)
    ? Array.from(new Set(gatewayRawModels.map((m) => m.trim()).filter(isChatCapableModelId)))
    : [];

  if (cleanedRaw.length > 0) {
    const list = cleanedRaw.map((id) => buildDialogModelMeta(id, baseUrl));
    return sortDialogModels(filterFreshModels(list));
  }

  return sortDialogModels(filterFreshModels(DIALOG_MODELS));
}

interface ModelRecencyKey {
  version: number;
  fullDate: number;
  shortDate: number;
  familyRank: number;
  tierRank: number;
  paramSize: number;
}

function extractModelRecencyKey(meta: DialogModelMeta): ModelRecencyKey {
  const raw = (meta.id || '').trim().toLowerCase();
  const bare = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  const withoutTag = bare.split(':')[0];

  // 1. Extract explicit release dates
  let fullDate = 0;
  let shortDate = 0;
  let cleaned = withoutTag;

  // YYYY-MM-DD (e.g. 2024-11-20)
  const isoDateMatch = cleaned.match(/(?:^|[-_])(20[2-3]\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[-_])/);
  if (isoDateMatch) {
    fullDate =
      Number(isoDateMatch[1]) * 10000 +
      Number(isoDateMatch[2]) * 100 +
      Number(isoDateMatch[3]);
    cleaned = cleaned.replace(isoDateMatch[0], '-');
  }

  // YYYYMMDD (e.g. 20260420)
  if (!fullDate) {
    const compactFullMatch = cleaned.match(/(?:^|[-_])(20[2-3]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:$|[-_])/);
    if (compactFullMatch) {
      fullDate =
        Number(compactFullMatch[1]) * 10000 +
        Number(compactFullMatch[2]) * 100 +
        Number(compactFullMatch[3]);
      cleaned = cleaned.replace(compactFullMatch[0], '-');
    }
  }

  // YYMM (e.g. 2603, 2512, 2507)
  if (!fullDate) {
    const yymmMatch = cleaned.match(/(?:^|[-_])(2[3-9])(0[1-9]|1[0-2])(?:$|[-_])/);
    if (yymmMatch) {
      fullDate = (2000 + Number(yymmMatch[1])) * 10000 + Number(yymmMatch[2]) * 100;
      cleaned = cleaned.replace(yymmMatch[0], '-');
    }
  }

  // MM-DD (e.g. 02-23)
  const mmDashDdMatch = cleaned.match(/(?:^|[-_])(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[-_])/);
  if (mmDashDdMatch) {
    shortDate = Number(mmDashDdMatch[1]) * 100 + Number(mmDashDdMatch[2]);
    cleaned = cleaned.replace(mmDashDdMatch[0], '-');
  }

  // MMDD (e.g. 1017, 0813, 0528, 0902)
  if (!shortDate) {
    const mmddMatch = cleaned.match(/(?:^|[-_])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:$|[-_])/);
    if (mmddMatch) {
      shortDate = Number(mmddMatch[1]) * 100 + Number(mmddMatch[2]);
      cleaned = cleaned.replace(mmddMatch[0], '-');
    }
  }

  // 2. Extract parameter size (e.g. 2.4t, 397b, 120b, 27b) and strip sizes/context from version parsing
  let paramSize = 0;
  const sizeMatches = Array.from(cleaned.matchAll(/(?:^|[-_])(\d+(?:\.\d+)?)([bt])(?:$|[-_])/g));
  for (const m of sizeMatches) {
    const val = parseFloat(m[1]);
    const mult = m[2] === 't' ? 1000 : 1;
    if (val * mult > paramSize) paramSize = val * mult;
  }
  const forVersion = cleaned
    .replace(/(?:^|[-_])a?\d+(?:\.\d+)?[btk](?=$|[-_])/g, '-')
    .replace(/[-_]+/g, '-')
    .replace(/^-|-$/g, '');

  // 3. Extract primary generation / version number (float so 4.7 > 4.20, 6.2 > 6.1 > 6.0)
  let version = 0;
  const decimalMatch = forVersion.match(/(?:^|[-_a-z])(\d{1,2}\.\d{1,2})(?=$|[-_a-z])/);
  if (decimalMatch) {
    version = parseFloat(decimalMatch[1]);
  } else {
    // Dashed major-minor (e.g. mistral-large-4-0, mistral-medium-3-5, solar-mini-4-5)
    const dashedMatch = forVersion.match(/(?:^|[-_])(\d{1,2})-(\d)(?=$|[-_])/);
    if (dashedMatch) {
      version = parseFloat(`${dashedMatch[1]}.${dashedMatch[2]}`);
    } else if (/(?:^|[-_])4o(?=$|[-_])/.test(forVersion)) {
      version = 4.0;
    } else {
      const intMatch = forVersion.match(/(?:^|[-_a-z])(\d{1,2})(?=$|[-_a-z])/);
      if (intMatch) {
        const parsed = parseInt(intMatch[1], 10);
        if (parsed > 0 && parsed <= 30) {
          version = parsed;
        }
      }
    }
  }

  // 4. Family preference tiebreaker within the same version (e.g. Gemini > Gemma)
  let familyRank = 0;
  if (meta.provider === 'google') {
    if (bare.startsWith('gemini-') && !bare.includes('decision') && !bare.includes('omni')) {
      familyRank = 3;
    } else if (bare.startsWith('gemini-')) {
      familyRank = 2;
    } else if (bare.startsWith('gemma-')) {
      familyRank = 1;
    }
  } else if (meta.provider === 'openai') {
    if (/^gpt-\d/.test(bare)) familyRank = 3;
    else if (bare.includes('latest')) familyRank = 2;
    else familyRank = 1;
  }

  // 5. Tier tiebreaker within the exact same version (lightweight -> heavyweight ascending)
  let tierRank = 50;
  if (/(?:^|[-_])(nano|micro|mini|lite|small|edge)(?:$|[-_])/.test(withoutTag)) tierRank = 20;
  else if (/(?:^|[-_])(flash|luna|argon|haiku|turbo|fast|air)(?:$|[-_])/.test(withoutTag)) tierRank = 35;
  else if (/(?:^|[-_])(fable|medium|scout|coder)(?:$|[-_])/.test(withoutTag)) tierRank = 55;
  else if (/(?:^|[-_])(terra|hydrogen|plus|codex|reasoning|deep-research)(?:$|[-_])/.test(withoutTag)) tierRank = 65;
  else if (/(?:^|[-_])(neon|sonnet|large|super|maverick)(?:$|[-_])/.test(withoutTag)) tierRank = 75;
  else if (/(?:^|[-_])(sol)(?:$|[-_])/.test(withoutTag)) tierRank = 85;
  else if (/(?:^|[-_])(ultra|max|carbon|opus|prime)(?:$|[-_])/.test(withoutTag)) tierRank = 90;
  else if (/(?:^|[-_])pro(?:$|[-_])/.test(withoutTag)) tierRank = 70;

  // Place "-pro" variants right after their non-pro sibling (e.g. gpt-6.2-sol -> gpt-6.2-sol-pro)
  if (/(?:^|[-_])pro(?:$|[-_])/.test(withoutTag)) {
    tierRank += 4;
  }
  // Place preview/exp/exacto/extended/multi-agent variants right after the stable sibling of the same tier
  if (/(?:^|[-_:])(preview|exp|experimental|exacto|extended|customtools|multi-agent)(?:$|[-_:])/.test(bare)) {
    tierRank += 2;
  }

  return {
    version,
    fullDate,
    shortDate,
    familyRank,
    tierRank,
    paramSize,
  };
}

/**
 * Keeps only relatively fresh models per provider group:
 * - Drops explicitly old dated releases (prior to Q4 2025)
 * - Within each provider, keeps the newest generation window (within 0.5 version of the provider's latest)
 * - Keeps fresh date-only releases (>= Dec 2025) alongside versioned releases
 */
function filterFreshModels(models: DialogModelMeta[]): DialogModelMeta[] {
  if (models.length === 0) return [];
  const keys = new Map<string, ModelRecencyKey>();
  const maxVersionByProvider = new Map<string, number>();

  for (const m of models) {
    const key = extractModelRecencyKey(m);
    keys.set(m.id, key);
    const prev = maxVersionByProvider.get(m.providerLabel) ?? 0;
    if (key.version > prev) {
      maxVersionByProvider.set(m.providerLabel, key.version);
    }
  }

  const FRESH_DATE_FLOOR = 20251000;
  const FRESH_DATE_ONLY_FLOOR = 20251200;
  const VERSION_WINDOW = 0.55;

  const grouped = new Map<string, DialogModelMeta[]>();
  for (const m of models) {
    const arr = grouped.get(m.providerLabel);
    if (arr) arr.push(m);
    else grouped.set(m.providerLabel, [m]);
  }

  const result: DialogModelMeta[] = [];
  for (const [providerLabel, group] of grouped.entries()) {
    const maxVer = maxVersionByProvider.get(providerLabel) ?? 0;
    const freshOnly = group.filter((m) => {
      const k = keys.get(m.id)!;
      if (k.fullDate > 0 && k.fullDate < FRESH_DATE_FLOOR) {
        return false;
      }
      if (maxVer >= 2) {
        if (k.version > 0) {
          return maxVer - k.version <= VERSION_WINDOW;
        }
        return k.fullDate >= FRESH_DATE_ONLY_FLOOR;
      }
      if (maxVer > 0) {
        if (k.version > 0) {
          return maxVer - k.version <= VERSION_WINDOW;
        }
        return k.fullDate >= FRESH_DATE_ONLY_FLOOR;
      }
      return true;
    });

    const withoutHeavy = freshOnly.filter((m) => !HEAVY_CHAT_MODEL_PATTERN.test(m.id));
    if (withoutHeavy.length > 0) {
      result.push(...withoutHeavy);
    } else if (freshOnly.length > 0) {
      result.push(...freshOnly);
    } else if (group.length > 0) {
      // Fallback: if all models in a small provider had old dates, keep the single newest non-heavy one
      const nonHeavyGroup = group.filter((m) => !HEAVY_CHAT_MODEL_PATTERN.test(m.id));
      const newest = sortDialogModels(nonHeavyGroup.length > 0 ? nonHeavyGroup : group)[0];
      if (newest) result.push(newest);
    }
  }

  return result;
}

function sortDialogModels(models: DialogModelMeta[]): DialogModelMeta[] {
  const keys = new Map<string, ModelRecencyKey>();
  for (const m of models) {
    keys.set(m.id, extractModelRecencyKey(m));
  }
  return [...models].sort((a, b) => {
    const pa = PROVIDER_SORT_PRIORITY[a.providerLabel] ?? 50;
    const pb = PROVIDER_SORT_PRIORITY[b.providerLabel] ?? 50;
    if (pa !== pb) return pa - pb;
    if (a.providerLabel !== b.providerLabel) {
      return a.providerLabel.localeCompare(b.providerLabel);
    }

    const ka = keys.get(a.id)!;
    const kb = keys.get(b.id)!;

    // 1. Primary version descending (newest generation on top)
    if (ka.version !== kb.version) return kb.version - ka.version;

    // 2. For date-only models (no version number), newest date comes first
    if (ka.version === 0 && ka.fullDate !== kb.fullDate) {
      return kb.fullDate - ka.fullDate;
    }

    // 3. Family preference (e.g. Gemini 4 above Gemma 4)
    if (ka.familyRank !== kb.familyRank) return kb.familyRank - ka.familyRank;

    // 4. Secondary sort: capability/power ascending (lightweight -> heavyweight)
    if (ka.tierRank !== kb.tierRank) return ka.tierRank - kb.tierRank;

    // 5. Parameter size ascending within same tier (smaller -> larger)
    if (ka.paramSize !== kb.paramSize) {
      if (ka.paramSize === 0) return -1;
      if (kb.paramSize === 0) return 1;
      return ka.paramSize - kb.paramSize;
    }

    // 6. Newer snapshot date first when version, tier, and size are equal
    if (ka.fullDate !== kb.fullDate) return kb.fullDate - ka.fullDate;
    if (ka.shortDate !== kb.shortDate) return kb.shortDate - ka.shortDate;

    return a.labelEn.localeCompare(b.labelEn);
  });
}

/**
 * Returns ONLY the selected provider's lightweight fresh models for token echo verification
 * (or lightweight fresh gateway models when a multi-provider gateway / custom URL is selected).
 */
export function getEchoCheckModels(
  baseUrl?: string,
  availableModelIds?: string[],
): DialogModelMeta[] {
  const apiProvider = detectApiProvider(baseUrl);
  const preset = API_PROVIDER_PRESETS.find((p) => p.id === apiProvider);
  const isMultiProviderGateway = apiProvider === 'custom' || Boolean(preset?.isGateway);

  const cleanedRaw = Array.isArray(availableModelIds)
    ? Array.from(new Set(availableModelIds.map((m) => m.trim()).filter(isChatCapableModelId)))
    : [];
  const freshRawMetas = filterFreshModels(
    cleanedRaw.map((id) => buildDialogModelMeta(id, baseUrl)),
  );

  // Direct single-provider endpoints: strictly return ONLY models belonging to that provider
  if (!isMultiProviderGateway) {
    const providerDefaults = DIALOG_MODELS.filter((m) => m.provider === apiProvider);
    const lightDefaults = providerDefaults.filter((m) =>
      LIGHTWEIGHT_MODEL_PATTERN.test(m.id),
    );
    const baseDefaults = lightDefaults.length > 0 ? lightDefaults : providerDefaults.slice(0, 2);

    const providerDiscovered = freshRawMetas.filter((m) => m.provider === apiProvider);
    const discoveredLight = providerDiscovered.filter(
      (m) =>
        LIGHTWEIGHT_MODEL_PATTERN.test(m.id) &&
        !EXCLUDE_ECHO_PATTERN.test(m.id) &&
        !HEAVY_CHAT_MODEL_PATTERN.test(m.id),
    );

    if (discoveredLight.length > 0) {
      const merged = new Map<string, DialogModelMeta>();
      for (const m of discoveredLight) {
        merged.set(m.id.toLowerCase(), m);
      }
      for (const def of baseDefaults) {
        const hasCanonical = discoveredLight.some(
          (m) => (matchDefaultModelId(m.id) || m.id).toLowerCase() === def.id.toLowerCase(),
        );
        if (!hasCanonical) merged.set(def.id.toLowerCase(), def);
      }
      return sortDialogModels(Array.from(merged.values()));
    }

    if (providerDiscovered.length > 0 && baseDefaults.length === 0) {
      return sortDialogModels(providerDiscovered).slice(0, 6);
    }

    return sortDialogModels(baseDefaults);
  }

  // Multi-provider gateways (OpenRouter / RouterAI / Custom URL): suggest lightweight fresh gateway models
  if (freshRawMetas.length > 0) {
    const lightweight = freshRawMetas.filter(
      (m) =>
        LIGHTWEIGHT_MODEL_PATTERN.test(m.id) &&
        !EXCLUDE_ECHO_PATTERN.test(m.id) &&
        !HEAVY_CHAT_MODEL_PATTERN.test(m.id),
    );
    if (lightweight.length > 0) {
      const metas = sortDialogModels(lightweight);
      const perProviderCount = new Map<string, number>();
      const picked: DialogModelMeta[] = [];
      for (const m of metas) {
        const cap =
          m.providerLabel === 'OpenAI' || m.providerLabel === 'Google' ? 5 : 2;
        const cur = perProviderCount.get(m.providerLabel) || 0;
        if (cur >= cap) continue;
        perProviderCount.set(m.providerLabel, cur + 1);
        picked.push(m);
        if (picked.length >= 20) break;
      }
      if (picked.length > 0) return picked;
    }
    return sortDialogModels(freshRawMetas).slice(0, 12);
  }

  return sortDialogModels(
    DIALOG_MODELS.filter(
      (m) =>
        m.id === 'gpt-6.2-luna' ||
        m.id === 'gpt-6-luna' ||
        m.id === 'gemini-4-argon' ||
        m.id === 'gemini-3.5-flash' ||
        m.id === 'claude-4.5-haiku' ||
        m.id === 'deepseek-chat' ||
        m.id === 'grok-4-mini' ||
        m.id === 'qwen3-8b' ||
        m.id === 'mistral-small-3.2',
    ),
  );
}

/**
 * Returns the default model for token echo check — prefers OpenAI Luna by default,
 * or the matching provider's lightest fresh model when a specific non-OpenAI direct provider is selected.
 */
export function getDefaultEchoCheckModelId(
  baseUrl?: string,
  availableModelIds?: string[],
): EchoCheckModelId {
  const options = getEchoCheckModels(baseUrl, availableModelIds);
  const exactOpenAiLuna = options.find(
    (m) =>
      m.provider === 'openai' &&
      /(?:^|\/)gpt-6(?:\.\d+)?-luna$/i.test(m.id),
  );
  if (exactOpenAiLuna) return exactOpenAiLuna.id;
  const anyOpenAiLuna = options.find(
    (m) =>
      m.provider === 'openai' &&
      /(?:^|[-_/.])luna(?:$|[-_/.])/i.test(m.id),
  );
  if (anyOpenAiLuna) return anyOpenAiLuna.id;
  return options[0]?.id || 'gpt-6.2-luna';
}

/**
 * Returns provider-native reasoning/thinking controls for the selected chat model.
 * OpenAI keeps the exact existing Codex slider style; Google, Anthropic, DeepSeek,
 * xAI, and Qwen each expose their native reasoning controls; non-reasoning models hide it.
 */
export function getModelReasoningSpec(
  modelId: string,
  baseUrl?: string,
): ProviderReasoningSpec {
  const raw = (modelId || '').trim().toLowerCase();
  const bare = raw.includes('/') ? raw.slice(raw.lastIndexOf('/') + 1) : raw;
  const provider = detectModelProvider(modelId, baseUrl);

  if (provider === 'openai') {
    const isLegacyNonReasoning =
      /^(gpt-3\.5|gpt-4o|gpt-4\.1|gpt-chat-latest)/.test(bare);
    if (isLegacyNonReasoning) {
      return {
        provider: 'openai',
        supported: false,
        uiStyle: 'openai_codex',
        titleRu: 'Глубина рассуждений',
        titleEn: 'Reasoning depth',
        defaultEffort: 'off',
        options: [],
      };
    }
    return {
      provider: 'openai',
      supported: true,
      uiStyle: 'openai_codex',
      titleRu: 'Глубина рассуждений',
      titleEn: 'Reasoning depth',
      defaultEffort: 'medium',
      options: REASONING_LEVELS,
    };
  }

  if (provider === 'google') {
    const nonThinking = /^(gemma|gemini-decision)/.test(bare);
    if (nonThinking) {
      return {
        provider: 'google',
        supported: false,
        uiStyle: 'google_thinking',
        titleRu: 'Мышление Gemini',
        titleEn: 'Gemini thinking',
        defaultEffort: 'off',
        options: [],
      };
    }
    return {
      provider: 'google',
      supported: true,
      uiStyle: 'google_thinking',
      titleRu: 'Мышление Gemini',
      titleEn: 'Gemini thinking',
      defaultEffort: 'medium',
      options: [
        {
          id: 'off',
          labelRu: 'Выкл.',
          shortRu: 'Выкл.',
          labelEn: 'Off',
          shortEn: 'Off',
          hintRu: '0 ток.',
          hintEn: '0 tok',
          descRu: 'Прямой ответ без внутреннего мышления',
          descEn: 'Direct answer with thinking disabled',
        },
        {
          id: 'low',
          labelRu: 'Минимальный',
          shortRu: 'Мин.',
          labelEn: 'Minimal',
          shortEn: 'Min',
          hintRu: '~1K ток.',
          hintEn: '~1K tok',
          descRu: 'Лёгкое мышление для простых задач',
          descEn: 'Light thinking budget for quick tasks',
        },
        {
          id: 'medium',
          labelRu: 'Динамический',
          shortRu: 'Динам.',
          labelEn: 'Dynamic',
          shortEn: 'Auto',
          hintRu: 'Авто',
          hintEn: 'Auto',
          descRu: 'Модель сама подбирает глубину мышления',
          descEn: 'Gemini dynamically scales thinking depth',
        },
        {
          id: 'high',
          labelRu: 'Глубокий',
          shortRu: 'Глуб.',
          labelEn: 'Deep',
          shortEn: 'Deep',
          hintRu: '~8K+ ток.',
          hintEn: '~8K+ tok',
          descRu: 'Максимальный бюджет мышления для сложного анализа',
          descEn: 'Deep thinking budget for complex reasoning',
        },
      ],
    };
  }

  if (provider === 'anthropic') {
    return {
      provider: 'anthropic',
      supported: true,
      uiStyle: 'anthropic_thinking',
      titleRu: 'Extended Thinking',
      titleEn: 'Extended Thinking',
      defaultEffort: 'medium',
      options: [
        {
          id: 'off',
          labelRu: 'Выкл.',
          shortRu: 'Выкл.',
          labelEn: 'Off',
          shortEn: 'Off',
          descRu: 'Стандартный режим Claude без расширенного мышления',
          descEn: 'Standard Claude response without extended thinking',
        },
        {
          id: 'low',
          labelRu: '2K ток.',
          shortRu: '2K',
          labelEn: '2K tok',
          shortEn: '2K',
          hintRu: 'Быстро',
          hintEn: 'Fast',
          descRu: 'Короткий бюджет Extended Thinking (~2 000 токенов)',
          descEn: 'Compact Extended Thinking budget (~2,000 tokens)',
        },
        {
          id: 'medium',
          labelRu: '8K ток.',
          shortRu: '8K',
          labelEn: '8K tok',
          shortEn: '8K',
          hintRu: 'Баланс',
          hintEn: 'Balanced',
          descRu: 'Сбалансированный бюджет Extended Thinking (~8 000 токенов)',
          descEn: 'Balanced Extended Thinking budget (~8,000 tokens)',
        },
        {
          id: 'high',
          labelRu: '16K ток.',
          shortRu: '16K',
          labelEn: '16K tok',
          shortEn: '16K',
          hintRu: 'Глубоко',
          hintEn: 'Deep',
          descRu: 'Расширенный анализ для сложных задач (~16 000 токенов)',
          descEn: 'Extended analysis for complex problems (~16,000 tokens)',
        },
        {
          id: 'xhigh',
          labelRu: '32K ток.',
          shortRu: '32K',
          labelEn: '32K tok',
          shortEn: '32K',
          hintRu: 'Макс.',
          hintEn: 'Max',
          descRu: 'Максимальный бюджет Extended Thinking (~32 000 токенов)',
          descEn: 'Maximum Extended Thinking budget (~32,000 tokens)',
        },
      ],
    };
  }

  if (provider === 'deepseek') {
    const isAlwaysR1 = /(^|-)r1($|-)/.test(bare);
    return {
      provider: 'deepseek',
      supported: true,
      uiStyle: 'deepseek_toggle',
      titleRu: 'DeepThink (DeepSeek)',
      titleEn: 'DeepThink (DeepSeek)',
      defaultEffort: 'high',
      options: isAlwaysR1
        ? [
            {
              id: 'high',
              labelRu: 'DeepThink Вкл.',
              shortRu: 'Вкл.',
              labelEn: 'DeepThink On',
              shortEn: 'On',
              descRu: 'Модель DeepSeek R1 всегда использует пошаговое рассуждение',
              descEn: 'DeepSeek R1 always runs step-by-step reasoning',
            },
          ]
        : [
            {
              id: 'off',
              labelRu: 'DeepThink Выкл.',
              shortRu: 'Выкл.',
              labelEn: 'DeepThink Off',
              shortEn: 'Off',
              descRu: 'Быстрый ответ без цепочки рассуждений',
              descEn: 'Direct response without reasoning trace',
            },
            {
              id: 'high',
              labelRu: 'DeepThink Вкл.',
              shortRu: 'Вкл.',
              labelEn: 'DeepThink On',
              shortEn: 'On',
              descRu: 'Включить режим пошаговых рассуждений DeepThink',
              descEn: 'Enable step-by-step DeepThink reasoning mode',
            },
          ],
    };
  }

  if (provider === 'xai') {
    return {
      provider: 'xai',
      supported: true,
      uiStyle: 'xai_levels',
      titleRu: 'Grok Think',
      titleEn: 'Grok Think',
      defaultEffort: 'low',
      options: [
        {
          id: 'off',
          labelRu: 'Выкл.',
          shortRu: 'Выкл.',
          labelEn: 'Off',
          shortEn: 'Off',
          descRu: 'Мгновенный ответ без режима Think',
          descEn: 'Instant answer without Think mode',
        },
        {
          id: 'low',
          labelRu: 'Низкий',
          shortRu: 'Низк.',
          labelEn: 'Low',
          shortEn: 'Low',
          descRu: 'Краткое размышление перед ответом',
          descEn: 'Brief reasoning before answering',
        },
        {
          id: 'high',
          labelRu: 'Высокий',
          shortRu: 'Выс.',
          labelEn: 'High',
          shortEn: 'High',
          descRu: 'Глубокий многошаговый анализ Grok Think',
          descEn: 'Deep multi-step Grok Think analysis',
        },
      ],
    };
  }

  if (provider === 'qwen') {
    const supportsThinking = /(qwen3|qwq|thinking|qwen-3|qwen3\.)/.test(bare);
    if (!supportsThinking) {
      return {
        provider: 'qwen',
        supported: false,
        uiStyle: 'qwen_toggle',
        titleRu: 'Qwen Thinking',
        titleEn: 'Qwen Thinking',
        defaultEffort: 'off',
        options: [],
      };
    }
    return {
      provider: 'qwen',
      supported: true,
      uiStyle: 'qwen_toggle',
      titleRu: 'Qwen Thinking',
      titleEn: 'Qwen Thinking',
      defaultEffort: 'high',
      options: [
        {
          id: 'off',
          labelRu: 'Thinking Выкл.',
          shortRu: 'Выкл.',
          labelEn: 'Thinking Off',
          shortEn: 'Off',
          descRu: 'Обычный быстрый ответ без скрытых рассуждений',
          descEn: 'Fast response without thinking tokens',
        },
        {
          id: 'high',
          labelRu: 'Thinking Вкл.',
          shortRu: 'Вкл.',
          labelEn: 'Thinking On',
          shortEn: 'On',
          descRu: 'Включить режим рассуждений Qwen Thinking',
          descEn: 'Enable Qwen Thinking mode',
        },
      ],
    };
  }

  if (/(reason|think|magistral|\br1\b)/.test(bare)) {
    return {
      provider: 'other',
      supported: true,
      uiStyle: 'generic_toggle',
      titleRu: 'Режим рассуждений',
      titleEn: 'Reasoning mode',
      defaultEffort: 'high',
      options: [
        {
          id: 'off',
          labelRu: 'Выкл.',
          shortRu: 'Выкл.',
          labelEn: 'Off',
          shortEn: 'Off',
          descRu: 'Стандартный ответ без рассуждений',
          descEn: 'Standard answer without reasoning',
        },
        {
          id: 'high',
          labelRu: 'Вкл.',
          shortRu: 'Вкл.',
          labelEn: 'On',
          shortEn: 'On',
          descRu: 'Включить режим рассуждений модели',
          descEn: 'Enable model reasoning mode',
        },
      ],
    };
  }

  return {
    provider: 'other',
    supported: false,
    uiStyle: 'generic_toggle',
    titleRu: 'Рассуждения',
    titleEn: 'Reasoning',
    defaultEffort: 'off',
    options: [],
  };
}

export function normalizeReasoningForModel(
  effort: ReasoningEffort,
  modelId: string,
  baseUrl?: string,
): ReasoningEffort {
  const spec = getModelReasoningSpec(modelId, baseUrl);
  if (!spec.supported || spec.options.length === 0) return 'off';
  if (spec.options.some((o) => o.id === effort)) return effort;
  // Map closest level if switching providers
  if (effort === 'xhigh' && spec.options.some((o) => o.id === 'high')) return 'high';
  if (effort === 'medium' && spec.options.some((o) => o.id === 'high')) return 'high';
  return spec.defaultEffort;
}

/**
 * Maps a requested model ID (canonical or wire ID) to the exact wire ID
 * expected by the active gateway.
 */
export function resolveGatewayModelId(
  requested: string,
  gatewayRawModels?: string[],
): string {
  const clean = requested.trim();
  if (!gatewayRawModels || gatewayRawModels.length === 0) return clean;
  if (gatewayRawModels.includes(clean)) return clean;

  const exactCanonical = matchDefaultModelId(clean);
  if (exactCanonical) {
    const matchedWire = gatewayRawModels.find(
      (raw) => matchDefaultModelId(raw) === exactCanonical,
    );
    if (matchedWire) return matchedWire;
  }

  const lower = clean.toLowerCase();
  const suffixMatch = gatewayRawModels.find((m) =>
    m.toLowerCase().endsWith(`/${lower}`),
  );
  if (suffixMatch) return suffixMatch;

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = norm(clean);
  const normMatch = gatewayRawModels.find((m) => norm(m) === target);
  return normMatch || clean;
}

export function getDialogModelLabel(id: string, language: Language = 'ru'): string {
  const canonical = matchDefaultModelId(id);
  if (canonical) {
    const found = DIALOG_MODELS.find((m) => m.id === canonical);
    if (found) return language === 'en' ? found.labelEn : found.labelRu;
  }
  return formatDynamicModelName(id) || id;
}

export function getReasoningLabel(
  id: ReasoningEffort,
  language: Language = 'ru',
  modelId?: string,
  baseUrl?: string,
): string {
  if (modelId) {
    const spec = getModelReasoningSpec(modelId, baseUrl);
    if (spec.supported) {
      const opt = spec.options.find((o) => o.id === id);
      if (opt) {
        return language === 'en' ? opt.labelEn : opt.labelRu;
      }
    }
  }
  if (id === 'off') return language === 'en' ? 'Off' : 'Выкл.';
  const found = REASONING_LEVELS.find((r) => r.id === id);
  if (!found) return id;
  return language === 'en' ? found.labelEn : found.labelRu;
}
