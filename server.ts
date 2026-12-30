import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  analyzeTelegramGroupForTasks,
  analyzeUploadedMeeting,
  handleTelegramDirectBotMessage,
  runAgentTurn,
} from './server/agent.ts';
import {
  buildGoogleOAuthUrl,
  createGoogleCalendarEventApi,
  createTodoistTaskApi,
  DEFAULT_OPENAI_BASE_URL,
  deleteGoogleCalendarEventApi,
  deleteTodoistTaskApi,
  deriveOpenAiCandidateBaseUrls,
  discoverMcpTools,
  discoverOpenAiBaseUrlFromMcp,
  exchangeGoogleAuthCode,
  fetchGoogleCalendarEvents,
  fetchOpenAiModels,
  fetchPublicGoogleDocument,
  fetchTodoistWorkspaceData,
  toggleTodoistTaskApi,
  transcribeAudioWithOpenAi,
  updateTodoistTaskApi,
  validateMcpServerUrl,
  validateOpenAiBaseUrl,
  verifyGoogleCalendarConnection,
  verifyOpenAiEcho,
  verifyWhisperOpenAiToken,
} from './server/integrations.ts';
import { extractTextFromUploadedFile } from './server/parsers.ts';
import { convertUsdToRub, getUsdToRubRate, roundDurationSec, setUsdToRubRate } from './server/pricing.ts';
import { indexContentIntoRag, searchRagChunks } from './server/rag.ts';
import { getNemotronStatus, startNemotronDownload } from './server/nemotron.ts';
import { encryptSecret, store } from './server/storage.ts';
import {
  getTelegramGroupMessages,
  listTelegramGroups,
  registerTelegramAiBridge,
  restartTelegramPolling,
  sendTelegramTextMessage,
  startTelegramPolling,
  stopTelegramPolling,
  syncTelegramProposalMessageStatus,
  syncTelegramUpdates,
  verifyTelegramBotConnection,
} from './server/telegram.ts';
import {
  attachLiveCallWebSocket,
  verifyCallConnection,
} from './server/liveCall.ts';
import {
  detectApiProvider,
  getDefaultEchoCheckModelId,
  isDialogModelId,
  isEchoCheckModelId,
  isEndpointConnectionMode,
  isReasoningEffort,
  normalizeCallModelId,
} from './src/models.ts';
import type {
  ChatMessage,
  ChatSession,
  DocumentItem,
  EndpointConnectionMode,
  ReasoningEffort,
} from './src/types.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  setUsdToRubRate(store.getPublicSettingsStatus().usdToRubRate ?? getUsdToRubRate());

  registerTelegramAiBridge({
    handleBotMessage: handleTelegramDirectBotMessage,
    analyzeGroupForTasks: analyzeTelegramGroupForTasks,
  });

  // =========================================================================
  // Bootstrap
  // =========================================================================
  app.get('/api/bootstrap', (_req, res) => {
    const db = store.getDb();
    res.json({
      settings: store.getPublicSettingsStatus(),
      chats: db.chats,
      messages: db.messages,
      suggestedTasks: db.suggestedTasks,
      documents: db.documents,
      meetings: db.meetings,
      logs: db.logs,
      ragChunkCount: store.getChunks().length,
    });
  });

  // =========================================================================
  // Settings & Verification
  // =========================================================================
  app.post('/api/settings/openai', async (req, res) => {
    const {
      apiKey,
      openaiBaseUrl,
      openaiModel,
      openaiCheckModel,
      mcpServerUrl,
      mcpAuthToken,
      clearMcpAuthToken,
    } = req.body as {
      apiKey?: string;
      openaiBaseUrl?: string;
      openaiModel?: string;
      openaiCheckModel?: string;
      mcpServerUrl?: string;
      mcpAuthToken?: string;
      clearMcpAuthToken?: boolean;
    };
    const db = store.getDb();
    const prevBaseUrl = store.getOpenAiBaseUrl();
    let baseUrlChanged = false;
    try {
      if (typeof mcpServerUrl === 'string') {
        db.settings.openaiMcpServerUrl = mcpServerUrl.trim()
          ? validateMcpServerUrl(mcpServerUrl)
          : '';
      }
      if (typeof apiKey === 'string' && apiKey.trim()) {
        db.settings.secrets.openaiApiKeyEnc = encryptSecret(apiKey.trim());
        db.settings.openaiVerified = false;
        db.settings.openaiVerifyMessage = 'Токен сохранён, ожидает проверки';
      }
      if (typeof mcpAuthToken === 'string' && mcpAuthToken.trim()) {
        db.settings.secrets.mcpAuthTokenEnc = encryptSecret(mcpAuthToken.trim());
      } else if (clearMcpAuthToken) {
        delete db.settings.secrets.mcpAuthTokenEnc;
      }
      if (typeof openaiBaseUrl === 'string') {
        const validatedUrl = validateOpenAiBaseUrl(openaiBaseUrl);
        if (validatedUrl !== prevBaseUrl) {
          baseUrlChanged = true;
          db.settings.openaiAvailableModels = [];
          db.settings.openaiVerified = false;
        }
        db.settings.openaiBaseUrl = validatedUrl;
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    if (typeof openaiModel === 'string' && isDialogModelId(openaiModel.trim())) {
      db.settings.openaiModel = openaiModel.trim();
    }
    if (typeof openaiCheckModel === 'string' && isEchoCheckModelId(openaiCheckModel.trim())) {
      db.settings.openaiCheckModel = openaiCheckModel.trim();
    }

    const activeKey = store.getOpenAiKey();
    const shouldTryMcpDiscovery =
      typeof openaiBaseUrl === 'string' ||
      typeof apiKey === 'string' ||
      typeof mcpServerUrl === 'string';
    if (
      shouldTryMcpDiscovery &&
      store.getOpenAiBaseUrl() === DEFAULT_OPENAI_BASE_URL &&
      db.settings.openaiMcpServerUrl &&
      activeKey &&
      !activeKey.startsWith('sk-')
    ) {
      const discovered = await discoverOpenAiBaseUrlFromMcp(
        db.settings.openaiMcpServerUrl,
        activeKey,
      );
      if (discovered) {
        if (discovered !== db.settings.openaiBaseUrl) {
          baseUrlChanged = true;
          db.settings.openaiAvailableModels = [];
        }
        db.settings.openaiBaseUrl = discovered;
      }
    }

    const effectiveBaseUrl = store.getOpenAiBaseUrl();
    if (
      activeKey &&
      (baseUrlChanged ||
        detectApiProvider(effectiveBaseUrl) === 'custom' ||
        !db.settings.openaiAvailableModels?.length)
    ) {
      try {
        await fetchOpenAiModels(activeKey, effectiveBaseUrl);
      } catch {
        // Optional model discovery if /models is unavailable
      }
    }

    store.saveDb();
    store.addLog({
      module: 'settings',
      actionType: 'Сохранение настроек OpenAI',
      decisionSummary: db.settings.openaiMcpServerUrl
        ? `Обновлены параметры OpenAI (${store.getOpenAiBaseUrl()}) и MCP (${db.settings.openaiMcpServerUrl})`
        : `Обновлены параметры доступа OpenAI (${store.getOpenAiBaseUrl()})`,
      reasoningSummary: 'Токены зашифрованы AES-256-GCM и сохранены исключительно на сервере.',
      toolsCalledRu: ['Сохранение настроек'],
      status: 'info',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.1,
      costUsd: 0,
    });
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.get('/api/settings/openai/models', async (_req, res) => {
    try {
      const models = await fetchOpenAiModels();
      res.json({ models, settings: store.getPublicSettingsStatus() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
        settings: store.getPublicSettingsStatus(),
      });
    }
  });

  app.post('/api/settings/model-preferences', (req, res) => {
    const { model, reasoningEffort } = req.body as {
      model?: string;
      reasoningEffort?: ReasoningEffort;
    };
    const db = store.getDb();
    const cleanModel =
      typeof model === 'string' && isDialogModelId(model.trim()) ? model.trim() : '';
    if (cleanModel) {
      db.settings.openaiModel = cleanModel;
    }
    if (isReasoningEffort(reasoningEffort)) {
      db.settings.reasoningEffort = reasoningEffort;
      if (cleanModel) {
        if (!db.settings.reasoningByModel) db.settings.reasoningByModel = {};
        db.settings.reasoningByModel[cleanModel] = reasoningEffort;
      }
    }
    store.saveDb();
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.post('/api/settings/currency-rate', (req, res) => {
    const raw = (req.body as { usdToRubRate?: unknown })?.usdToRubRate;
    const rate = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100000) {
      res.status(400).json({ error: 'Укажите корректный курс USD → RUB (от 0.01 до 100000)' });
      return;
    }
    const normalized = setUsdToRubRate(rate);
    const db = store.getDb();
    db.settings.usdToRubRate = normalized;
    store.saveDb();
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.post('/api/settings/call', (req, res) => {
    const {
      callModel,
      callEndpointMode,
      callBaseUrl,
      callApiKey,
      clearCallApiKey,
    } = req.body as {
      callModel?: string;
      callEndpointMode?: string;
      callBaseUrl?: string;
      callApiKey?: string;
      clearCallApiKey?: boolean;
    };
    const db = store.getDb();

    let targetModel = store.getActiveCallModelId();
    if (callModel !== undefined) {
      const normalized = normalizeCallModelId(callModel);
      if (!normalized) {
        res.status(400).json({ error: 'Неподдерживаемая модель звонка' });
        return;
      }
      targetModel = normalized;
      db.settings.callModel = normalized;
      store.syncActiveCallMirror();
    }

    const patch: {
      endpointMode?: EndpointConnectionMode;
      baseUrl?: string;
      verified?: boolean;
      verifyMessage?: string;
    } = {};

    if (isEndpointConnectionMode(callEndpointMode)) {
      patch.endpointMode = callEndpointMode;
      patch.verified = false;
    }

    if (typeof callBaseUrl === 'string') {
      const trimmedUrl = callBaseUrl.trim();
      try {
        patch.baseUrl = trimmedUrl ? validateOpenAiBaseUrl(trimmedUrl) : '';
        patch.verified = false;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }

    if (clearCallApiKey === true) {
      store.setCallApiKey(targetModel, null);
      patch.verified = false;
      patch.verifyMessage = 'Отдельный токен удалён';
    } else if (typeof callApiKey === 'string' && callApiKey.trim()) {
      store.setCallApiKey(targetModel, callApiKey.trim());
      patch.verified = false;
      patch.verifyMessage = 'Токен сохранён, ожидает проверки';
    }

    if (Object.keys(patch).length > 0) {
      store.updateCallConfig(targetModel, patch);
    }

    store.saveDb();
    const targetLabel = targetModel === 'gpt-live-1.1' ? 'GPT Live 1.1' : 'Gemini 4 Live';
    store.addLog({
      module: 'settings',
      actionType: 'Настройка модели для звонков',
      decisionSummary: `Сохранены параметры звонка (${targetLabel}, URL: ${store.getCallBaseUrl(targetModel)})`,
      reasoningSummary: 'Параметры голосового диалога в реальном времени сохранены.',
      toolsCalledRu: ['Сохранение настроек'],
      status: 'info',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.1,
      costUsd: 0,
    });
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.post('/api/settings/call/verify', async (req, res) => {
    const { callModel, callEndpointMode, callBaseUrl, callApiKey } = req.body as {
      callModel?: string;
      callEndpointMode?: string;
      callBaseUrl?: string;
      callApiKey?: string;
    };
    const db = store.getDb();

    let targetModel = store.getActiveCallModelId();
    if (callModel !== undefined) {
      const normalized = normalizeCallModelId(callModel);
      if (!normalized) {
        res.status(400).json({ ok: false, message: 'Неподдерживаемая модель звонка' });
        return;
      }
      targetModel = normalized;
      db.settings.callModel = normalized;
      store.syncActiveCallMirror();
    }

    const patch: {
      endpointMode?: EndpointConnectionMode;
      baseUrl?: string;
    } = {};

    if (isEndpointConnectionMode(callEndpointMode)) {
      patch.endpointMode = callEndpointMode;
    }

    if (typeof callBaseUrl === 'string') {
      const trimmedUrl = callBaseUrl.trim();
      try {
        patch.baseUrl = trimmedUrl ? validateOpenAiBaseUrl(trimmedUrl) : '';
      } catch (err) {
        res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }

    if (Object.keys(patch).length > 0) {
      store.updateCallConfig(targetModel, patch);
    }

    if (typeof callApiKey === 'string' && callApiKey.trim()) {
      store.setCallApiKey(targetModel, callApiKey.trim());
    }

    const result = await verifyCallConnection({ callModelOverride: targetModel });
    store.updateCallConfig(targetModel, {
      verified: result.ok,
      verifyMessage: result.message,
    });
    store.saveDb();
    res.status(result.ok ? 200 : 400).json({
      ...result,
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.post('/api/settings/openai/verify', async (req, res) => {
    const {
      apiKey,
      openaiBaseUrl,
      checkModel,
      mcpServerUrl,
      mcpAuthToken,
    } = req.body as {
      apiKey?: string;
      openaiBaseUrl?: string;
      checkModel?: string;
      mcpServerUrl?: string;
      mcpAuthToken?: string;
    };
    const db = store.getDb();
    const prevBaseUrl = store.getOpenAiBaseUrl();
    try {
      if (typeof apiKey === 'string' && apiKey.trim()) {
        db.settings.secrets.openaiApiKeyEnc = encryptSecret(apiKey.trim());
      }
      if (typeof checkModel === 'string' && isEchoCheckModelId(checkModel.trim())) {
        db.settings.openaiCheckModel = checkModel.trim();
      }
      if (typeof mcpAuthToken === 'string' && mcpAuthToken.trim()) {
        db.settings.secrets.mcpAuthTokenEnc = encryptSecret(mcpAuthToken.trim());
      }
      if (typeof mcpServerUrl === 'string') {
        db.settings.openaiMcpServerUrl = mcpServerUrl.trim()
          ? validateMcpServerUrl(mcpServerUrl)
          : '';
      }
      if (typeof openaiBaseUrl === 'string') {
        const validatedUrl = validateOpenAiBaseUrl(openaiBaseUrl);
        if (validatedUrl !== prevBaseUrl) {
          db.settings.openaiAvailableModels = [];
        }
        db.settings.openaiBaseUrl = validatedUrl;
      }
    } catch (err) {
      res.status(400).json({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    const keyToUse = store.getOpenAiKey();
    if (!keyToUse) {
      res.status(400).json({ ok: false, message: 'Введите API-токен' });
      return;
    }
    let baseUrlToUse = store.getOpenAiBaseUrl();
    const fallbackCheck = getDefaultEchoCheckModelId(
      baseUrlToUse,
      db.settings.openaiAvailableModels,
    );
    const modelToVerify = isEchoCheckModelId(db.settings.openaiCheckModel)
      ? db.settings.openaiCheckModel
      : fallbackCheck;
    db.settings.openaiCheckModel = modelToVerify;
    if (
      baseUrlToUse === DEFAULT_OPENAI_BASE_URL &&
      db.settings.openaiMcpServerUrl &&
      !keyToUse.startsWith('sk-')
    ) {
      const discovered = await discoverOpenAiBaseUrlFromMcp(
        db.settings.openaiMcpServerUrl,
        keyToUse,
      );
      if (discovered) {
        baseUrlToUse = discovered;
        db.settings.openaiBaseUrl = discovered;
      }
    }

    try {
      await fetchOpenAiModels(keyToUse, baseUrlToUse);
    } catch {
      // Optional model discovery if /models is supported
    }

    let result = await verifyOpenAiEcho(keyToUse, modelToVerify, baseUrlToUse);

    if (
      !result.ok &&
      result.statusCode === 401 &&
      baseUrlToUse === DEFAULT_OPENAI_BASE_URL &&
      db.settings.openaiMcpServerUrl
    ) {
      const candidates = deriveOpenAiCandidateBaseUrls(db.settings.openaiMcpServerUrl);
      for (const candidate of candidates) {
        try {
          await fetchOpenAiModels(keyToUse, candidate);
        } catch {
          // ignore
        }
        const retry = await verifyOpenAiEcho(keyToUse, modelToVerify, candidate);
        if (retry.ok) {
          baseUrlToUse = candidate;
          db.settings.openaiBaseUrl = candidate;
          result = retry;
          break;
        }
      }
    }

    let mcpSuffix = '';
    let mcpOk = true;
    if (db.settings.openaiMcpServerUrl) {
      try {
        const mcp = await discoverMcpTools(
          db.settings.openaiMcpServerUrl,
          store.getMcpAuthToken(),
        );
        mcpSuffix = ` | MCP подключен (инструментов: ${mcp.tools.length})`;
      } catch (err) {
        mcpOk = false;
        mcpSuffix = ` | Ошибка MCP: ${err instanceof Error ? err.message : String(err)}`;
      }
    }

    db.settings.openaiVerified = result.ok && mcpOk;
    db.settings.openaiVerifyMessage = `${result.message}${mcpSuffix}`;
    store.saveDb();
    res.json({
      ...result,
      ok: result.ok && mcpOk,
      message: db.settings.openaiVerifyMessage,
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.post('/api/settings/stt', (req, res) => {
    const {
      sttProvider,
      sttEndpointMode,
      sttBaseUrl,
      sttApiKey,
      clearSttApiKey,
    } = req.body as {
      sttProvider?: string;
      sttEndpointMode?: string;
      sttBaseUrl?: string;
      sttApiKey?: string;
      clearSttApiKey?: boolean;
    };
    const db = store.getDb();
    if (sttProvider === 'nemotron' || sttProvider === 'openai_whisper') {
      db.settings.sttProvider = sttProvider;
    }
    if (isEndpointConnectionMode(sttEndpointMode)) {
      db.settings.sttEndpointMode = sttEndpointMode;
      db.settings.sttOpenaiVerified = false;
    }
    if (typeof sttBaseUrl === 'string') {
      const trimmedUrl = sttBaseUrl.trim();
      try {
        db.settings.sttBaseUrl = trimmedUrl ? validateOpenAiBaseUrl(trimmedUrl) : '';
        db.settings.sttOpenaiVerified = false;
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }
    if (clearSttApiKey === true) {
      delete db.settings.secrets.sttOpenaiApiKeyEnc;
      db.settings.sttOpenaiVerified = false;
      db.settings.sttOpenaiVerifyMessage = 'Отдельный токен удалён';
    } else if (typeof sttApiKey === 'string' && sttApiKey.trim()) {
      db.settings.secrets.sttOpenaiApiKeyEnc = encryptSecret(sttApiKey.trim());
      db.settings.sttOpenaiVerified = false;
      db.settings.sttOpenaiVerifyMessage = 'Токен сохранён, ожидает проверки';
    }
    store.saveDb();
    store.addLog({
      module: 'settings',
      actionType: 'Настройка серверной речи (STT)',
      decisionSummary: `Сохранены параметры STT (${
        db.settings.sttProvider === 'openai_whisper'
          ? `OpenAI GPT-Transcribe, URL: ${store.getSttBaseUrl()}`
          : 'NVIDIA Nemotron'
      })`,
      reasoningSummary: 'Параметры серверной расшифровки речи сохранены.',
      toolsCalledRu: ['Сохранение настроек'],
      status: 'info',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.1,
      costUsd: 0,
    });
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.post('/api/settings/stt/verify', async (req, res) => {
    const { sttProvider, sttEndpointMode, sttBaseUrl, sttApiKey } = req.body as {
      sttProvider?: string;
      sttEndpointMode?: string;
      sttBaseUrl?: string;
      sttApiKey?: string;
    };
    const db = store.getDb();
    if (sttProvider === 'nemotron' || sttProvider === 'openai_whisper') {
      db.settings.sttProvider = sttProvider;
    }
    if (isEndpointConnectionMode(sttEndpointMode)) {
      db.settings.sttEndpointMode = sttEndpointMode;
    }
    if (typeof sttBaseUrl === 'string') {
      const trimmedUrl = sttBaseUrl.trim();
      try {
        db.settings.sttBaseUrl = trimmedUrl ? validateOpenAiBaseUrl(trimmedUrl) : '';
      } catch (err) {
        res.status(400).json({
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }
    if (typeof sttApiKey === 'string' && sttApiKey.trim()) {
      db.settings.secrets.sttOpenaiApiKeyEnc = encryptSecret(sttApiKey.trim());
    }
    const result = await verifyWhisperOpenAiToken();
    db.settings.sttOpenaiVerified = result.ok;
    db.settings.sttOpenaiVerifyMessage = result.message;
    store.saveDb();
    res.status(result.ok ? 200 : 400).json({
      ...result,
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.get('/api/settings/stt/nemotron/status', (_req, res) => {
    res.json({
      nemotronStatus: getNemotronStatus(),
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.post('/api/settings/stt/nemotron/download', (_req, res) => {
    const nemotronStatus = startNemotronDownload((ok, message) => {
      store.addLog({
        module: 'settings',
        actionType: ok
          ? 'Установка локальной модели Nemotron'
          : 'Ошибка загрузки Nemotron',
        decisionSummary: ok
          ? message
          : 'Не удалось скачать модель NVIDIA Nemotron',
        reasoningSummary: ok
          ? 'Файлы ONNX сохранены на сервере в data/models.'
          : message,
        toolsCalledRu: ['Загрузка NVIDIA Nemotron'],
        status: ok ? 'success' : 'error',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.1,
        costUsd: 0,
      });
    });
    res.json({
      nemotronStatus,
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.post('/api/settings/todoist', (req, res) => {
    const { token } = req.body as { token?: string };
    const db = store.getDb();
    if (typeof token === 'string' && token.trim()) {
      db.settings.secrets.todoistApiTokenEnc = encryptSecret(token.trim());
      db.settings.todoistVerified = false;
      db.settings.todoistVerifyMessage = 'Токен сохранён, ожидает проверки';
      store.saveDb();
      store.addLog({
        module: 'settings',
        actionType: 'Сохранение токена Todoist',
        decisionSummary: 'Токен Todoist сохранён на сервере',
        reasoningSummary: 'Ключ защищен серверным шифрованием.',
        toolsCalledRu: ['Сохранение настроек'],
        status: 'info',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.1,
        costUsd: 0,
      });
    }
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.post('/api/settings/todoist/verify', async (req, res) => {
    const { token } = req.body as { token?: string };
    const db = store.getDb();
    if (typeof token === 'string' && token.trim()) {
      db.settings.secrets.todoistApiTokenEnc = encryptSecret(token.trim());
    }
    const tokenToUse = store.getTodoistToken();
    if (!tokenToUse) {
      res.status(400).json({ ok: false, message: 'Введите токен Todoist' });
      return;
    }
    try {
      const data = await fetchTodoistWorkspaceData(tokenToUse);
      db.settings.todoistVerified = true;
      db.settings.todoistVerifyMessage = `Получено задач: ${data.tasks.length}, проектов: ${data.projects.length}`;
      store.saveDb();
      res.json({
        ok: true,
        message: db.settings.todoistVerifyMessage,
        projects: data.projects,
        tasks: data.tasks,
        settings: store.getPublicSettingsStatus(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      db.settings.todoistVerified = false;
      db.settings.todoistVerifyMessage = msg;
      store.saveDb();
      store.addLog({
        module: 'settings',
        actionType: 'Проверка Todoist API',
        decisionSummary: 'Ошибка проверки токена Todoist',
        reasoningSummary: msg,
        toolsCalledRu: ['Проверка доступа Todoist'],
        status: 'error',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.2,
        costUsd: 0,
      });
      res.status(400).json({
        ok: false,
        message: msg,
        settings: store.getPublicSettingsStatus(),
      });
    }
  });

  app.post('/api/settings/google', (req, res) => {
    const { clientId, clientSecret, redirectUri } = req.body as {
      clientId?: string;
      clientSecret?: string;
      redirectUri?: string;
    };
    const db = store.getDb();
    if (typeof clientId === 'string') db.settings.googleClientId = clientId.trim();
    if (typeof clientSecret === 'string' && clientSecret.trim()) {
      db.settings.secrets.googleClientSecretEnc = encryptSecret(clientSecret.trim());
    }
    if (typeof redirectUri === 'string' && redirectUri.trim()) {
      db.settings.googleRedirectUri = redirectUri.trim();
    }
    store.saveDb();
    store.addLog({
      module: 'settings',
      actionType: 'Сохранение настроек Google Calendar',
      decisionSummary: 'Параметры Google OAuth сохранены на сервере',
      reasoningSummary: `Client ID и Redirect URI (${db.settings.googleRedirectUri}) обновлены.`,
      toolsCalledRu: ['Сохранение настроек'],
      status: 'info',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.1,
      costUsd: 0,
    });
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.get('/api/settings/google/auth-url', (_req, res) => {
    try {
      const url = buildGoogleOAuthUrl();
      res.json({ url });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/settings/google/verify', async (_req, res) => {
    const result = await verifyGoogleCalendarConnection();
    res.status(result.ok ? 200 : 400).json({
      ...result,
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.post('/api/settings/telegram', (req, res) => {
    const { botName, token } = req.body as {
      botName?: string;
      token?: string;
    };
    const db = store.getDb();
    let tokenChanged = false;
    if (typeof botName === 'string') {
      db.settings.telegramBotName = botName.trim();
    }
    if (typeof token === 'string' && token.trim()) {
      db.settings.secrets.telegramBotTokenEnc = encryptSecret(token.trim());
      db.settings.telegramVerified = false;
      db.settings.telegramVerifyMessage = 'Токен сохранён, ожидает проверки';
      tokenChanged = true;
    }
    store.saveDb();
    if (tokenChanged) {
      restartTelegramPolling();
    }
    store.addLog({
      module: 'settings',
      actionType: 'Сохранение настроек Telegram-бота',
      decisionSummary: db.settings.telegramBotName
        ? `Обновлены параметры Telegram-бота (${db.settings.telegramBotName})`
        : 'Обновлены параметры Telegram-бота',
      reasoningSummary: 'Токен бота зашифрован AES-256-GCM и сохранён исключительно на сервере.',
      toolsCalledRu: ['Сохранение настроек Telegram'],
      status: 'info',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.1,
      costUsd: 0,
    });
    res.json({ settings: store.getPublicSettingsStatus() });
  });

  app.post('/api/settings/telegram/verify', async (req, res) => {
    const { botName, token } = req.body as {
      botName?: string;
      token?: string;
    };
    const db = store.getDb();
    if (typeof botName === 'string') {
      db.settings.telegramBotName = botName.trim();
    }
    if (typeof token === 'string' && token.trim()) {
      db.settings.secrets.telegramBotTokenEnc = encryptSecret(token.trim());
      store.saveDb();
    }
    const result = await verifyTelegramBotConnection({
      botName: typeof botName === 'string' ? botName : undefined,
      token: typeof token === 'string' && token.trim() ? token.trim() : undefined,
    });
    res.status(result.ok ? 200 : 400).json({
      ...result,
      settings: store.getPublicSettingsStatus(),
    });
  });

  app.get(['/auth/google/callback', '/auth/google/callback/'], async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    if (errParam || !code) {
      const msg = escapeHtml(errParam || 'Отсутствует код авторизации Google');
      res.status(400).send(`
        <html><body style="font-family:sans-serif;padding:24px;">
          <p>Ошибка авторизации Google: ${msg}</p>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'GOOGLE_OAUTH_ERROR', message: ${JSON.stringify(msg)} }, '*');
            }
          </script>
        </body></html>
      `);
      return;
    }
    try {
      await exchangeGoogleAuthCode(code);
      res.send(`
        <html><body style="font-family:sans-serif;padding:24px;">
          <p>Google Calendar успешно подключен. Окно закроется автоматически.</p>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'GOOGLE_OAUTH_SUCCESS' }, '*');
              window.close();
            } else {
              window.location.href = '/';
            }
          </script>
        </body></html>
      `);
    } catch (err) {
      const msg = escapeHtml(err instanceof Error ? err.message : String(err));
      res.status(500).send(`
        <html><body style="font-family:sans-serif;padding:24px;">
          <p>Не удалось завершить авторизацию: ${msg}</p>
        </body></html>
      `);
    }
  });

  // =========================================================================
  // Chats & Agent & Voice & Forms
  // =========================================================================
  app.post('/api/chats', (req, res) => {
    const { title } = req.body as { title?: string };
    const db = store.getDb();
    const now = new Date().toISOString();
    const chat: ChatSession = {
      id: `chat-${crypto.randomUUID().slice(0, 8)}`,
      title: title?.trim() || 'Новый чат',
      kind: 'general',
      autoTitled: Boolean(title?.trim()),
      createdAt: now,
      updatedAt: now,
    };
    db.chats.unshift(chat);
    db.messages[chat.id] = [];
    store.saveDb();
    res.json({ chat });
  });

  app.patch('/api/chats/:id', (req, res) => {
    const { title } = req.body as { title?: string };
    const db = store.getDb();
    const chat = db.chats.find((c) => c.id === req.params.id);
    if (!chat) {
      res.status(404).json({ error: 'Чат не найден' });
      return;
    }
    if (title?.trim()) {
      chat.title = title.trim();
      chat.autoTitled = true;
      chat.updatedAt = new Date().toISOString();
      store.saveDb();
    }
    res.json({ chat });
  });

  app.delete('/api/chats/:id', (req, res) => {
    const db = store.getDb();
    const chat = db.chats.find((c) => c.id === req.params.id);
    if (!chat || chat.kind === 'tool') {
      res.status(400).json({ error: 'Нельзя удалить системный чат инструмента' });
      return;
    }
    db.chats = db.chats.filter((c) => c.id !== req.params.id);
    delete db.messages[req.params.id];
    store.saveDb();
    res.json({ ok: true });
  });

  app.post('/api/chats/:id/messages', async (req, res) => {
    const { text, language, model, reasoningEffort, selectedTelegramChatId } = req.body as {
      text?: string;
      language?: 'ru' | 'en';
      model?: string;
      reasoningEffort?: ReasoningEffort;
      selectedTelegramChatId?: number;
    };
    const db = store.getDb();
    const chat = db.chats.find((c) => c.id === req.params.id);
    if (!chat) {
      res.status(404).json({ error: 'Чат не найден' });
      return;
    }
    const cleanText = (text || '').trim();
    if (!cleanText) {
      res.status(400).json({ error: 'Пустое сообщение' });
      return;
    }

    const cleanModel =
      typeof model === 'string' && isDialogModelId(model.trim()) ? model.trim() : '';
    if (cleanModel) {
      db.settings.openaiModel = cleanModel;
    }
    if (isReasoningEffort(reasoningEffort)) {
      db.settings.reasoningEffort = reasoningEffort;
      if (cleanModel) {
        if (!db.settings.reasoningByModel) db.settings.reasoningByModel = {};
        db.settings.reasoningByModel[cleanModel] = reasoningEffort;
      }
    }

    if (!db.messages[chat.id]) db.messages[chat.id] = [];
    const userMessage: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      chatId: chat.id,
      role: 'user',
      content: cleanText,
      createdAt: new Date().toISOString(),
    };
    db.messages[chat.id].push(userMessage);
    chat.updatedAt = new Date().toISOString();

    const parsedTgChatId =
      typeof selectedTelegramChatId === 'number' && Number.isSafeInteger(selectedTelegramChatId)
        ? selectedTelegramChatId
        : undefined;

    try {
      const result = await runAgentTurn({
        chat,
        userText: cleanText,
        language: language === 'en' ? 'en' : 'ru',
        model: typeof model === 'string' ? model.trim() : undefined,
        reasoningEffort: isReasoningEffort(reasoningEffort) ? reasoningEffort : undefined,
        selectedTelegramChatId: parsedTgChatId,
        excludeMessageId: userMessage.id,
      });
      db.messages[chat.id].push(result.assistantMessage);
      chat.updatedAt = new Date().toISOString();
      store.saveDb();
      res.json({
        userMessage,
        assistantMessage: result.assistantMessage,
        chat,
        mutatedState: result.mutatedState,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const errReply: ChatMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        chatId: chat.id,
        role: 'assistant',
        content: `Ошибка запроса к OpenAI API: ${errMsg}`,
        createdAt: new Date().toISOString(),
        reasoningSteps: [
          {
            id: 'rs-err',
            stepTitle: 'Вызов OpenAI API',
            toolNameRu: 'Запрос к модели OpenAI',
            thought: 'Возникла ошибка при обращении к OpenAI.',
            outcome: errMsg,
          },
        ],
      };
      db.messages[chat.id].push(errReply);
      const errModule =
        chat.kind === 'tool' && chat.toolId
          ? (chat.toolId as 'tasks' | 'calendar' | 'documents' | 'meetings' | 'telegram')
          : 'chat';
      store.addLog({
        module: errModule,
        actionType: 'Ошибка ответа OpenAI',
        decisionSummary: `Сбой диалога «${chat.title}»`,
        reasoningSummary: errMsg,
        toolsCalledRu: ['Запрос к модели OpenAI'],
        status: 'error',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.2,
        costUsd: 0,
      });
      store.saveDb();
      res.json({ userMessage, assistantMessage: errReply, chat, mutatedState: false });
    }
  });

  app.post('/api/chats/:id/messages/stream', async (req, res) => {
    const { text, language, model, reasoningEffort, selectedTelegramChatId } = req.body as {
      text?: string;
      language?: 'ru' | 'en';
      model?: string;
      reasoningEffort?: ReasoningEffort;
      selectedTelegramChatId?: number;
    };
    const db = store.getDb();
    const chat = db.chats.find((c) => c.id === req.params.id);
    if (!chat) {
      res.status(404).json({ error: 'Чат не найден' });
      return;
    }
    const cleanText = (text || '').trim();
    if (!cleanText) {
      res.status(400).json({ error: 'Пустое сообщение' });
      return;
    }

    const cleanModel =
      typeof model === 'string' && isDialogModelId(model.trim()) ? model.trim() : '';
    if (cleanModel) {
      db.settings.openaiModel = cleanModel;
    }
    if (isReasoningEffort(reasoningEffort)) {
      db.settings.reasoningEffort = reasoningEffort;
      if (cleanModel) {
        if (!db.settings.reasoningByModel) db.settings.reasoningByModel = {};
        db.settings.reasoningByModel[cleanModel] = reasoningEffort;
      }
    }

    if (!db.messages[chat.id]) db.messages[chat.id] = [];
    const userMessage: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      chatId: chat.id,
      role: 'user',
      content: cleanText,
      createdAt: new Date().toISOString(),
    };
    db.messages[chat.id].push(userMessage);
    chat.updatedAt = new Date().toISOString();
    store.saveDb();

    const parsedTgChatId =
      typeof selectedTelegramChatId === 'number' && Number.isSafeInteger(selectedTelegramChatId)
        ? selectedTelegramChatId
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
      }
    });

    const writeEvent = (payload: Record<string, unknown>) => {
      if (closed || res.writableEnded || res.destroyed) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const streamMessageId = `stream-${crypto.randomUUID().slice(0, 8)}`;
    writeEvent({
      type: 'start',
      userMessage,
      streamMessageId,
    });

    try {
      const result = await runAgentTurn({
        chat,
        userText: cleanText,
        language: language === 'en' ? 'en' : 'ru',
        model: typeof model === 'string' ? model.trim() : undefined,
        reasoningEffort: isReasoningEffort(reasoningEffort) ? reasoningEffort : undefined,
        selectedTelegramChatId: parsedTgChatId,
        excludeMessageId: userMessage.id,
        onStreamEvent: (ev) => {
          writeEvent(ev as unknown as Record<string, unknown>);
        },
      });
      db.messages[chat.id].push(result.assistantMessage);
      chat.updatedAt = new Date().toISOString();
      store.saveDb();
      writeEvent({
        type: 'done',
        userMessage,
        assistantMessage: result.assistantMessage,
        chat,
        mutatedState: result.mutatedState,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const errReply: ChatMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        chatId: chat.id,
        role: 'assistant',
        content: `Ошибка запроса к API: ${errMsg}`,
        createdAt: new Date().toISOString(),
        reasoningSteps: [
          {
            id: 'rs-err',
            stepTitle: 'Вызов API модели',
            toolNameRu: 'Запрос к модели',
            thought: 'Возникла ошибка при обращении к модели.',
            outcome: errMsg,
          },
        ],
      };
      db.messages[chat.id].push(errReply);
      const errModule =
        chat.kind === 'tool' && chat.toolId
          ? (chat.toolId as 'tasks' | 'calendar' | 'documents' | 'meetings' | 'telegram')
          : 'chat';
      store.addLog({
        module: errModule,
        actionType: 'Ошибка ответа модели',
        decisionSummary: `Сбой диалога «${chat.title}»`,
        reasoningSummary: errMsg,
        toolsCalledRu: ['Запрос к модели'],
        status: 'error',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.2,
        costUsd: 0,
      });
      store.saveDb();
      writeEvent({
        type: 'error',
        userMessage,
        assistantMessage: errReply,
        chat,
        mutatedState: false,
      });
    } finally {
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  });

  app.post('/api/chats/:id/forms/:formId', async (req, res) => {
    const { action, values } = req.body as {
      action: 'submit' | 'cancel';
      values?: Record<string, string | number | boolean>;
    };
    const db = store.getDb();
    const chat = db.chats.find((c) => c.id === req.params.id);
    const list = db.messages[req.params.id] || [];
    const targetMsg = list.find((m) => m.form?.formId === req.params.formId);
    if (!chat || !targetMsg?.form) {
      res.status(404).json({ error: 'Форма не найдена' });
      return;
    }

    if (action === 'cancel') {
      targetMsg.form.cancelled = true;
      const cancelReply: ChatMessage = {
        id: `msg-${crypto.randomUUID().slice(0, 8)}`,
        chatId: chat.id,
        role: 'assistant',
        content: `Действие «${targetMsg.form.title}» отменено.`,
        createdAt: new Date().toISOString(),
      };
      list.push(cancelReply);
      store.saveDb();
      res.json({ updatedMessage: targetMsg, replyMessage: cancelReply, mutatedState: false });
      return;
    }

    const vals = values || {};
    targetMsg.form.submitted = true;
    targetMsg.form.submittedValues = vals;

    let replyContent = 'Форма подтверждена и выполнена.';
    let mutatedState = false;
    const actionType = targetMsg.form.actionType;

    try {
      if (
        actionType === 'create_document' ||
        actionType === 'create_document_from_meeting'
      ) {
        const title = String(vals.title || 'Новый документ');
        const docType = vals.docType === 'rich' ? 'rich' : 'text';
        const content = String(vals.content || '');
        const doc: DocumentItem = {
          id: `doc-${crypto.randomUUID().slice(0, 8)}`,
          title,
          sourceType: docType,
          mimeType: docType === 'rich' ? 'text/html' : 'text/plain',
          content,
          richHtml:
            docType === 'rich'
              ? `<p>${content.replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`
              : undefined,
          chunkCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const { chunkCount } = await indexContentIntoRag({
          sourceType: 'document',
          sourceId: doc.id,
          sourceTitle: doc.title,
          text: `${doc.title}\n${doc.content}`,
        });
        doc.chunkCount = chunkCount;
        db.documents.unshift(doc);
        mutatedState = true;
        replyContent = `Документ «${doc.title}» создан в разделе «Документы» и проиндексирован в RAG (${chunkCount} чанков).`;
      } else if (actionType === 'create_task') {
        const created = await createTodoistTaskApi({
          content: String(vals.content || vals.title || 'Новая задача'),
          description: vals.description ? String(vals.description) : undefined,
          project_id: vals.project_id ? String(vals.project_id) : undefined,
          priority: vals.priority ? (Number(vals.priority) as 1 | 2 | 3 | 4) : 3,
          due_date: vals.due_date ? String(vals.due_date) : undefined,
        });
        mutatedState = true;
        replyContent = `Задача «${created.content}» создана в Todoist.`;
      } else if (actionType === 'create_event') {
        const created = await createGoogleCalendarEventApi({
          summary: String(vals.summary || vals.title || 'Встреча'),
          description: vals.description ? String(vals.description) : undefined,
          start: String(vals.start),
          end: String(vals.end),
        });
        mutatedState = true;
        replyContent = `Встреча «${created.summary}» добавлена в Google Календарь.`;
      } else {
        replyContent = `Подтверждено: ${targetMsg.form.title} (${Object.entries(vals)
          .map(([k, v]) => `${k}: ${String(v)}`)
          .join(', ')})`;
      }

      store.addLog({
        module: 'chat',
        actionType: `Подтверждение формы (${targetMsg.form.title})`,
        decisionSummary: replyContent,
        reasoningSummary: 'Пользователь подтвердил интерактивную форму агента.',
        toolsCalledRu: ['Выполнение интерактивной формы'],
        status: 'success',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.2,
        costUsd: 0,
      });
    } catch (err) {
      replyContent = `Не удалось выполнить форму: ${err instanceof Error ? err.message : String(err)}`;
      targetMsg.form.submitted = false;
    }

    const replyMessage: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      chatId: chat.id,
      role: 'assistant',
      content: replyContent,
      createdAt: new Date().toISOString(),
    };
    list.push(replyMessage);
    store.saveDb();
    res.json({ updatedMessage: targetMsg, replyMessage, mutatedState });
  });

  app.post('/api/voice/transcribe', upload.single('audio'), async (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'Аудиофайл не получен' });
      return;
    }
    try {
      const result = await transcribeAudioWithOpenAi(
        req.file.buffer,
        req.file.originalname || 'dictation.webm',
        req.file.mimetype || 'audio/webm',
      );
      res.json({
        text: result.text,
        durationSec: result.durationSec,
        costRub: convertUsdToRub(result.costUsd),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // =========================================================================
  // Todoist API v1 & Suggested Tasks
  // =========================================================================
  app.get('/api/todoist/data', async (_req, res) => {
    const token = store.getTodoistToken();
    if (!token) {
      res.json({ configured: false, projects: [], tasks: [] });
      return;
    }
    try {
      const data = await fetchTodoistWorkspaceData(token);
      res.json({ configured: true, projects: data.projects, tasks: data.tasks });
    } catch (err) {
      res.status(400).json({
        configured: true,
        error: err instanceof Error ? err.message : String(err),
        projects: [],
        tasks: [],
      });
    }
  });

  app.post('/api/todoist/tasks', async (req, res) => {
    try {
      const task = await createTodoistTaskApi(req.body);
      res.json({ task });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch('/api/todoist/tasks/:id', async (req, res) => {
    try {
      const task = await updateTodoistTaskApi(req.params.id, req.body);
      res.json({ task });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/todoist/tasks/:id/toggle', async (req, res) => {
    try {
      const { complete } = req.body as { complete: boolean };
      await toggleTodoistTaskApi(req.params.id, Boolean(complete));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/todoist/tasks/:id', async (req, res) => {
    try {
      await deleteTodoistTaskApi(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/suggested-tasks/:id/create', async (req, res) => {
    const db = store.getDb();
    const item = db.suggestedTasks.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Предложенная задача не найдена' });
      return;
    }
    const { title, description, projectId, priority, dueDate } = req.body as {
      title?: string;
      description?: string;
      projectId?: string;
      priority?: 1 | 2 | 3 | 4;
      dueDate?: string;
    };
    try {
      const created = await createTodoistTaskApi({
        content: title?.trim() || item.title,
        description: description !== undefined ? description : item.description,
        project_id: projectId || undefined,
        priority: priority || item.priority,
        due_date: dueDate || item.dueDate || undefined,
      });
      item.status = 'created';
      item.createdTaskId = created.id;
      if (title?.trim()) item.title = title.trim();
      if (description !== undefined) item.description = description;
      if (priority) item.priority = priority;
      if (dueDate) item.dueDate = dueDate;
      store.saveDb();
      await syncTelegramProposalMessageStatus(item);
      res.json({ suggestedTask: item, createdTask: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/suggested-tasks/:id/dismiss', async (req, res) => {
    const db = store.getDb();
    const item = db.suggestedTasks.find((s) => s.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Предложенная задача не найдена' });
      return;
    }
    item.status = 'dismissed';
    store.saveDb();
    await syncTelegramProposalMessageStatus(item);
    res.json({ suggestedTask: item });
  });

  // =========================================================================
  // Telegram Groups, Messages & AI Bot Integration
  // =========================================================================
  const parseTelegramChatIdParam = (raw: unknown): number | null => {
    const str = String(raw ?? '').trim();
    if (!/^-?\d{1,20}$/.test(str)) return null;
    const n = Number(str);
    return Number.isSafeInteger(n) ? n : null;
  };

  app.get('/api/telegram/state', (req, res) => {
    const db = store.getDb();
    const groups = listTelegramGroups();
    const reqChatId =
      req.query.chatId !== undefined ? parseTelegramChatIdParam(req.query.chatId) : null;
    if (req.query.chatId !== undefined && reqChatId === null) {
      res.status(400).json({ error: 'Некорректный идентификатор Telegram-группы' });
      return;
    }
    const selectedChatId =
      reqChatId !== null && groups.some((g) => g.chatId === reqChatId)
        ? reqChatId
        : reqChatId !== null
          ? reqChatId
          : groups[0]?.chatId ?? null;

    res.json({
      configured: Boolean(store.getTelegramToken()),
      verified: Boolean(db.settings.telegramVerified),
      botName: db.settings.telegramBotName || '',
      botUsername: db.settings.telegramBotUsername || '',
      groups,
      selectedChatId,
      messages: selectedChatId !== null ? getTelegramGroupMessages(selectedChatId) : [],
      suggestedTasks: db.suggestedTasks,
      ragChunkCount: store.getChunks().length,
    });
  });

  app.post('/api/telegram/sync', async (req, res) => {
    if (!store.getTelegramToken()) {
      res.status(400).json({ ok: false, error: 'Токен Telegram-бота не настроен' });
      return;
    }
    const bodyChatId =
      (req.body as { chatId?: unknown })?.chatId !== undefined
        ? parseTelegramChatIdParam((req.body as { chatId?: unknown }).chatId)
        : null;
    try {
      const syncResult = await syncTelegramUpdates({ waitTimeoutSec: 0 });
      const db = store.getDb();
      const groups = listTelegramGroups();
      const selectedChatId =
        bodyChatId !== null ? bodyChatId : groups[0]?.chatId ?? null;
      res.json({
        ok: true,
        ...syncResult,
        groups,
        selectedChatId,
        messages: selectedChatId !== null ? getTelegramGroupMessages(selectedChatId) : [],
        suggestedTasks: db.suggestedTasks,
        ragChunkCount: store.getChunks().length,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/telegram/groups/:chatId/send', async (req, res) => {
    if (!store.getTelegramToken()) {
      res.status(400).json({ ok: false, error: 'Токен Telegram-бота не настроен' });
      return;
    }
    const chatId = parseTelegramChatIdParam(req.params.chatId);
    if (chatId === null) {
      res.status(400).json({ ok: false, error: 'Некорректный ID Telegram-группы' });
      return;
    }
    const { text, viaAgent, language, model, reasoningEffort } = req.body as {
      text?: string;
      viaAgent?: boolean;
      language?: 'ru' | 'en';
      model?: string;
      reasoningEffort?: ReasoningEffort;
    };
    const cleanText = (text || '').trim();
    if (!cleanText) {
      res.status(400).json({ ok: false, error: 'Введите текст сообщения' });
      return;
    }

    const db = store.getDb();
    try {
      if (viaAgent) {
        const tgChat =
          db.chats.find((c) => c.id === 'tool-telegram') ||
          db.chats.find((c) => c.kind === 'tool' && c.toolId === 'telegram');
        if (!tgChat) {
          res.status(500).json({ ok: false, error: 'Системный чат Telegram не найден' });
          return;
        }
        if (!db.messages[tgChat.id]) db.messages[tgChat.id] = [];

        const groupTitle =
          (db.telegramGroups || []).find((g) => g.chatId === chatId)?.title ||
          `Чат ${chatId}`;
        const userMessage: ChatMessage = {
          id: `msg-${crypto.randomUUID().slice(0, 8)}`,
          chatId: tgChat.id,
          role: 'user',
          content: `[Telegram · ${groupTitle}] ${cleanText}`,
          createdAt: new Date().toISOString(),
        };
        db.messages[tgChat.id].push(userMessage);
        tgChat.updatedAt = new Date().toISOString();

        const agentInstruction = [
          `Пользователь работает с Telegram-группой «${groupTitle}» (chatId: ${chatId}) и просит выполнить следующее сообщение/поручение:`,
          cleanText,
          'Если пользователь просит написать/отправить сообщение в группу или ответить участникам — вызови send_telegram_message для указанного chatId. Если просит предложить задачу с кнопками — вызови propose_telegram_task. Если просит проанализировать переписку или ответить на вопрос — используй read_telegram_messages и search_knowledge_base.',
        ].join('\n');

        const result = await runAgentTurn({
          chat: tgChat,
          userText: agentInstruction,
          language: language === 'en' ? 'en' : 'ru',
          model: typeof model === 'string' && isDialogModelId(model.trim()) ? model.trim() : undefined,
          reasoningEffort: isReasoningEffort(reasoningEffort) ? reasoningEffort : undefined,
          selectedTelegramChatId: chatId,
          excludeMessageId: userMessage.id,
        });
        db.messages[tgChat.id].push(result.assistantMessage);
        tgChat.updatedAt = new Date().toISOString();
        store.saveDb();

        res.json({
          ok: true,
          groups: listTelegramGroups(),
          messages: getTelegramGroupMessages(chatId),
          assistantMessage: result.assistantMessage,
          telegramChatMessages: db.messages[tgChat.id],
          suggestedTasks: db.suggestedTasks,
          mutatedState: result.mutatedState,
          ragChunkCount: store.getChunks().length,
        });
        return;
      }

      const sent = await sendTelegramTextMessage({
        chatId,
        text: cleanText,
      });
      const groupTitle =
        (db.telegramGroups || []).find((g) => g.chatId === chatId)?.title ||
        `Чат ${chatId}`;
      store.addLog({
        module: 'telegram',
        actionType: 'Отправка сообщения в Telegram',
        decisionSummary: `Бот отправил сообщение в «${groupTitle}»`,
        reasoningSummary: cleanText.slice(0, 180),
        toolsCalledRu: ['Отправка сообщения Telegram'],
        status: 'success',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.2,
        costUsd: 0,
      });
      res.json({
        ok: true,
        groups: listTelegramGroups(),
        messages: getTelegramGroupMessages(chatId),
        sentItem: sent.item,
        suggestedTasks: db.suggestedTasks,
        ragChunkCount: store.getChunks().length,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/telegram/groups/:chatId/analyze', async (req, res) => {
    const chatId = parseTelegramChatIdParam(req.params.chatId);
    if (chatId === null) {
      res.status(400).json({ ok: false, error: 'Некорректный ID Telegram-группы' });
      return;
    }
    try {
      const proposedTasks = await analyzeTelegramGroupForTasks(chatId, {
        onlyUnanalyzed: false,
        sendProposalsToTelegram: true,
      });
      const db = store.getDb();
      res.json({
        ok: true,
        proposedTasks,
        groups: listTelegramGroups(),
        messages: getTelegramGroupMessages(chatId),
        suggestedTasks: db.suggestedTasks,
        ragChunkCount: store.getChunks().length,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // =========================================================================
  // Google Calendar API v3
  // =========================================================================
  app.get('/api/calendar/events', async (req, res) => {
    const creds = store.getGoogleCredentials();
    if (!creds.accessToken && !creds.refreshToken) {
      res.json({ configured: false, events: [] });
      return;
    }
    const timeMin =
      typeof req.query.timeMin === 'string'
        ? req.query.timeMin
        : new Date(Date.now() - 7 * 86_400_000).toISOString();
    const timeMax =
      typeof req.query.timeMax === 'string'
        ? req.query.timeMax
        : new Date(Date.now() + 14 * 86_400_000).toISOString();

    try {
      const events = await fetchGoogleCalendarEvents(timeMin, timeMax);
      // Index calendar events snapshot into RAG so agent can reason over schedule
      if (events.length > 0) {
        const calText = events
          .map(
            (e) =>
              `Встреча: ${e.summary} | Начало: ${e.start} | Конец: ${e.end}${e.description ? ` | Описание: ${e.description}` : ''}`,
          )
          .join('\n');
        await indexContentIntoRag({
          sourceType: 'calendar',
          sourceId: 'google-calendar-week',
          sourceTitle: 'События Google Календаря',
          text: calText,
        });
      }
      res.json({ configured: true, events });
    } catch (err) {
      res.status(400).json({
        configured: true,
        error: err instanceof Error ? err.message : String(err),
        events: [],
      });
    }
  });

  app.post('/api/calendar/events', async (req, res) => {
    try {
      const event = await createGoogleCalendarEventApi(req.body);
      res.json({ event });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/calendar/events/:id', async (req, res) => {
    try {
      await deleteGoogleCalendarEventApi(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // =========================================================================
  // Documents & RAG
  // =========================================================================
  app.post('/api/documents', async (req, res) => {
    const { title, sourceType, content, richHtml } = req.body as {
      title?: string;
      sourceType?: 'text' | 'rich';
      content?: string;
      richHtml?: string;
    };
    const db = store.getDb();
    const now = new Date().toISOString();
    const doc: DocumentItem = {
      id: `doc-${crypto.randomUUID().slice(0, 8)}`,
      title: title?.trim() || 'Новый документ',
      sourceType: sourceType === 'rich' ? 'rich' : 'text',
      mimeType: sourceType === 'rich' ? 'text/html' : 'text/plain',
      content: content || '',
      richHtml: richHtml || undefined,
      chunkCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    const { chunkCount } = await indexContentIntoRag({
      sourceType: 'document',
      sourceId: doc.id,
      sourceTitle: doc.title,
      text: `${doc.title}\n${doc.content}`,
    });
    doc.chunkCount = chunkCount;
    db.documents.unshift(doc);
    store.saveDb();
    res.json({ document: doc, ragChunkCount: store.getChunks().length });
  });

  app.put('/api/documents/:id', async (req, res) => {
    const db = store.getDb();
    const doc = db.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Документ не найден' });
      return;
    }
    const { title, content, richHtml } = req.body as {
      title?: string;
      content?: string;
      richHtml?: string;
    };
    if (title !== undefined) doc.title = title;
    if (content !== undefined) doc.content = content;
    if (richHtml !== undefined) doc.richHtml = richHtml;
    doc.updatedAt = new Date().toISOString();
    const { chunkCount } = await indexContentIntoRag({
      sourceType: 'document',
      sourceId: doc.id,
      sourceTitle: doc.title,
      text: `${doc.title}\n${doc.content}`,
    });
    doc.chunkCount = chunkCount;
    store.saveDb();
    res.json({ document: doc, ragChunkCount: store.getChunks().length });
  });

  app.delete('/api/documents/:id', (req, res) => {
    const db = store.getDb();
    db.documents = db.documents.filter((d) => d.id !== req.params.id);
    store.removeChunksForSource('document', req.params.id);
    store.saveDb();
    res.json({ ok: true, ragChunkCount: store.getChunks().length });
  });

  app.post('/api/documents/upload', upload.array('files', 10), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Файлы не выбраны' });
      return;
    }
    const db = store.getDb();
    const created: DocumentItem[] = [];
    for (const f of files) {
      const origName = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const text = await extractTextFromUploadedFile(f.buffer, origName, f.mimetype);
      const now = new Date().toISOString();
      const doc: DocumentItem = {
        id: `doc-${crypto.randomUUID().slice(0, 8)}`,
        title: origName,
        sourceType: 'file',
        mimeType: f.mimetype,
        content: text || '(Пустой или нераспознанный текст)',
        chunkCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      const { chunkCount } = await indexContentIntoRag({
        sourceType: 'document',
        sourceId: doc.id,
        sourceTitle: doc.title,
        text: `${doc.title}\n${doc.content}`,
      });
      doc.chunkCount = chunkCount;
      db.documents.unshift(doc);
      created.push(doc);
    }
    store.saveDb();
    res.json({ documents: created, ragChunkCount: store.getChunks().length });
  });

  app.post('/api/documents/google-link', async (req, res) => {
    const { url } = req.body as { url?: string };
    if (!url?.trim()) {
      res.status(400).json({ error: 'Укажите ссылку на Google Документ/Таблицу/Презентацию' });
      return;
    }
    try {
      const fetched = await fetchPublicGoogleDocument(url);
      const db = store.getDb();
      const now = new Date().toISOString();
      const doc: DocumentItem = {
        id: `doc-${crypto.randomUUID().slice(0, 8)}`,
        title: fetched.title,
        sourceType: fetched.kind,
        sourceUrl: fetched.canonicalUrl,
        content: fetched.content,
        chunkCount: 0,
        lastSyncedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      const { chunkCount } = await indexContentIntoRag({
        sourceType: 'document',
        sourceId: doc.id,
        sourceTitle: doc.title,
        text: `${doc.title}\n${doc.content}`,
      });
      doc.chunkCount = chunkCount;
      db.documents.unshift(doc);
      store.saveDb();
      res.json({ document: doc, ragChunkCount: store.getChunks().length });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/documents/:id/sync', async (req, res) => {
    const db = store.getDb();
    const doc = db.documents.find((d) => d.id === req.params.id);
    if (!doc?.sourceUrl) {
      res.status(400).json({ error: 'У документа нет внешней Google-ссылки' });
      return;
    }
    try {
      const fetched = await fetchPublicGoogleDocument(doc.sourceUrl);
      doc.title = fetched.title;
      doc.content = fetched.content;
      doc.lastSyncedAt = new Date().toISOString();
      doc.updatedAt = new Date().toISOString();
      const { chunkCount } = await indexContentIntoRag({
        sourceType: 'document',
        sourceId: doc.id,
        sourceTitle: doc.title,
        text: `${doc.title}\n${doc.content}`,
      });
      doc.chunkCount = chunkCount;
      store.saveDb();
      res.json({ document: doc, ragChunkCount: store.getChunks().length });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/rag/search', async (req, res) => {
    const { query, topK, sourceFilter } = req.body as {
      query?: string;
      topK?: number;
      sourceFilter?: 'document' | 'meeting' | 'calendar';
    };
    if (!query?.trim()) {
      res.json({ hits: [], totalChunks: store.getChunks().length });
      return;
    }
    const result = await searchRagChunks(query.trim(), topK || 6, sourceFilter);
    res.json({ ...result, totalChunks: store.getChunks().length });
  });

  // =========================================================================
  // Meetings Upload & Analysis
  // =========================================================================
  app.post('/api/meetings/upload', upload.array('files', 10), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Не переданы файлы совещаний' });
      return;
    }
    const createdMeetings = [];
    const errors: string[] = [];

    for (const f of files) {
      const origName = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const lower = origName.toLowerCase();
      const isVideo =
        f.mimetype.startsWith('video/') ||
        ['.mp4', '.mov', '.mkv', '.avi', '.webm'].some((ext) => lower.endsWith(ext));
      const isAudio =
        f.mimetype.startsWith('audio/') ||
        ['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac'].some((ext) => lower.endsWith(ext));

      try {
        let transcript = '';
        let durationLabel = 'Транскрипт';
        let mediaType: 'audio' | 'video' | 'transcript' = 'transcript';

        if (isAudio || isVideo) {
          mediaType = isVideo ? 'video' : 'audio';
          const tr = await transcribeAudioWithOpenAi(f.buffer, origName, f.mimetype);
          transcript = tr.text;
          const mins = Math.max(1, Math.round(tr.audioDurationSec / 60));
          durationLabel = `${mins} мин`;
        } else {
          transcript = await extractTextFromUploadedFile(f.buffer, origName, f.mimetype);
        }

        if (!transcript.trim()) {
          throw new Error(`Файл «${origName}» не содержит текста для анализа.`);
        }

        const baseTitle = origName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        const meeting = await analyzeUploadedMeeting({
          title: baseTitle || 'Новое совещание',
          fileName: origName,
          mediaType,
          transcript,
          durationLabel,
        });
        createdMeetings.push(meeting);
      } catch (err) {
        errors.push(`${origName}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const db = store.getDb();
    res.status(createdMeetings.length > 0 ? 200 : 400).json({
      meetings: createdMeetings,
      errors,
      suggestedTasks: db.suggestedTasks,
      meetingsChatMessages: db.messages['tool-meetings'] || [],
      ragChunkCount: store.getChunks().length,
    });
  });

  app.delete('/api/meetings/:id', (req, res) => {
    const db = store.getDb();
    db.meetings = db.meetings.filter((m) => m.id !== req.params.id);
    db.suggestedTasks = db.suggestedTasks.filter((s) => s.meetingId !== req.params.id);
    store.removeChunksForSource('meeting', req.params.id);
    store.saveDb();
    res.json({ ok: true, ragChunkCount: store.getChunks().length });
  });

  // =========================================================================
  // Test Samples (Documents & Audio Meetings)
  // =========================================================================
  const TEST_SAMPLES_DIR = path.resolve(process.cwd(), 'test-samples');

  type SampleCategory = 'documents' | 'meetings';

  interface SampleFileEntry {
    name: string;
    sizeBytes: number;
    downloadUrl: string;
  }

  function isSampleCategory(value: string): value is SampleCategory {
    return value === 'documents' || value === 'meetings';
  }

  function listSampleFiles(category: SampleCategory): SampleFileEntry[] {
    const dir = path.resolve(TEST_SAMPLES_DIR, category);
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => {
        const fullPath = path.join(dir, entry.name);
        const stat = fs.statSync(fullPath);
        return {
          name: entry.name,
          sizeBytes: stat.size,
          downloadUrl: `/api/test-samples/${category}/${encodeURIComponent(entry.name)}`,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  function resolveSampleFilePath(
    category: string,
    rawFilename: string,
  ): { resolved: string; safeName: string } | null {
    if (!isSampleCategory(category) || !rawFilename) return null;
    const safeName = path.basename(rawFilename);
    if (safeName !== rawFilename || safeName.startsWith('.')) return null;
    const categoryDir = path.resolve(TEST_SAMPLES_DIR, category);
    const resolved = path.resolve(categoryDir, safeName);
    if (!resolved.startsWith(categoryDir + path.sep)) return null;
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
    return { resolved, safeName };
  }

  function guessSampleMimeType(fileName: string): string {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.md')) return 'text/markdown';
    if (lower.endsWith('.csv')) return 'text/csv';
    if (lower.endsWith('.txt')) return 'text/plain';
    if (lower.endsWith('.json')) return 'application/json';
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.m4a')) return 'audio/mp4';
    if (lower.endsWith('.ogg')) return 'audio/ogg';
    if (lower.endsWith('.webm')) return 'audio/webm';
    if (lower.endsWith('.mp4')) return 'video/mp4';
    return 'application/octet-stream';
  }

  app.get('/api/test-samples', (_req, res) => {
    res.json({
      documents: listSampleFiles('documents'),
      meetings: listSampleFiles('meetings'),
    });
  });

  app.get('/api/test-samples/:category/:filename', (req, res) => {
    const found = resolveSampleFilePath(req.params.category, req.params.filename);
    if (!found) {
      res.status(404).json({ error: 'Тестовый файл не найден' });
      return;
    }
    res.download(found.resolved, found.safeName);
  });

  app.post('/api/test-samples/documents/import', async (req, res) => {
    const { filenames } = (req.body || {}) as { filenames?: string[] };
    const available = listSampleFiles('documents');
    const targetNames =
      Array.isArray(filenames) && filenames.length > 0
        ? filenames
        : available.map((item) => item.name);

    const db = store.getDb();
    const created: DocumentItem[] = [];
    let skippedCount = 0;

    for (const rawName of targetNames) {
      const found = resolveSampleFilePath('documents', rawName);
      if (!found) continue;
      if (db.documents.some((doc) => doc.title === found.safeName)) {
        skippedCount += 1;
        continue;
      }
      const buffer = fs.readFileSync(found.resolved);
      const mimeType = guessSampleMimeType(found.safeName);
      const text = await extractTextFromUploadedFile(buffer, found.safeName, mimeType);
      const now = new Date().toISOString();
      const doc: DocumentItem = {
        id: `doc-${crypto.randomUUID().slice(0, 8)}`,
        title: found.safeName,
        sourceType: 'file',
        mimeType,
        content: text || '(Пустой или нераспознанный текст)',
        chunkCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      const { chunkCount } = await indexContentIntoRag({
        sourceType: 'document',
        sourceId: doc.id,
        sourceTitle: doc.title,
        text: `${doc.title}\n${doc.content}`,
      });
      doc.chunkCount = chunkCount;
      db.documents.unshift(doc);
      created.push(doc);
    }

    if (created.length === 0 && skippedCount === 0) {
      res.status(404).json({ error: 'Не найдены подходящие тестовые документы' });
      return;
    }

    if (created.length > 0) {
      store.saveDb();
    }

    res.json({
      documents: created,
      allDocuments: db.documents,
      skippedCount,
      ragChunkCount: store.getChunks().length,
    });
  });

  app.post('/api/test-samples/meetings/import', async (req, res) => {
    const { filename } = (req.body || {}) as { filename?: string };
    const found = filename ? resolveSampleFilePath('meetings', filename) : null;
    if (!found) {
      res.status(404).json({ error: 'Тестовое аудиосовещание не найдено' });
      return;
    }

    try {
      const buffer = fs.readFileSync(found.resolved);
      const mimeType = guessSampleMimeType(found.safeName);
      const tr = await transcribeAudioWithOpenAi(buffer, found.safeName, mimeType);
      if (!tr.text.trim()) {
        throw new Error(`Файл «${found.safeName}» не содержит распознанной речи.`);
      }
      const mins = Math.max(1, Math.round(tr.audioDurationSec / 60));
      const baseTitle = found.safeName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      const meeting = await analyzeUploadedMeeting({
        title: baseTitle || 'Тестовое совещание',
        fileName: found.safeName,
        mediaType: mimeType.startsWith('video/') ? 'video' : 'audio',
        transcript: tr.text,
        durationLabel: `${mins} мин`,
      });
      const db = store.getDb();
      res.json({
        meetings: [meeting],
        allMeetings: db.meetings,
        suggestedTasks: db.suggestedTasks,
        meetingsChatMessages: db.messages['tool-meetings'] || [],
        ragChunkCount: store.getChunks().length,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // =========================================================================
  // Admin Decision & Cost Logs
  // =========================================================================
  app.get('/api/logs', (_req, res) => {
    const db = store.getDb();
    res.json({ logs: db.logs });
  });

  app.delete('/api/logs', (_req, res) => {
    const db = store.getDb();
    db.logs = [];
    store.addLog({
      module: 'system',
      actionType: 'Очистка журнала логов',
      decisionSummary: 'История журнала решений и расходов очищена администратором',
      reasoningSummary: 'Очистка выполнена вручную через панель Администратора.',
      toolsCalledRu: ['Управление журналом'],
      status: 'info',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.1,
      costUsd: 0,
    });
    res.json({ logs: db.logs });
  });

  // =========================================================================
  // Vite Middleware (Dev) or Static Assets (Prod)
  // =========================================================================
  const distDir = path.resolve(process.cwd(), 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`FocusDesk server running on http://0.0.0.0:${PORT}`);
    startTelegramPolling();
  });
  const liveCallWss = attachLiveCallWebSocket(httpServer);

  const handleShutdown = () => {
    stopTelegramPolling();
    try {
      liveCallWss.close();
    } catch {
      // ignore close error
    }
  };
  process.once('SIGTERM', handleShutdown);
  process.once('SIGINT', handleShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
