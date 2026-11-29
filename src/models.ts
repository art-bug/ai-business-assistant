import type {
  DialogModelId,
  EchoCheckModelId,
  Language,
  ReasoningEffort,
  SttProvider,
} from './types';

export interface DialogModelMeta {
  id: DialogModelId;
  labelRu: string;
  labelEn: string;
  tierRu: string;
  tierEn: string;
}

export const DIALOG_MODELS: DialogModelMeta[] = [
  {
    id: 'gpt-6-luna',
    labelRu: 'GPT-6 Luna',
    labelEn: 'GPT-6 Luna',
    tierRu: 'Быстрая · базовые задачи',
    tierEn: 'Fast · everyday tasks',
  },
  {
    id: 'gpt-6-terra',
    labelRu: 'GPT-6 Terra',
    labelEn: 'GPT-6 Terra',
    tierRu: 'Сбалансированная',
    tierEn: 'Balanced',
  },
  {
    id: 'gpt-6-sol',
    labelRu: 'GPT-6 Sol',
    labelEn: 'GPT-6 Sol',
    tierRu: 'Флагман · сложный анализ',
    tierEn: 'Flagship · complex work',
  },
  {
    id: 'gpt-6.2-luna',
    labelRu: 'GPT-6.2 Luna',
    labelEn: 'GPT-6.2 Luna',
    tierRu: 'Быстрая · повседневные задачи',
    tierEn: 'Fast · daily tasks',
  },
  {
    id: 'gpt-6.2-terra',
    labelRu: 'GPT-6.2 Terra',
    labelEn: 'GPT-6.2 Terra',
    tierRu: 'Универсальная · высокая точность',
    tierEn: 'All-round · high accuracy',
  },
  {
    id: 'gpt-6.2-sol',
    labelRu: 'GPT-6.2 Sol',
    labelEn: 'GPT-6.2 Sol',
    tierRu: 'Максимум точности · сложные задачи',
    tierEn: 'Peak reasoning · complex tasks',
  },
];

export interface ReasoningMeta {
  id: ReasoningEffort;
  labelRu: string;
  shortRu: string;
  labelEn: string;
  shortEn: string;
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
    labelEn: 'Extra High',
    shortEn: 'Max',
    descRu: 'Предельная глубина для сложных задач',
    descEn: 'Maximum reasoning depth',
  },
];

export const ECHO_CHECK_MODELS: Array<{
  id: EchoCheckModelId;
  labelRu: string;
  labelEn: string;
}> = [
  { id: 'gpt-6-luna', labelRu: 'GPT-6 Luna', labelEn: 'GPT-6 Luna' },
  { id: 'gpt-6.2-luna', labelRu: 'GPT-6.2 Luna', labelEn: 'GPT-6.2 Luna' },
];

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

export function isDialogModelId(val: unknown): val is DialogModelId {
  return DIALOG_MODELS.some((m) => m.id === val);
}

export function isReasoningEffort(val: unknown): val is ReasoningEffort {
  return REASONING_LEVELS.some((r) => r.id === val);
}

export function isEchoCheckModelId(val: unknown): val is EchoCheckModelId {
  return ECHO_CHECK_MODELS.some((m) => m.id === val);
}

export function getDialogModelLabel(id: string, language: Language = 'ru'): string {
  const found = DIALOG_MODELS.find((m) => m.id === id);
  if (!found) return id;
  return language === 'en' ? found.labelEn : found.labelRu;
}

export function getReasoningLabel(id: ReasoningEffort, language: Language = 'ru'): string {
  const found = REASONING_LEVELS.find((r) => r.id === id);
  if (!found) return id;
  return language === 'en' ? found.labelEn : found.labelRu;
}
