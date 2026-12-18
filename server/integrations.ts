import OpenAI, { toFile } from 'openai';
import { resolveGatewayModelId } from '../src/models.ts';
import type { CalendarEvent, TodoistProject, TodoistTask } from '../src/types.ts';
import {
  calculateCostUsd,
  calculateWhisperCostUsd,
  roundDurationSec,
} from './pricing.ts';
import { isLocalNemotronInstalled, transcribeWithLocalNemotron } from './nemotron.ts';
import { encryptSecret, store } from './storage.ts';

const TODOIST_BASE = 'https://api.todoist.com/api/v1';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

function assertPublicHttpUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Некорректный URL (${label})`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${label} должен использовать http:// или https://`);
  }
  const host = parsed.hostname.toLowerCase();
  const blockedHosts = ['169.254.169.254', 'metadata.google.internal', '0.0.0.0'];
  if (
    blockedHosts.includes(host) ||
    host.startsWith('169.254.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '::1'
  ) {
    throw new Error(`Укажите публичный внешний URL (${label})`);
  }
  return parsed;
}

export function validateOpenAiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_OPENAI_BASE_URL;
  const parsed = assertPublicHttpUrl(trimmed, 'OpenAI Base URL');
  return parsed.toString().replace(/\/+$/, '');
}

export function createOpenAiClient(apiKeyOverride?: string, baseUrlOverride?: string): OpenAI {
  const apiKey = apiKeyOverride || store.getOpenAiKey();
  const baseURL = (baseUrlOverride || store.getOpenAiBaseUrl() || DEFAULT_OPENAI_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  return baseURL && baseURL !== DEFAULT_OPENAI_BASE_URL
    ? new OpenAI({ apiKey, baseURL })
    : new OpenAI({ apiKey });
}

export function deriveOpenAiCandidateBaseUrls(mcpUrl: string): string[] {
  const trimmed = mcpUrl.trim();
  if (!trimmed) return [];
  let parsed: URL;
  try {
    parsed = assertPublicHttpUrl(trimmed, 'MCP-сервер');
  } catch {
    return [];
  }
  const pathNoMcp = parsed.pathname.replace(/\/mcp\/?$/i, '').replace(/\/+$/, '');
  const rawCandidates = [
    pathNoMcp ? `${parsed.origin}${pathNoMcp}/v1` : '',
    `${parsed.origin}/v1`,
    `${parsed.origin}/api/v1`,
    `${parsed.origin}/openai/v1`,
    pathNoMcp ? `${parsed.origin}${pathNoMcp}` : '',
  ].filter(Boolean);
  return Array.from(new Set(rawCandidates)).filter(
    (u) => u !== DEFAULT_OPENAI_BASE_URL,
  );
}

export async function discoverOpenAiBaseUrlFromMcp(
  mcpUrl: string,
  apiKey: string,
): Promise<string | null> {
  const cleanKey = apiKey.trim();
  if (!mcpUrl.trim() || !cleanKey) return null;
  const candidates = deriveOpenAiCandidateBaseUrls(mcpUrl);
  for (const candidate of candidates) {
    try {
      const res = await fetch(`${candidate}/models`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cleanKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as { data?: unknown };
      if (Array.isArray(body?.data) || Array.isArray(body)) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function fetchOpenAiModels(
  apiKeyOverride?: string,
  baseUrlOverride?: string,
): Promise<string[]> {
  const apiKey = (apiKeyOverride || store.getOpenAiKey()).trim();
  if (!apiKey) return [];
  const client = createOpenAiClient(apiKey, baseUrlOverride);
  const list = await client.models.list();
  const allIds = list.data.map((m) => m.id).filter(Boolean);
  const nonChatPattern =
    /(embedding|whisper|transcribe|tts|speech|image|dall-e|moderation|realtime|sora|audio)/i;
  const embeddingIds = allIds
    .filter((id) => /(embedding|embed-|embed$|bge-|e5-|voyage)/i.test(id))
    .sort();
  const chatIds = allIds.filter((id) => !nonChatPattern.test(id));
  const result = (chatIds.length > 0 ? chatIds : allIds).sort();
  const settings = store.getDb().settings;
  let dirty = false;
  if (embeddingIds.length > 0) {
    settings.openaiEmbeddingModels = embeddingIds;
    dirty = true;
  }
  if (result.length > 0) {
    settings.openaiAvailableModels = result;
    dirty = true;
  }
  if (dirty) {
    store.saveDb();
  }
  return result;
}

export async function verifyOpenAiEcho(
  apiKey: string,
  modelName = 'gpt-6-luna',
  baseUrlOverride?: string,
): Promise<{
  ok: boolean;
  message: string;
  echoReply?: string;
  statusCode?: number;
  promptTokens: number;
  completionTokens: number;
  durationSec: number;
  costUsd: number;
}> {
  const started = Date.now();
  const effectiveBaseUrl = (baseUrlOverride || store.getOpenAiBaseUrl()).trim();
  const client = createOpenAiClient(apiKey, effectiveBaseUrl);
  const echoToken = `ECHO_OK_${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

  const available = store.getDb().settings.openaiAvailableModels || [];
  const matchedModel = resolveGatewayModelId(modelName, available);

  try {
    let reply = '';
    let promptTokens = 0;
    let completionTokens = 0;

    try {
      const resp = await client.chat.completions.create({
        model: matchedModel,
        messages: [
          {
            role: 'system',
            content: 'You are an echo verification endpoint. Repeat the exact user token.',
          },
          { role: 'user', content: echoToken },
        ],
        max_completion_tokens: 64,
      });
      reply = resp.choices[0]?.message?.content?.trim() || '';
      promptTokens = resp.usage?.prompt_tokens ?? 0;
      completionTokens = resp.usage?.completion_tokens ?? 0;
    } catch (firstErr) {
      const status = (firstErr as { status?: number })?.status;
      if (status !== 400 && status !== 404) {
        throw firstErr;
      }
      try {
        const resp = await client.chat.completions.create({
          model: matchedModel,
          messages: [
            {
              role: 'system',
              content: 'You are an echo verification endpoint. Repeat the exact user token.',
            },
            { role: 'user', content: echoToken },
          ],
        });
        reply = resp.choices[0]?.message?.content?.trim() || '';
        promptTokens = resp.usage?.prompt_tokens ?? 0;
        completionTokens = resp.usage?.completion_tokens ?? 0;
      } catch (secondErr) {
        const secondStatus = (secondErr as { status?: number })?.status;
        if (secondStatus !== 400 && secondStatus !== 404) {
          throw secondErr;
        }
        const resp = await client.responses.create({
          model: matchedModel,
          instructions: 'You are an echo verification endpoint. Repeat the exact user token.',
          input: echoToken,
          max_output_tokens: 64,
        });
        reply = (resp.output_text || '').trim();
        promptTokens = resp.usage?.input_tokens ?? 0;
        completionTokens = resp.usage?.output_tokens ?? 0;
      }
    }

    const durationMs = Date.now() - started;
    const durationSec = roundDurationSec(durationMs);
    const costUsd = calculateCostUsd(matchedModel, promptTokens, completionTokens);
    const matched = reply.includes(echoToken);

    store.addLog({
      module: 'settings',
      actionType: `Проверка OpenAI (${matchedModel})`,
      decisionSummary: matched
        ? `Эхо-запрос к ${matchedModel} успешно подтвержден (${effectiveBaseUrl})`
        : `Ответ получен от ${matchedModel}: «${reply.slice(0, 60)}»`,
      reasoningSummary: `Отправлен контрольный эхо-токен ${echoToken} на модель ${matchedModel} (${effectiveBaseUrl}).`,
      toolsCalledRu: ['Проверка доступа OpenAI'],
      status: 'success',
      model: matchedModel,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      durationSec,
      costUsd,
    });

    return {
      ok: true,
      message: matched
        ? `Модель ${matchedModel} ответила корректно: "${reply}"`
        : `Ответ получен (${matchedModel}): "${reply}"`,
      echoReply: reply,
      promptTokens,
      completionTokens,
      durationSec,
      costUsd,
    };
  } catch (err) {
    const durationSec = roundDurationSec(Date.now() - started);
    const statusCode = (err as { status?: number })?.status;
    const rawErrMsg = err instanceof Error ? err.message : String(err);
    const baseHint =
      statusCode === 401 && effectiveBaseUrl === DEFAULT_OPENAI_BASE_URL
        ? ' (Запрос отправлен на стандартный https://api.openai.com/v1 — для токена стороннего AI-шлюза укажите его OpenAI API Base URL, обычно https://.../v1)'
        : '';
    const errMsg = `${rawErrMsg}${baseHint}`;
    store.addLog({
      module: 'settings',
      actionType: `Проверка OpenAI (${matchedModel})`,
      decisionSummary: `Ошибка проверки модели ${matchedModel}`,
      reasoningSummary: `${rawErrMsg} (Base URL: ${effectiveBaseUrl})`,
      toolsCalledRu: ['Проверка доступа OpenAI'],
      status: 'error',
      model: matchedModel,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec,
      costUsd: 0,
    });
    return {
      ok: false,
      message: errMsg,
      statusCode,
      promptTokens: 0,
      completionTokens: 0,
      durationSec,
      costUsd: 0,
    };
  }
}

export async function verifyWhisperOpenAiToken(
  apiKeyOverride?: string,
  baseUrlOverride?: string,
): Promise<{ ok: boolean; message: string; durationSec: number }> {
  const started = Date.now();
  const sttMode = store.getSttEndpointMode();
  const apiKey = (apiKeyOverride || store.getSttOpenAiKey()).trim();
  let effectiveBaseUrl = store.getSttBaseUrl().trim();
  if (typeof baseUrlOverride === 'string' && baseUrlOverride.trim()) {
    effectiveBaseUrl = validateOpenAiBaseUrl(baseUrlOverride);
  }
  if (sttMode === 'custom' && !effectiveBaseUrl) {
    return {
      ok: false,
      message: 'Укажите кастомный Base URL для распознавания речи',
      durationSec: 0,
    };
  }
  if (!apiKey) {
    return {
      ok: false,
      message:
        sttMode === 'default'
          ? 'Задайте общий API-токен в блоке «Доступы»'
          : 'Укажите отдельный токен для транскрибации (общий токен в этом режиме не используется)',
      durationSec: 0,
    };
  }
  const client = createOpenAiClient(apiKey, effectiveBaseUrl);
  const candidates = ['gpt-transcribe', 'gpt-live-transcribe', 'whisper-1'];
  let verifiedModel = '';
  try {
    let lastLookupErr: unknown = null;
    for (const candidate of candidates) {
      try {
        await client.models.retrieve(candidate);
        verifiedModel = candidate;
        lastLookupErr = null;
        break;
      } catch (err) {
        lastLookupErr = err;
        const status = (err as { status?: number })?.status;
        if (status !== 400 && status !== 404) {
          throw err;
        }
      }
    }

    if (!verifiedModel) {
      const list = await client.models.list();
      const matched = list.data.find((m) =>
        /(gpt-transcribe|gpt-live-transcribe|whisper)/i.test(m.id),
      );
      verifiedModel = matched?.id || candidates[0];
      if (!list.data.length && lastLookupErr) {
        throw lastLookupErr;
      }
    }

    const durationSec = roundDurationSec(Date.now() - started);
    store.addLog({
      module: 'settings',
      actionType: 'Проверка STT (GPT-Transcribe / Whisper)',
      decisionSummary: `Подключение подтверждено (${verifiedModel}, ${effectiveBaseUrl})`,
      reasoningSummary: `Проверен доступ к модели ${verifiedModel} по адресу ${effectiveBaseUrl}.`,
      toolsCalledRu: ['Проверка доступа STT'],
      status: 'success',
      model: verifiedModel,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec,
      costUsd: 0,
    });
    return {
      ok: true,
      message: `Подключение подтверждено (${effectiveBaseUrl}), доступна модель ${verifiedModel}`,
      durationSec,
    };
  } catch (err) {
    const durationSec = roundDurationSec(Date.now() - started);
    const errMsg = err instanceof Error ? err.message : String(err);
    store.addLog({
      module: 'settings',
      actionType: 'Проверка STT (GPT-Transcribe / Whisper)',
      decisionSummary: `Ошибка проверки STT (${effectiveBaseUrl})`,
      reasoningSummary: errMsg,
      toolsCalledRu: ['Проверка доступа STT'],
      status: 'error',
      model: candidates[0],
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec,
      costUsd: 0,
    });
    return { ok: false, message: errMsg, durationSec };
  }
}

export async function transcribeAudioWithOpenAi(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<{
  text: string;
  durationSec: number;
  audioDurationSec: number;
  costUsd: number;
}> {
  const db = store.getDb();
  const sttProvider = db.settings.sttProvider === 'openai_whisper' ? 'openai_whisper' : 'nemotron';
  const started = Date.now();

  if (sttProvider === 'nemotron' && isLocalNemotronInstalled()) {
    const localRes = await transcribeWithLocalNemotron(buffer, fileName);
    const durationSec = roundDurationSec(Date.now() - started);
    store.addLog({
      module: 'meetings',
      actionType: 'Локальная транскрибация (NVIDIA Nemotron)',
      decisionSummary: `Расшифрован файл «${fileName}» (${localRes.text.length} симв.)`,
      reasoningSummary: `Выполнена локальная расшифровка через NVIDIA Nemotron 3.5 ASR (длительность записи ~${localRes.audioDurationSec} с).`,
      toolsCalledRu: ['Локальная транскрибация (NVIDIA Nemotron)'],
      status: 'success',
      model: 'nemotron-3.5-asr-0.6b-int8',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec,
      costUsd: 0,
    });
    return {
      text: localRes.text,
      durationSec,
      audioDurationSec: localRes.audioDurationSec,
      costUsd: 0,
    };
  }

  let client: OpenAI;
  let candidates: string[];

  if (sttProvider === 'openai_whisper') {
    const sttMode = store.getSttEndpointMode();
    const keyToUse = store.getSttOpenAiKey().trim();
    const baseUrlToUse = store.getSttBaseUrl().trim();
    if (sttMode === 'custom' && !baseUrlToUse) {
      throw new Error(
        'Укажите кастомный Base URL в разделе «Настройки -> Серверная речь (STT)».',
      );
    }
    if (!keyToUse) {
      throw new Error(
        sttMode === 'default'
          ? 'Задайте общий API-токен в блоке «Доступы».'
          : 'Укажите отдельный токен в разделе «Настройки -> Серверная речь (STT)» (общий токен в этом режиме не используется).',
      );
    }
    client = createOpenAiClient(keyToUse, baseUrlToUse);
    candidates = ['gpt-transcribe', 'gpt-live-transcribe', 'whisper-1'];
  } else {
    const apiKey = store.getOpenAiKey();
    if (!apiKey) {
      throw new Error(
        'Модель NVIDIA Nemotron не установлена локально. Нажмите «Скачать Nemotron» в разделе «Настройки -> Серверная речь (STT)».',
      );
    }
    client = createOpenAiClient(apiKey);
    const available = db.settings.openaiAvailableModels || [];
    const discoveredNemotron = available.filter((id) =>
      /(nemotron|parakeet|canary)/i.test(id),
    );
    candidates = Array.from(
      new Set([
        ...discoveredNemotron,
        'nvidia/nemotron-speech',
        'nemotron',
        'gpt-transcribe',
        'whisper-1',
      ]),
    );
  }

  let resp: { text?: string; duration?: number } | null = null;
  let usedModel = candidates[0];
  let lastError: unknown = null;

  for (const candidateModel of candidates) {
    try {
      const file = await toFile(buffer, fileName || 'audio.webm', {
        type: mimeType || 'audio/webm',
      });
      usedModel = candidateModel;
      resp = (await client.audio.transcriptions.create({
        file,
        model: candidateModel,
        response_format: candidateModel === 'whisper-1' ? 'verbose_json' : 'json',
      })) as unknown as { text?: string; duration?: number };
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      if (status !== 400 && status !== 404) {
        throw err;
      }
    }
  }

  if (!resp) {
    throw lastError instanceof Error
      ? lastError
      : new Error('Не удалось выполнить серверную транскрибацию аудио');
  }

  const durationSec = roundDurationSec(Date.now() - started);
  const audioDurationSec = Number(resp.duration ?? 15);
  const costUsd = calculateWhisperCostUsd(audioDurationSec);
  const text = (resp.text || '').trim();
  const providerLabel =
    sttProvider === 'openai_whisper' ? 'OpenAI GPT-Transcribe (Whisper)' : 'NVIDIA Nemotron';

  store.addLog({
    module: 'meetings',
    actionType: `Серверная транскрибация (${providerLabel})`,
    decisionSummary: `Расшифрован файл «${fileName}» (${text.length} симв.)`,
    reasoningSummary: `Выполнена серверная расшифровка через ${providerLabel} / ${usedModel} (длительность записи ~${Math.round(audioDurationSec)} с).`,
    toolsCalledRu: [`Транскрибация речи (${providerLabel})`],
    status: 'success',
    model: usedModel,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec,
    costUsd,
  });

  return { text, durationSec, audioDurationSec, costUsd };
}

// ============================================================================
// Todoist Unified API v1 (https://api.todoist.com/api/v1/)
// ============================================================================

async function todoistFetch<T>(
  token: string,
  endpoint: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${TODOIST_BASE}${endpoint}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Todoist API (${res.status}): ${body || res.statusText}`);
  }
  if (res.status === 204) {
    return {} as T;
  }
  const text = await res.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

async function fetchAllTodoistPages<T>(token: string, pathPrefix: string): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | null = null;
  let guard = 0;
  do {
    const sep = pathPrefix.includes('?') ? '&' : '?';
    const url: string = cursor
      ? `${pathPrefix}${sep}limit=200&cursor=${encodeURIComponent(cursor)}`
      : `${pathPrefix}${sep}limit=200`;
    const page: { results?: T[]; next_cursor?: string | null } | T[] = await todoistFetch<
      { results?: T[]; next_cursor?: string | null } | T[]
    >(token, url);
    if (Array.isArray(page)) {
      all.push(...page);
      cursor = null;
    } else {
      if (Array.isArray(page.results)) {
        all.push(...page.results);
      }
      cursor = page.next_cursor || null;
    }
    guard += 1;
  } while (cursor && guard < 20);
  return all;
}

export async function fetchTodoistWorkspaceData(tokenOverride?: string): Promise<{
  projects: TodoistProject[];
  tasks: TodoistTask[];
  durationSec: number;
}> {
  const token = tokenOverride || store.getTodoistToken();
  if (!token) {
    throw new Error('Токен Todoist не настроен');
  }
  const started = Date.now();
  const [projects, tasks] = await Promise.all([
    fetchAllTodoistPages<TodoistProject>(token, '/projects'),
    fetchAllTodoistPages<TodoistTask>(token, '/tasks'),
  ]);
  const durationSec = roundDurationSec(Date.now() - started);

  store.addLog({
    module: 'tasks',
    actionType: 'Синхронизация с Todoist API v1',
    decisionSummary: `Загружено проектов: ${projects.length}, активных задач: ${tasks.length}`,
    reasoningSummary: 'Выполнен реальный запрос к Todoist Unified API v1 (/projects и /tasks).',
    toolsCalledRu: ['Чтение задач Todoist'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec,
    costUsd: 0,
  });

  return { projects, tasks, durationSec };
}

export async function createTodoistTaskApi(payload: {
  content: string;
  description?: string;
  project_id?: string;
  priority?: 1 | 2 | 3 | 4;
  due_date?: string;
}): Promise<TodoistTask> {
  const token = store.getTodoistToken();
  if (!token) throw new Error('Токен Todoist не настроен');
  const started = Date.now();
  const task = await todoistFetch<TodoistTask>(token, '/tasks', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  store.addLog({
    module: 'tasks',
    actionType: 'Создание задачи в Todoist',
    decisionSummary: `Создана задача «${payload.content}»`,
    reasoningSummary: 'Задача отправлена в Todoist API v1.',
    toolsCalledRu: ['Создание задачи в Todoist'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });
  return task;
}

export async function updateTodoistTaskApi(
  taskId: string,
  payload: {
    content?: string;
    description?: string;
    priority?: 1 | 2 | 3 | 4;
    due_date?: string;
  },
): Promise<TodoistTask> {
  const token = store.getTodoistToken();
  if (!token) throw new Error('Токен Todoist не настроен');
  const started = Date.now();
  const task = await todoistFetch<TodoistTask>(token, `/tasks/${encodeURIComponent(taskId)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  store.addLog({
    module: 'tasks',
    actionType: 'Обновление задачи в Todoist',
    decisionSummary: `Обновлена задача #${taskId}`,
    reasoningSummary: 'Изменения сохранены в Todoist API v1.',
    toolsCalledRu: ['Обновление задачи в Todoist'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });
  return task;
}

export async function toggleTodoistTaskApi(
  taskId: string,
  complete: boolean,
): Promise<void> {
  const token = store.getTodoistToken();
  if (!token) throw new Error('Токен Todoist не настроен');
  const started = Date.now();
  const action = complete ? 'close' : 'reopen';
  await todoistFetch(token, `/tasks/${encodeURIComponent(taskId)}/${action}`, {
    method: 'POST',
  });
  store.addLog({
    module: 'tasks',
    actionType: complete ? 'Завершение задачи Todoist' : 'Возврат задачи Todoist',
    decisionSummary: `Задача #${taskId} ${complete ? 'закрыта' : 'переоткрыта'}`,
    reasoningSummary: `Выполнен вызов /tasks/${taskId}/${action} в Todoist API v1.`,
    toolsCalledRu: ['Изменение статуса задачи Todoist'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });
}

export async function deleteTodoistTaskApi(taskId: string): Promise<void> {
  const token = store.getTodoistToken();
  if (!token) throw new Error('Токен Todoist не настроен');
  const started = Date.now();
  await todoistFetch(token, `/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
  store.addLog({
    module: 'tasks',
    actionType: 'Удаление задачи Todoist',
    decisionSummary: `Удалена задача #${taskId}`,
    reasoningSummary: 'Удаление выполнено через Todoist API v1.',
    toolsCalledRu: ['Удаление задачи Todoist'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });
}

// ============================================================================
// Google Calendar OAuth2 & API v3
// ============================================================================

export function buildGoogleOAuthUrl(): string {
  const creds = store.getGoogleCredentials();
  if (!creds.clientId || !creds.redirectUri) {
    throw new Error('Заполните Google Client ID и Redirect URI в Настройках.');
  }
  const params = new URLSearchParams({
    client_id: creds.clientId,
    redirect_uri: creds.redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/calendar',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleAuthCode(code: string): Promise<void> {
  const creds = store.getGoogleCredentials();
  if (!creds.clientId || !creds.clientSecret || !creds.redirectUri) {
    throw new Error('Не заполнены учетные данные Google OAuth');
  }
  const started = Date.now();
  const body = new URLSearchParams({
    code,
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    redirect_uri: creds.redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Ошибка обмена кода Google OAuth');
  }

  const db = store.getDb();
  db.settings.secrets.googleAccessTokenEnc = encryptSecret(data.access_token);
  if (data.refresh_token) {
    db.settings.secrets.googleRefreshTokenEnc = encryptSecret(data.refresh_token);
  }
  db.settings.secrets.googleTokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000;
  db.settings.googleVerified = true;
  db.settings.googleVerifyMessage = 'OAuth подключен и подтвержден';
  store.saveDb();

  store.addLog({
    module: 'settings',
    actionType: 'Авторизация Google Calendar OAuth',
    decisionSummary: 'Токены Google Calendar успешно получены и сохранены на сервере',
    reasoningSummary: 'Выполнен обмен кода авторизации OAuth 2.0 с шифрованием токенов.',
    toolsCalledRu: ['Подключение Google Calendar'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });
}

async function getValidGoogleAccessToken(): Promise<string> {
  const creds = store.getGoogleCredentials();
  if (!creds.accessToken && !creds.refreshToken) {
    throw new Error('Google Calendar не авторизован. Нажмите «Проверить» в Настройках.');
  }
  if (creds.accessToken && creds.tokenExpiry > Date.now() + 60_000) {
    return creds.accessToken;
  }
  if (!creds.refreshToken || !creds.clientId || !creds.clientSecret) {
    if (creds.accessToken) return creds.accessToken;
    throw new Error('Требуется повторная авторизация Google Calendar');
  }
  const body = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    refresh_token: creds.refreshToken,
    grant_type: 'refresh_token',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || 'Не удалось обновить токен Google Calendar');
  }
  const db = store.getDb();
  db.settings.secrets.googleAccessTokenEnc = encryptSecret(data.access_token);
  db.settings.secrets.googleTokenExpiry = Date.now() + (data.expires_in ?? 3600) * 1000;
  store.saveDb();
  return data.access_token;
}

export async function verifyGoogleCalendarConnection(): Promise<{
  ok: boolean;
  message: string;
  calendarSummary?: string;
}> {
  const started = Date.now();
  try {
    const token = await getValidGoogleAccessToken();
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { summary?: string; error?: { message?: string } };
    if (!res.ok) {
      throw new Error(data.error?.message || `HTTP ${res.status}`);
    }
    const db = store.getDb();
    db.settings.googleVerified = true;
    db.settings.googleVerifyMessage = `Подключен календарь: ${data.summary || 'primary'}`;
    store.saveDb();

    store.addLog({
      module: 'settings',
      actionType: 'Проверка Google Calendar',
      decisionSummary: `Подтвержден доступ к календарю «${data.summary || 'primary'}»`,
      reasoningSummary: 'Проверен токен через Google Calendar API v3 (/calendars/primary).',
      toolsCalledRu: ['Проверка доступа Google Calendar'],
      status: 'success',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: roundDurationSec(Date.now() - started),
      costUsd: 0,
    });
    return {
      ok: true,
      message: `Подключен календарь: ${data.summary || 'primary'}`,
      calendarSummary: data.summary,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, message: msg };
  }
}

export async function fetchGoogleCalendarEvents(
  timeMin: string,
  timeMax: string,
): Promise<CalendarEvent[]> {
  const token = await getValidGoogleAccessToken();
  const started = Date.now();
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '100',
  });
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      colorId?: string;
      htmlLink?: string;
      hangoutLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      attendees?: Array<{ email: string; displayName?: string; responseStatus?: string }>;
    }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Calendar HTTP ${res.status}`);
  }

  const events: CalendarEvent[] = (data.items || []).map((ev) => ({
    id: ev.id,
    summary: ev.summary || '(Без названия)',
    description: ev.description,
    location: ev.location,
    colorId: ev.colorId,
    htmlLink: ev.htmlLink,
    hangoutLink: ev.hangoutLink,
    allDay: Boolean(ev.start?.date && !ev.start?.dateTime),
    start: ev.start?.dateTime || ev.start?.date || '',
    end: ev.end?.dateTime || ev.end?.date || '',
    attendees: ev.attendees,
  }));

  store.addLog({
    module: 'calendar',
    actionType: 'Загрузка событий Google Календаря',
    decisionSummary: `Загружено событий за неделю: ${events.length}`,
    reasoningSummary: `Запрос событий в диапазоне ${timeMin.slice(0, 10)} — ${timeMax.slice(0, 10)}.`,
    toolsCalledRu: ['Чтение Google Календаря'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });

  return events;
}

export async function createGoogleCalendarEventApi(payload: {
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  colorId?: string;
}): Promise<CalendarEvent> {
  const token = await getValidGoogleAccessToken();
  const started = Date.now();
  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: payload.summary,
      description: payload.description,
      location: payload.location,
      colorId: payload.colorId,
      start: { dateTime: new Date(payload.start).toISOString() },
      end: { dateTime: new Date(payload.end).toISOString() },
    }),
  });
  const ev = (await res.json()) as {
    id: string;
    summary?: string;
    description?: string;
    location?: string;
    colorId?: string;
    htmlLink?: string;
    hangoutLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(ev.error?.message || `Google Calendar HTTP ${res.status}`);
  }
  store.addLog({
    module: 'calendar',
    actionType: 'Создание события в Google Календаре',
    decisionSummary: `Создано событие «${payload.summary}»`,
    reasoningSummary: 'Событие записано через Google Calendar API v3.',
    toolsCalledRu: ['Создание события в Google Календаре'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });

  return {
    id: ev.id,
    summary: ev.summary || payload.summary,
    description: ev.description,
    location: ev.location,
    colorId: ev.colorId,
    htmlLink: ev.htmlLink,
    hangoutLink: ev.hangoutLink,
    start: ev.start?.dateTime || ev.start?.date || payload.start,
    end: ev.end?.dateTime || ev.end?.date || payload.end,
  };
}

export async function deleteGoogleCalendarEventApi(eventId: string): Promise<void> {
  const token = await getValidGoogleAccessToken();
  const started = Date.now();
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok && res.status !== 204) {
    const errText = await res.text();
    throw new Error(errText || `Google Calendar HTTP ${res.status}`);
  }
  store.addLog({
    module: 'calendar',
    actionType: 'Удаление события в Google Календаре',
    decisionSummary: `Удалено событие #${eventId}`,
    reasoningSummary: 'Удалено через Google Calendar API v3.',
    toolsCalledRu: ['Удаление события Google Календаря'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
  });
}

// ============================================================================
// Google Docs / Sheets / Slides Public Exporter (SSRF-safe)
// ============================================================================

export function parseGoogleWorkspaceUrl(rawUrl: string): {
  kind: 'google_doc' | 'google_sheet' | 'google_slide';
  fileId: string;
  exportUrl: string;
  viewUrl: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный формат ссылки');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Разрешены только HTTPS-ссылки Google Документов, Таблиц или Презентаций');
  }
  if (parsed.hostname !== 'docs.google.com') {
    throw new Error('Поддерживаются только публичные ссылки домена docs.google.com');
  }

  const docMatch = parsed.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  if (docMatch) {
    const id = docMatch[1];
    return {
      kind: 'google_doc',
      fileId: id,
      exportUrl: `https://docs.google.com/document/d/${id}/export?format=txt`,
      viewUrl: `https://docs.google.com/document/d/${id}/edit`,
    };
  }

  const sheetMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetMatch) {
    const id = sheetMatch[1];
    const gid = parsed.searchParams.get('gid') || '0';
    return {
      kind: 'google_sheet',
      fileId: id,
      exportUrl: `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${encodeURIComponent(gid)}`,
      viewUrl: `https://docs.google.com/spreadsheets/d/${id}/edit`,
    };
  }

  const slideMatch = parsed.pathname.match(/\/presentation\/d\/([a-zA-Z0-9_-]+)/);
  if (slideMatch) {
    const id = slideMatch[1];
    return {
      kind: 'google_slide',
      fileId: id,
      exportUrl: `https://docs.google.com/presentation/d/${id}/export/txt`,
      viewUrl: `https://docs.google.com/presentation/d/${id}/edit`,
    };
  }

  throw new Error(
    'Не удалось распознать ID Google Документа, Таблицы или Презентации в ссылке',
  );
}

export async function fetchPublicGoogleDocument(rawUrl: string): Promise<{
  kind: 'google_doc' | 'google_sheet' | 'google_slide';
  title: string;
  content: string;
  canonicalUrl: string;
}> {
  const info = parseGoogleWorkspaceUrl(rawUrl);
  const started = Date.now();

  const [exportRes, metaRes] = await Promise.all([
    fetch(info.exportUrl, { redirect: 'follow' }),
    fetch(info.viewUrl, { redirect: 'follow' }).catch(() => null),
  ]);

  if (!exportRes.ok) {
    throw new Error(
      `Не удалось выгрузить файл Google (HTTP ${exportRes.status}). Убедитесь, что доступ открыт по ссылке на чтение.`,
    );
  }
  const contentType = exportRes.headers.get('content-type') || '';
  const text = (await exportRes.text()).trim();
  if (contentType.includes('text/html') && text.includes('ServiceLogin')) {
    throw new Error('Документ закрыт авторизацией. Откройте доступ «Все, у кого есть ссылка — Читатель».');
  }

  let title = '';
  if (metaRes && metaRes.ok) {
    const html = await metaRes.text();
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    if (titleMatch) {
      title = titleMatch[1]
        .replace(/\s*-\s*Google\s+(Docs|Sheets|Slides|Документы|Таблицы|Презентации)\s*$/i, '')
        .trim();
    }
  }
  if (!title) {
    const fallbackNames = {
      google_doc: 'Google Документ',
      google_sheet: 'Google Таблица',
      google_slide: 'Google Презентация',
    };
    title = `${fallbackNames[info.kind]} (${info.fileId.slice(0, 8)})`;
  }

  store.addLog({
    module: 'documents',
    actionType: 'Загрузка публичной Google-ссылки',
    decisionSummary: `Выгружен документ «${title}» (${text.length} симв.)`,
    reasoningSummary: `Содержимое загружено напрямую с docs.google.com по публичной экспорт-ссылке.`,
    toolsCalledRu: ['Чтение Google-документа'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: 0,
    details: rawUrl,
  });

  return {
    kind: info.kind,
    title,
    content: text,
    canonicalUrl: info.viewUrl,
  };
}

// ============================================================================
// MCP (Model Context Protocol) HTTP / JSON-RPC Client
// ============================================================================

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export function validateMcpServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  const parsed = assertPublicHttpUrl(trimmed, 'MCP-сервер');
  return parsed.toString();
}

async function mcpJsonRpcRequest(
  mcpUrl: string,
  method: string,
  params: Record<string, unknown>,
  sessionId?: string,
  bearerToken?: string,
  isNotification = false,
): Promise<{ result: unknown; sessionId?: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  const authToken = (bearerToken ?? store.getMcpAuthToken()).trim();
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (sessionId) {
    headers['mcp-session-id'] = sessionId;
  }

  const rpcPayload: Record<string, unknown> = {
    jsonrpc: '2.0',
    method,
    params,
  };
  if (!isNotification) {
    rpcPayload.id = Date.now();
  }

  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(rpcPayload),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`MCP сервер (${res.status}): ${errText || res.statusText}`);
  }

  const nextSession = res.headers.get('mcp-session-id') || sessionId;
  if (isNotification || res.status === 202 || res.status === 204) {
    return { result: {}, sessionId: nextSession };
  }

  const contentType = res.headers.get('content-type') || '';
  const rawBody = await res.text();
  if (!rawBody.trim()) {
    return { result: {}, sessionId: nextSession };
  }

  if (contentType.includes('text/event-stream')) {
    const dataLines = rawBody
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter((l) => l && l !== '[DONE]');
    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        const parsed = JSON.parse(dataLines[i]) as {
          result?: unknown;
          error?: { message?: string };
        };
        if (parsed.error) throw new Error(parsed.error.message || 'MCP error');
        if (parsed.result !== undefined) {
          return { result: parsed.result, sessionId: nextSession };
        }
      } catch (e) {
        if (e instanceof Error && e.message !== 'Unexpected end of JSON input') {
          throw e;
        }
      }
    }
    throw new Error('MCP сервер вернул пустой SSE-поток');
  }

  const parsed = JSON.parse(rawBody) as {
    result?: unknown;
    error?: { message?: string };
  };
  if (parsed.error) {
    throw new Error(parsed.error.message || 'Ошибка MCP протокола');
  }
  return { result: parsed.result, sessionId: nextSession };
}

export async function discoverMcpTools(
  mcpUrl: string,
  bearerToken?: string,
): Promise<{
  tools: McpToolDefinition[];
  sessionId?: string;
}> {
  const safeUrl = validateMcpServerUrl(mcpUrl);
  if (!safeUrl) return { tools: [] };

  const token = (bearerToken ?? store.getMcpAuthToken()).trim();
  let sessionId: string | undefined;
  let initialized = false;
  try {
    const init = await mcpJsonRpcRequest(
      safeUrl,
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'FocusDesk', version: '1.0.0' },
      },
      undefined,
      token,
    );
    sessionId = init.sessionId;
    initialized = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('(401)') || msg.includes('(403)')) {
      throw err;
    }
    // Some stateless HTTP MCP endpoints accept tools/list directly without initialize
  }

  if (initialized) {
    try {
      await mcpJsonRpcRequest(safeUrl, 'notifications/initialized', {}, sessionId, token, true);
    } catch {
      // Optional notification on some gateways
    }
  }

  const listRes = await mcpJsonRpcRequest(safeUrl, 'tools/list', {}, sessionId, token);
  const payload = listRes.result as { tools?: McpToolDefinition[] };
  return {
    tools: Array.isArray(payload?.tools) ? payload.tools : [],
    sessionId: listRes.sessionId || sessionId,
  };
}

export async function invokeMcpTool(
  mcpUrl: string,
  toolName: string,
  args: Record<string, unknown>,
  sessionId?: string,
  bearerToken?: string,
): Promise<unknown> {
  const safeUrl = validateMcpServerUrl(mcpUrl);
  const token = (bearerToken ?? store.getMcpAuthToken()).trim();
  const res = await mcpJsonRpcRequest(
    safeUrl,
    'tools/call',
    { name: toolName, arguments: args },
    sessionId,
    token,
  );
  return res.result;
}

