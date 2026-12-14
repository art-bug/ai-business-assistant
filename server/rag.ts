import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { detectApiProvider } from '../src/models.ts';
import type { RagChunk, RagSearchHit } from '../src/types.ts';
import { createOpenAiClient } from './integrations.ts';
import { calculateCostUsd, roundDurationSec } from './pricing.ts';
import { computeLocalHashEmbedding, splitTextIntoChunks, store } from './storage.ts';

const DEFAULT_OPENAI_EMBEDDING_MODEL = 'text-embedding-3-large';

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function lexicalOverlapScore(query: string, text: string): number {
  const qTokens = query
    .toLowerCase()
    .replace(/[^a-zа-яё0-9\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
  if (qTokens.length === 0) return 0;
  const hay = text.toLowerCase();
  let matched = 0;
  for (const tok of qTokens) {
    if (hay.includes(tok)) matched += 1;
  }
  return matched / qTokens.length;
}

function getEmbeddingModelCandidates(preferredModel?: string): {
  provider: ReturnType<typeof detectApiProvider>;
  supportsOpenAiEmbeddingsApi: boolean;
  candidates: string[];
} {
  const settings = store.getDb().settings;
  const baseUrl = store.getOpenAiBaseUrl();
  const provider = detectApiProvider(baseUrl);
  const discovered = Array.isArray(settings.openaiEmbeddingModels)
    ? settings.openaiEmbeddingModels
    : [];

  let baseCandidates: string[] = [];
  let supportsOpenAiEmbeddingsApi = true;

  switch (provider) {
    case 'openai':
      baseCandidates = [DEFAULT_OPENAI_EMBEDDING_MODEL, 'text-embedding-3-small'];
      break;
    case 'google':
      baseCandidates = ['gemini-embedding-001', 'text-embedding-004', 'gemini-embedding-2'];
      break;
    case 'qwen':
      baseCandidates = ['text-embedding-v4', 'text-embedding-v3', 'text-embedding-v2'];
      break;
    case 'mistral':
      baseCandidates = ['mistral-embed'];
      break;
    case 'anthropic':
    case 'deepseek':
    case 'xai':
      // These providers do not expose a native /v1/embeddings endpoint
      supportsOpenAiEmbeddingsApi = false;
      baseCandidates = [];
      break;
    default: {
      // Multi-provider gateways (OpenRouter, RouterAI, Custom URL)
      baseCandidates = [
        'openai/text-embedding-3-large',
        DEFAULT_OPENAI_EMBEDDING_MODEL,
        'google/gemini-embedding-001',
        'qwen/text-embedding-v4',
        'mistralai/mistral-embed',
        'openai/text-embedding-3-small',
        'text-embedding-3-small',
      ];
      break;
    }
  }

  // Prioritize preferred model (e.g., matching existing index vectors) + large OpenAI / discovered models
  const ordered = [
    ...(preferredModel ? [preferredModel] : []),
    ...baseCandidates,
    ...discovered,
  ].filter(Boolean);

  const unique: string[] = [];
  for (const m of ordered) {
    if (!unique.includes(m)) unique.push(m);
  }

  // If discovered models exist for gateway/custom provider, prioritize ones matching text-embedding-3-large
  if (
    (provider === 'custom' || provider === 'openrouter' || provider === 'routerai') &&
    discovered.length > 0 &&
    !preferredModel
  ) {
    const largeMatch = discovered.find((d) => /text-embedding-3-large/i.test(d));
    const prioritized = [
      ...(largeMatch ? [largeMatch] : []),
      ...discovered,
      ...baseCandidates,
    ];
    const deduped: string[] = [];
    for (const m of prioritized) {
      if (!deduped.includes(m)) deduped.push(m);
    }
    return { provider, supportsOpenAiEmbeddingsApi, candidates: deduped };
  }

  return { provider, supportsOpenAiEmbeddingsApi, candidates: unique };
}

async function computeGeminiFallbackEmbeddings(
  texts: string[],
  apiKey: string,
): Promise<{
  embeddings: number[][];
  model: string;
  promptTokens: number;
  durationMs: number;
} | null> {
  if (!apiKey || texts.length === 0) return null;
  const started = Date.now();
  const ai = new GoogleGenAI({ apiKey });
  const modelCandidates = ['gemini-embedding-2', 'gemini-embedding-001', 'text-embedding-004'];
  let lastError: unknown = null;

  for (const model of modelCandidates) {
    try {
      const embeddings: number[][] = [];
      for (const text of texts) {
        const resp = await ai.models.embedContent({
          model,
          contents: text.slice(0, 2800),
        });
        const values = resp.embeddings?.[0]?.values;
        if (!Array.isArray(values) || values.length === 0) {
          throw new Error(`Пустой вектор от ${model}`);
        }
        embeddings.push(values);
      }
      return {
        embeddings,
        model,
        promptTokens: Math.ceil(texts.reduce((s, t) => s + t.length, 0) / 4),
        durationMs: Date.now() - started,
      };
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError) {
    throw lastError;
  }
  return null;
}

async function computeOpenAiEmbeddings(
  texts: string[],
  apiKey: string,
  preferredModel?: string,
): Promise<{
  embeddings: number[][];
  model: string;
  promptTokens: number;
  durationMs: number;
  unavailableReason?: string;
}> {
  if (texts.length === 0) {
    return {
      embeddings: [],
      model: '',
      promptTokens: 0,
      durationMs: 0,
      unavailableReason: 'empty',
    };
  }

  const { provider, supportsOpenAiEmbeddingsApi, candidates } =
    getEmbeddingModelCandidates(preferredModel);

  // Providers without native /embeddings API (Anthropic, DeepSeek, xAI): try GEMINI_API_KEY if present, else local fallback
  if (!supportsOpenAiEmbeddingsApi) {
    const geminiEnvKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiEnvKey) {
      try {
        const gem = await computeGeminiFallbackEmbeddings(texts, geminiEnvKey);
        if (gem) return gem;
      } catch {
        // fallback smoothly to local vector index
      }
    }
    return {
      embeddings: [],
      model: '',
      promptTokens: 0,
      durationMs: 0,
      unavailableReason: `Провайдер ${provider} не предоставляет отдельный API эмбеддингов — используется локальный гибридный индекс.`,
    };
  }

  if (!apiKey) {
    return {
      embeddings: [],
      model: '',
      promptTokens: 0,
      durationMs: 0,
      unavailableReason: 'API-ключ не задан',
    };
  }

  const started = Date.now();
  const client = createOpenAiClient(apiKey);
  const batchSize = 8;
  let lastErr: unknown = null;

  for (const candidateModel of candidates) {
    try {
      const embeddings: number[][] = [];
      let promptTokens = 0;
      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize).map((t) => t.slice(0, 2800));
        const response = await client.embeddings.create({
          model: candidateModel,
          input: batch,
        });
        promptTokens += response.usage?.prompt_tokens ?? 0;
        embeddings.push(...response.data.map((d) => d.embedding));
      }
      if (embeddings.length === texts.length) {
        return {
          embeddings,
          model: candidateModel,
          promptTokens,
          durationMs: Date.now() - started,
        };
      }
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      // Auth/rate errors won't be fixed by trying another embedding model ID
      if (status === 401 || status === 403 || status === 429) {
        break;
      }
    }
  }

  // If Google's OpenAI-compat embeddings failed, try @google/genai embedContent directly
  if (provider === 'google') {
    try {
      const gem = await computeGeminiFallbackEmbeddings(texts, apiKey);
      if (gem) return gem;
    } catch (gemErr) {
      lastErr = gemErr;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('Провайдер не вернул эмбеддинги ни по одной из моделей');
}

export async function indexContentIntoRag(params: {
  sourceType: 'document' | 'meeting' | 'calendar' | 'telegram';
  sourceId: string;
  sourceTitle: string;
  text: string;
}): Promise<{ chunkCount: number; usedOpenAi: boolean }> {
  const parts = splitTextIntoChunks(params.text);
  if (parts.length === 0) {
    store.removeChunksForSource(params.sourceType, params.sourceId);
    return { chunkCount: 0, usedOpenAi: false };
  }

  const apiKey = store.getOpenAiKey();
  let embeddings: number[][] | null = null;
  let embeddingSource: 'openai' | 'local' = 'local';
  let embeddingModelUsed: string | undefined;

  if (apiKey) {
    try {
      const res = await computeOpenAiEmbeddings(parts, apiKey);
      if (res.embeddings.length === parts.length && res.model) {
        embeddings = res.embeddings;
        embeddingSource = 'openai';
        embeddingModelUsed = res.model;
        const costUsd = calculateCostUsd(res.model, res.promptTokens, 0);
        store.addLog({
          module: 'rag',
          actionType: 'Векторизация чанков RAG',
          decisionSummary: `Проиндексировано ${parts.length} чанков для «${params.sourceTitle}»`,
          reasoningSummary: `Выполнена векторизация (${res.model}) и обновление векторного индекса.`,
          toolsCalledRu: ['Чанкинг и векторизация RAG'],
          status: 'success',
          model: res.model,
          promptTokens: res.promptTokens,
          completionTokens: 0,
          totalTokens: res.promptTokens,
          durationSec: roundDurationSec(res.durationMs),
          costUsd,
        });
      } else if (res.unavailableReason) {
        store.addLog({
          module: 'rag',
          actionType: 'Локальная индексация RAG',
          decisionSummary: `Индексировано локально (${parts.length} чанков): «${params.sourceTitle}»`,
          reasoningSummary: res.unavailableReason,
          toolsCalledRu: ['Локальный гибридный индекс RAG'],
          status: 'info',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          durationSec: 0.1,
          costUsd: 0,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      store.addLog({
        module: 'rag',
        actionType: 'Локальный фолбэк индексации RAG',
        decisionSummary: `Внешние эмбеддинги недоступны — «${params.sourceTitle}» сохранён в локальном индексе`,
        reasoningSummary: msg,
        toolsCalledRu: ['Локальный гибридный индекс RAG'],
        status: 'info',
        model: DEFAULT_OPENAI_EMBEDDING_MODEL,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.1,
        costUsd: 0,
      });
    }
  }

  const now = new Date().toISOString();
  const chunks: RagChunk[] = parts.map((part, idx) => ({
    id: `chunk-${params.sourceId}-${idx}-${crypto.randomUUID().slice(0, 6)}`,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    sourceTitle: params.sourceTitle,
    chunkIndex: idx,
    text: part,
    embedding: embeddings ? embeddings[idx] : computeLocalHashEmbedding(part),
    embeddingSource,
    embeddingModel: embeddingModelUsed,
    createdAt: now,
  }));

  store.setChunksForSource(params.sourceType, params.sourceId, chunks);
  return { chunkCount: chunks.length, usedOpenAi: embeddingSource === 'openai' };
}

export async function searchRagChunks(
  query: string,
  topK = 6,
  sourceFilter?: 'document' | 'meeting' | 'calendar' | 'telegram',
): Promise<{ hits: RagSearchHit[]; usedOpenAi: boolean }> {
  const allChunks = store
    .getChunks()
    .filter((c) => (!sourceFilter ? true : c.sourceType === sourceFilter));

  if (allChunks.length === 0) {
    return { hits: [], usedOpenAi: false };
  }

  const apiKey = store.getOpenAiKey();
  let queryOpenAiVec: number[] | null = null;
  let queryEmbeddingModel = DEFAULT_OPENAI_EMBEDDING_MODEL;

  const openAiChunks = allChunks.filter((c) => c.embeddingSource === 'openai');
  if (apiKey && openAiChunks.length > 0) {
    const preferredFromIndex = openAiChunks.find((c) => c.embeddingModel)?.embeddingModel;
    try {
      const res = await computeOpenAiEmbeddings([query], apiKey, preferredFromIndex);
      if (res.embeddings[0] && res.model) {
        queryOpenAiVec = res.embeddings[0];
        queryEmbeddingModel = res.model;
        const costUsd = calculateCostUsd(res.model, res.promptTokens, 0);
        store.addLog({
          module: 'rag',
          actionType: 'Векторный поиск RAG',
          decisionSummary: `Векторный поиск по запросу: «${query.slice(0, 80)}»`,
          reasoningSummary: `Вычислен вектор запроса через ${res.model} и выполнен поиск ближайших соседей (IndexFlatIP).`,
          toolsCalledRu: ['Поиск по базе знаний (RAG)'],
          status: 'success',
          model: queryEmbeddingModel,
          promptTokens: res.promptTokens,
          completionTokens: 0,
          totalTokens: res.promptTokens,
          durationSec: roundDurationSec(res.durationMs),
          costUsd,
        });
      }
    } catch {
      queryOpenAiVec = null;
    }
  }

  const queryLocalVec = computeLocalHashEmbedding(query);

  const scored = allChunks.map((chunk) => {
    let semantic = 0;
    if (
      chunk.embeddingSource === 'openai' &&
      queryOpenAiVec &&
      chunk.embedding.length === queryOpenAiVec.length
    ) {
      semantic = cosineSimilarity(queryOpenAiVec, chunk.embedding);
    } else if (chunk.embeddingSource === 'local') {
      semantic = cosineSimilarity(queryLocalVec, chunk.embedding);
    } else {
      // Fallback when indexed chunk dimension differs from active query embedding dimension
      semantic = cosineSimilarity(queryLocalVec, computeLocalHashEmbedding(chunk.text));
    }
    const lexical = lexicalOverlapScore(query, `${chunk.sourceTitle} ${chunk.text}`);
    const score = semantic * 0.65 + lexical * 0.35;
    return {
      id: chunk.id,
      sourceType: chunk.sourceType,
      sourceId: chunk.sourceId,
      sourceTitle: chunk.sourceTitle,
      chunkIndex: chunk.chunkIndex,
      text: chunk.text,
      score: Number(score.toFixed(4)),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return {
    hits: scored.slice(0, topK),
    usedOpenAi: Boolean(queryOpenAiVec),
  };
}
