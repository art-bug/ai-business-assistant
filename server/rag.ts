import crypto from 'node:crypto';
import type { RagChunk, RagSearchHit } from '../src/types.ts';
import { createOpenAiClient } from './integrations.ts';
import { calculateCostUsd, roundDurationSec } from './pricing.ts';
import { computeLocalHashEmbedding, splitTextIntoChunks, store } from './storage.ts';

const EMBEDDING_MODEL = 'text-embedding-3-small';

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

async function computeOpenAiEmbeddings(
  texts: string[],
  apiKey: string,
): Promise<{ embeddings: number[][]; promptTokens: number; durationMs: number } | null> {
  if (!apiKey || texts.length === 0) return null;
  const started = Date.now();
  const client = createOpenAiClient(apiKey);
  const embeddings: number[][] = [];
  let promptTokens = 0;
  const batchSize = 8;
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize).map((t) => t.slice(0, 2800));
    const response = await client.embeddings.create({
      model: EMBEDDING_MODEL,
      input: batch,
    });
    promptTokens += response.usage?.prompt_tokens ?? 0;
    embeddings.push(...response.data.map((d) => d.embedding));
  }
  const durationMs = Date.now() - started;
  return { embeddings, promptTokens, durationMs };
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

  if (apiKey) {
    try {
      const res = await computeOpenAiEmbeddings(parts, apiKey);
      if (res && res.embeddings.length === parts.length) {
        embeddings = res.embeddings;
        embeddingSource = 'openai';
        const costUsd = calculateCostUsd(EMBEDDING_MODEL, res.promptTokens, 0);
        store.addLog({
          module: 'rag',
          actionType: 'Векторизация чанков OpenAI',
          decisionSummary: `Проиндексировано ${parts.length} чанков для «${params.sourceTitle}»`,
          reasoningSummary: `Выполнена векторизация (${EMBEDDING_MODEL}) и обновление векторного индекса.`,
          toolsCalledRu: ['Чанкинг и векторизация OpenAI'],
          status: 'success',
          model: EMBEDDING_MODEL,
          promptTokens: res.promptTokens,
          completionTokens: 0,
          totalTokens: res.promptTokens,
          durationSec: roundDurationSec(res.durationMs),
          costUsd,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      store.addLog({
        module: 'rag',
        actionType: 'Ошибка векторизации OpenAI',
        decisionSummary: `Не удалось получить OpenAI-эмбеддинги для «${params.sourceTitle}»`,
        reasoningSummary: msg,
        toolsCalledRu: ['Чанкинг и векторизация OpenAI'],
        status: 'error',
        model: EMBEDDING_MODEL,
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

  const hasOpenAiChunks = allChunks.some((c) => c.embeddingSource === 'openai');
  if (apiKey && hasOpenAiChunks) {
    try {
      const res = await computeOpenAiEmbeddings([query], apiKey);
      if (res && res.embeddings[0]) {
        queryOpenAiVec = res.embeddings[0];
        const costUsd = calculateCostUsd(EMBEDDING_MODEL, res.promptTokens, 0);
        store.addLog({
          module: 'rag',
          actionType: 'Векторный поиск RAG',
          decisionSummary: `Векторный поиск по запросу: «${query.slice(0, 80)}»`,
          reasoningSummary: `Вычислен вектор запроса через ${EMBEDDING_MODEL} и выполнен поиск ближайших соседей (IndexFlatIP).`,
          toolsCalledRu: ['Поиск по базе знаний (RAG)'],
          status: 'success',
          model: EMBEDDING_MODEL,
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
    if (chunk.embeddingSource === 'openai' && queryOpenAiVec) {
      semantic = cosineSimilarity(queryOpenAiVec, chunk.embedding);
    } else if (chunk.embeddingSource === 'local') {
      semantic = cosineSimilarity(queryLocalVec, chunk.embedding);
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
