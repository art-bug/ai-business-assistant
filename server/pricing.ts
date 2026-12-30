export const DEFAULT_USD_TO_RUB = 80;
export const USD_TO_RUB = DEFAULT_USD_TO_RUB;
let activeUsdToRub = DEFAULT_USD_TO_RUB;

export function getUsdToRubRate(): number {
  return activeUsdToRub;
}

export function setUsdToRubRate(rate: number): number {
  if (Number.isFinite(rate) && rate > 0 && rate <= 100000) {
    activeUsdToRub = Math.round(rate * 100) / 100;
  }
  return activeUsdToRub;
}

interface ModelRate {
  inputPer1M: number;
  outputPer1M: number;
}

const MODEL_RATES: Record<string, ModelRate> = {
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10.0 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gpt-4.1': { inputPer1M: 2.0, outputPer1M: 8.0 },
  'gpt-4.1-mini': { inputPer1M: 0.4, outputPer1M: 1.6 },
  'gpt-5': { inputPer1M: 1.25, outputPer1M: 10.0 },
  'gpt-5.4-nano': { inputPer1M: 0.08, outputPer1M: 0.4 },
  'gpt-5.4-mini': { inputPer1M: 0.25, outputPer1M: 1.0 },
  'gpt-5.6-luna': { inputPer1M: 0.1, outputPer1M: 0.5 },
  'gpt-5.6-terra': { inputPer1M: 0.5, outputPer1M: 2.0 },
  'gpt-5.6-sol': { inputPer1M: 2.0, outputPer1M: 10.0 },
  'gpt-6-luna': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gpt-6.1-terra': { inputPer1M: 0.6, outputPer1M: 2.4 },
  'gpt-6-terra': { inputPer1M: 0.6, outputPer1M: 2.4 },
  'gpt-6-sol': { inputPer1M: 2.0, outputPer1M: 10.0 },
  'gpt-6.2-sol': { inputPer1M: 2.5, outputPer1M: 12.0 },
  'gpt-6.3-astra': { inputPer1M: 8.0, outputPer1M: 40.0 },
  'gemini-2.5-flash-lite': { inputPer1M: 0.1, outputPer1M: 0.4 },
  'gemini-2.5-flash': { inputPer1M: 0.3, outputPer1M: 2.5 },
  'gemini-2.5-pro': { inputPer1M: 1.25, outputPer1M: 10.0 },
  'gemini-4-hydrogen': { inputPer1M: 0.5, outputPer1M: 2.5 },
  'gemini-4-argon': { inputPer1M: 0.8, outputPer1M: 3.5 },
  'gemini-4-neon': { inputPer1M: 2.0, outputPer1M: 10.0 },
  'gemini-4-carbon': { inputPer1M: 2.5, outputPer1M: 12.0 },
  'claude-haiku-5-5': { inputPer1M: 0.8, outputPer1M: 4.0 },
  'claude-sonnet-5-5': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'claude-fable-5-2': { inputPer1M: 6.0, outputPer1M: 30.0 },
  'claude-opus-5-5': { inputPer1M: 15.0, outputPer1M: 75.0 },
  'claude-haiku': { inputPer1M: 0.8, outputPer1M: 4.0 },
  'claude-sonnet': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'claude-opus': { inputPer1M: 15.0, outputPer1M: 75.0 },
  'deepseek-flash': { inputPer1M: 0.2, outputPer1M: 0.8 },
  'deepseek-v4-pro': { inputPer1M: 0.55, outputPer1M: 2.19 },
  'deepseek-r1': { inputPer1M: 0.55, outputPer1M: 2.19 },
  'deepseek-v4': { inputPer1M: 0.28, outputPer1M: 1.1 },
  'deepseek-v3': { inputPer1M: 0.27, outputPer1M: 1.1 },
  'grok-4-7': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'grok-4-3': { inputPer1M: 0.6, outputPer1M: 2.4 },
  'grok-4.7': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'grok-4.3': { inputPer1M: 0.6, outputPer1M: 2.4 },
  'grok-4': { inputPer1M: 3.0, outputPer1M: 15.0 },
  'grok-3': { inputPer1M: 2.0, outputPer1M: 10.0 },
  'qwen4-35b-a3b': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'qwen4-max': { inputPer1M: 0.8, outputPer1M: 3.2 },
  qwen3: { inputPer1M: 0.2, outputPer1M: 0.8 },
  'mistral-5-nano': { inputPer1M: 0.1, outputPer1M: 0.4 },
  'mistral-5-flash': { inputPer1M: 0.3, outputPer1M: 1.2 },
  'mistral-small-4': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'mistral-large-4-0': { inputPer1M: 2.0, outputPer1M: 6.0 },
  'o3-mini': { inputPer1M: 1.1, outputPer1M: 4.4 },
  'text-embedding-3-small': { inputPer1M: 0.02, outputPer1M: 0.0 },
  'text-embedding-3-large': { inputPer1M: 0.13, outputPer1M: 0.0 },
  'gemini-embedding-001': { inputPer1M: 0.15, outputPer1M: 0.0 },
  'gemini-embedding-2': { inputPer1M: 0.15, outputPer1M: 0.0 },
  'text-embedding-004': { inputPer1M: 0.1, outputPer1M: 0.0 },
  'text-embedding-v4': { inputPer1M: 0.05, outputPer1M: 0.0 },
  'text-embedding-v3': { inputPer1M: 0.05, outputPer1M: 0.0 },
  'mistral-embed': { inputPer1M: 0.1, outputPer1M: 0.0 },
  'gemini-4-live': { inputPer1M: 3.0, outputPer1M: 12.0 },
  'gpt-live': { inputPer1M: 4.0, outputPer1M: 16.0 },
  'gpt-live-1': { inputPer1M: 4.0, outputPer1M: 16.0 },
  'gpt-live-1.1': { inputPer1M: 4.0, outputPer1M: 16.0 },
};

export function calculateCostUsd(
  model: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const normalized = model.toLowerCase();
  const rate =
    MODEL_RATES[normalized] ||
    Object.entries(MODEL_RATES).find(([k]) => normalized.includes(k))?.[1] ||
    { inputPer1M: 2.5, outputPer1M: 10.0 };
  const cost =
    (promptTokens / 1_000_000) * rate.inputPer1M +
    (completionTokens / 1_000_000) * rate.outputPer1M;
  return Number(cost.toFixed(6));
}

export function calculateWhisperCostUsd(durationSec: number): number {
  // Whisper-1 pricing: $0.006 per minute
  const minutes = Math.max(durationSec, 1) / 60;
  return Number((minutes * 0.006).toFixed(6));
}

export function convertUsdToRub(costUsd: number): number {
  return Math.round(costUsd * activeUsdToRub * 100) / 100;
}

export function roundDurationSec(ms: number): number {
  return Math.round((ms / 1000) * 10) / 10;
}
