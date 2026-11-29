import crypto from 'node:crypto';
import type {
  SuggestedTask,
  TelegramGroup,
  TelegramMessageItem,
} from '../src/types.ts';
import { createTodoistTaskApi } from './integrations.ts';
import { indexContentIntoRag } from './rag.ts';
import { store } from './storage.ts';

const TELEGRAM_API_BASE = 'https://api.telegram.org';

interface TelegramUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

interface TelegramRawMessage {
  message_id: number;
  date?: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
  caption?: string;
  reply_to_message?: {
    message_id?: number;
    from?: TelegramUser;
    text?: string;
  };
}

interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramRawMessage;
  data?: string;
}

interface TelegramMyChatMember {
  chat: TelegramChat;
  from?: TelegramUser;
  date?: number;
  new_chat_member?: {
    status?: string;
  };
}

interface TelegramRawUpdate {
  update_id: number;
  message?: TelegramRawMessage;
  edited_message?: TelegramRawMessage;
  channel_post?: TelegramRawMessage;
  callback_query?: TelegramCallbackQuery;
  my_chat_member?: TelegramMyChatMember;
}

interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

interface TelegramAiBridge {
  handleBotMessage: (chatId: number, incomingMsg: TelegramMessageItem) => Promise<void>;
  analyzeGroupForTasks: (
    chatId: number,
    options?: { onlyUnanalyzed?: boolean; sendProposalsToTelegram?: boolean },
  ) => Promise<SuggestedTask[]>;
}

let aiBridge: TelegramAiBridge | null = null;

export function registerTelegramAiBridge(bridge: TelegramAiBridge): void {
  aiBridge = bridge;
}

function redactToken(text: string, token: string): string {
  if (!token) return text;
  return text.split(token).join('***');
}

export async function telegramApiCall<T>(
  method: string,
  body?: Record<string, unknown>,
  tokenOverride?: string,
  signal?: AbortSignal,
): Promise<T> {
  const token = (tokenOverride || store.getTelegramToken()).trim();
  if (!token) {
    throw new Error('Токен Telegram-бота не настроен');
  }

  const cleanMethod = method.replace(/[^a-zA-Z0-9_]/g, '');
  const url = `${TELEGRAM_API_BASE}/bot${encodeURIComponent(token)}/${cleanMethod}`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new Error(redactToken(rawMsg, token));
  }

  const rawText = await res.text();
  let parsed: { ok?: boolean; result?: T; description?: string; error_code?: number } | null = null;
  try {
    parsed = JSON.parse(rawText) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
  } catch {
    throw new Error(
      redactToken(`Ошибка Telegram API (${res.status}): ${rawText.slice(0, 200)}`, token),
    );
  }

  if (!res.ok || !parsed?.ok) {
    const desc = parsed?.description || `HTTP ${res.status}`;
    const err = new Error(redactToken(`Telegram API: ${desc}`, token)) as Error & {
      code?: number;
    };
    err.code = parsed?.error_code || res.status;
    throw err;
  }

  return parsed.result as T;
}

function formatSenderName(user?: TelegramUser, chat?: TelegramChat): string {
  if (user) {
    const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    if (full) return full;
    if (user.username) return `@${user.username}`;
    return `User ${user.id}`;
  }
  if (chat?.title) return chat.title;
  return 'Участник';
}

function formatChatTitle(chat: TelegramChat, from?: TelegramUser): string {
  if (chat.title) return chat.title;
  const full = [chat.first_name || from?.first_name, chat.last_name || from?.last_name]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (full) return full;
  if (chat.username) return `@${chat.username}`;
  return `Чат ${chat.id}`;
}

function getPriorityLabelRu(priority: 1 | 2 | 3 | 4): string {
  switch (priority) {
    case 4:
      return 'P1 (критичный)';
    case 3:
      return 'P2 (высокий)';
    case 2:
      return 'P3 (средний)';
    default:
      return 'P4 (обычный)';
  }
}

export function listTelegramGroups(): TelegramGroup[] {
  const db = store.getDb();
  const groups = db.telegramGroups || [];
  return [...groups].sort((a, b) => {
    const ta = a.lastMessageAt || a.discoveredAt;
    const tb = b.lastMessageAt || b.discoveredAt;
    return tb.localeCompare(ta);
  });
}

export function getTelegramGroupMessages(chatId: number): TelegramMessageItem[] {
  const db = store.getDb();
  const map = db.telegramMessages || {};
  return map[String(chatId)] || [];
}

function upsertTelegramGroup(chat: TelegramChat, from?: TelegramUser): TelegramGroup {
  const db = store.getDb();
  if (!db.telegramGroups) db.telegramGroups = [];
  if (!db.telegramMessages) db.telegramMessages = {};

  let group = db.telegramGroups.find((g) => g.chatId === chat.id);
  const title = formatChatTitle(chat, from);
  const now = new Date().toISOString();

  if (!group) {
    group = {
      chatId: chat.id,
      title,
      username: chat.username,
      type: chat.type,
      discoveredAt: now,
      messageCount: (db.telegramMessages[String(chat.id)] || []).length,
      indexedChunkCount: 0,
    };
    db.telegramGroups.unshift(group);
  } else {
    group.title = title;
    group.type = chat.type;
    if (chat.username) group.username = chat.username;
  }

  return group;
}

export async function indexTelegramGroupIntoRag(chatId: number): Promise<number> {
  const db = store.getDb();
  const group = (db.telegramGroups || []).find((g) => g.chatId === chatId);
  const messages = (db.telegramMessages || {})[String(chatId)] || [];
  if (!group || messages.length === 0) return 0;

  const recent = messages.slice(-150);
  const lines = recent.map((m) => {
    const dt = new Date(m.createdAt);
    const stamp = Number.isNaN(dt.getTime())
      ? m.createdAt
      : dt.toISOString().replace('T', ' ').slice(0, 16);
    const author = m.fromBot
      ? `${m.senderName} [Бот]`
      : m.senderUsername
        ? `${m.senderName} (@${m.senderUsername})`
        : m.senderName;
    return `[${stamp}] ${author}: ${m.text}`;
  });

  const { chunkCount } = await indexContentIntoRag({
    sourceType: 'telegram',
    sourceId: `tg-${chatId}`,
    sourceTitle: `Telegram: ${group.title}`,
    text: `Переписка Telegram-группы «${group.title}» (chatId: ${chatId}):\n${lines.join('\n')}`,
  });

  group.indexedChunkCount = chunkCount;
  store.saveDb();
  return chunkCount;
}

export async function sendTelegramTextMessage(params: {
  chatId: number;
  text: string;
  replyToMessageId?: number;
  inlineKeyboard?: TelegramInlineButton[][];
}): Promise<{ sentMessageId: number; item: TelegramMessageItem }> {
  const payload: Record<string, unknown> = {
    chat_id: params.chatId,
    text: params.text,
  };
  if (params.replyToMessageId) {
    payload.reply_to_message_id = params.replyToMessageId;
  }
  if (params.inlineKeyboard) {
    payload.reply_markup = { inline_keyboard: params.inlineKeyboard };
  }

  const sent = await telegramApiCall<TelegramRawMessage>('sendMessage', payload);
  const db = store.getDb();
  const group = upsertTelegramGroup(sent.chat);
  const chatKey = String(params.chatId);
  if (!db.telegramMessages) db.telegramMessages = {};
  if (!db.telegramMessages[chatKey]) db.telegramMessages[chatKey] = [];

  const botName =
    db.settings.telegramBotName?.trim() ||
    (db.settings.telegramBotUsername ? `@${db.settings.telegramBotUsername}` : 'FocusDesk Bot');
  const createdAt = sent.date
    ? new Date(sent.date * 1000).toISOString()
    : new Date().toISOString();

  const item: TelegramMessageItem = {
    id: `tgmsg-${params.chatId}-${sent.message_id}`,
    chatId: params.chatId,
    messageId: sent.message_id,
    senderName: botName,
    senderUsername: db.settings.telegramBotUsername || undefined,
    fromBot: true,
    text: params.text,
    createdAt,
    analyzedForTasks: true,
  };

  if (!db.telegramMessages[chatKey].some((m) => m.messageId === item.messageId)) {
    db.telegramMessages[chatKey].push(item);
  }
  group.lastMessageAt = createdAt;
  group.lastMessagePreview = params.text.slice(0, 120);
  group.messageCount = db.telegramMessages[chatKey].length;
  store.saveDb();

  await indexTelegramGroupIntoRag(params.chatId);
  return { sentMessageId: sent.message_id, item };
}

export async function proposeTaskToTelegram(params: {
  chatId: number;
  title: string;
  description: string;
  dueDate: string;
  priority: 1 | 2 | 3 | 4;
  suggestedProject?: string;
  sourceMessageId?: number;
  duplicateWarning?: string;
  sendToTelegram?: boolean;
}): Promise<{ suggestedTask: SuggestedTask; telegramBotMessageId?: number }> {
  const db = store.getDb();
  const group = (db.telegramGroups || []).find((g) => g.chatId === params.chatId);
  const groupTitle = group?.title || `Чат ${params.chatId}`;
  const cleanPriority = ([1, 2, 3, 4].includes(Number(params.priority))
    ? Number(params.priority)
    : 3) as 1 | 2 | 3 | 4;
  const cleanDue =
    params.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(params.dueDate)
      ? params.dueDate
      : new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

  const sug: SuggestedTask = {
    id: `sug-${crypto.randomUUID().slice(0, 8)}`,
    meetingId: `tg-${params.chatId}`,
    meetingTitle: `Telegram: ${groupTitle}`,
    title: params.title.trim(),
    description: params.description.trim(),
    suggestedProject: params.suggestedProject?.trim() || 'Продукт',
    priority: cleanPriority,
    dueDate: cleanDue,
    status: 'pending',
    duplicateWarning: params.duplicateWarning || undefined,
    sourceType: 'telegram',
    telegramChatId: params.chatId,
    telegramMessageId: params.sourceMessageId,
  };

  db.suggestedTasks.unshift(sug);
  store.saveDb();

  let telegramBotMessageId: number | undefined;
  const shouldSend = params.sendToTelegram !== false;

  if (shouldSend && store.getTelegramToken()) {
    const msgLines = [
      '📋 Предложена новая задача',
      `Название: ${sug.title}`,
      sug.description ? `Описание: ${sug.description}` : '',
      `Приоритет: ${getPriorityLabelRu(sug.priority)}`,
      `Срок: ${sug.dueDate}`,
      sug.duplicateWarning ? `⚠️ Внимание: ${sug.duplicateWarning}` : '',
    ].filter(Boolean);

    const sent = await sendTelegramTextMessage({
      chatId: params.chatId,
      text: msgLines.join('\n'),
      replyToMessageId: params.sourceMessageId,
      inlineKeyboard: [
        [
          { text: '✅ Создать в Todoist', callback_data: `sug_approve:${sug.id}` },
          { text: '❌ Отклонить', callback_data: `sug_dismiss:${sug.id}` },
        ],
      ],
    });
    telegramBotMessageId = sent.sentMessageId;
    sug.telegramBotMessageId = telegramBotMessageId;
    sent.item.linkedSuggestedTaskId = sug.id;
    store.saveDb();
  }

  store.addLog({
    module: 'telegram',
    actionType: 'Предложение задачи из Telegram',
    decisionSummary: `Предложена задача «${sug.title}» (${groupTitle})`,
    reasoningSummary: `Приоритет: ${getPriorityLabelRu(sug.priority)}, срок: ${sug.dueDate}. Отправлено в раздел «Предлагаемые задачи»${telegramBotMessageId ? ' и в Telegram с кнопками подтверждения' : ''}.`,
    toolsCalledRu: ['Анализ переписки Telegram', 'Предложение задачи в Todoist'],
    status: 'success',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: 0.2,
    costUsd: 0,
  });

  return { suggestedTask: sug, telegramBotMessageId };
}

export async function syncTelegramProposalMessageStatus(sug: SuggestedTask): Promise<void> {
  if (!sug.telegramChatId || !sug.telegramBotMessageId || !store.getTelegramToken()) {
    return;
  }
  const statusLine =
    sug.status === 'created'
      ? `✅ Создано в Todoist\n📌 ${sug.title}\n📅 Срок: ${sug.dueDate}`
      : `❌ Отклонено\n📌 ${sug.title}`;
  try {
    await telegramApiCall('editMessageText', {
      chat_id: sug.telegramChatId,
      message_id: sug.telegramBotMessageId,
      text: statusLine,
      reply_markup: { inline_keyboard: [] },
    });
  } catch {
    // message might already be edited or deleted in Telegram
  }
}

async function handleCallbackQuery(cq: TelegramCallbackQuery): Promise<void> {
  const data = cq.data || '';
  const match = /^(sug_approve|sug_dismiss):([a-zA-Z0-9_-]+)$/.exec(data);
  if (!match) {
    await telegramApiCall('answerCallbackQuery', {
      callback_query_id: cq.id,
      text: 'Неизвестное действие',
    }).catch(() => undefined);
    return;
  }

  const action = match[1];
  const sugId = match[2];
  const db = store.getDb();
  const sug = db.suggestedTasks.find((s) => s.id === sugId);

  if (!sug) {
    await telegramApiCall('answerCallbackQuery', {
      callback_query_id: cq.id,
      text: 'Предложенная задача больше не найдена',
      show_alert: true,
    }).catch(() => undefined);
    return;
  }

  if (sug.status !== 'pending') {
    await telegramApiCall('answerCallbackQuery', {
      callback_query_id: cq.id,
      text: sug.status === 'created' ? 'Задача уже создана в Todoist' : 'Предложение уже отклонено',
    }).catch(() => undefined);
    return;
  }

  if (action === 'sug_approve') {
    if (!store.getTodoistToken()) {
      await telegramApiCall('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: 'Токен Todoist не настроен в настройках FocusDesk',
        show_alert: true,
      }).catch(() => undefined);
      return;
    }

    try {
      const created = await createTodoistTaskApi({
        content: sug.title,
        description: sug.description || undefined,
        priority: sug.priority,
        due_date: sug.dueDate || undefined,
      });
      sug.status = 'created';
      sug.createdTaskId = created.id;
      store.saveDb();

      await telegramApiCall('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: 'Задача создана в Todoist',
      }).catch(() => undefined);

      if (cq.message) {
        await telegramApiCall('editMessageText', {
          chat_id: cq.message.chat.id,
          message_id: cq.message.message_id,
          text: `✅ Создано в Todoist\n📌 ${sug.title}\n📅 Срок: ${sug.dueDate}`,
          reply_markup: { inline_keyboard: [] },
        }).catch(() => undefined);
      }

      store.addLog({
        module: 'telegram',
        actionType: 'Подтверждение задачи в Telegram',
        decisionSummary: `Задача «${sug.title}» создана в Todoist по кнопке в Telegram`,
        reasoningSummary: `Пользователь ${formatSenderName(cq.from)} нажал «Создать в Todoist».`,
        toolsCalledRu: ['Telegram Callback', 'Создание задачи в Todoist'],
        status: 'success',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: 0.2,
        costUsd: 0,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await telegramApiCall('answerCallbackQuery', {
        callback_query_id: cq.id,
        text: msg.slice(0, 180),
        show_alert: true,
      }).catch(() => undefined);
    }
    return;
  }

  // sug_dismiss
  sug.status = 'dismissed';
  store.saveDb();

  await telegramApiCall('answerCallbackQuery', {
    callback_query_id: cq.id,
    text: 'Предложение отклонено',
  }).catch(() => undefined);

  if (cq.message) {
    await telegramApiCall('editMessageText', {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      text: `❌ Отклонено\n📌 ${sug.title}`,
      reply_markup: { inline_keyboard: [] },
    }).catch(() => undefined);
  }

  store.addLog({
    module: 'telegram',
    actionType: 'Отклонение задачи в Telegram',
    decisionSummary: `Предложение «${sug.title}» отклонено из Telegram`,
    reasoningSummary: `Пользователь ${formatSenderName(cq.from)} нажал «Отклонить».`,
    toolsCalledRu: ['Telegram Callback'],
    status: 'info',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    durationSec: 0.1,
    costUsd: 0,
  });
}

function isDirectBotRequest(msg: TelegramRawMessage, text: string, botUsername: string): boolean {
  if (msg.chat.type === 'private') return true;
  if (msg.reply_to_message?.from?.is_bot) return true;
  if (text.trim().startsWith('/')) return true;
  if (botUsername && new RegExp(`@${botUsername}\\b`, 'i').test(text)) return true;
  if (
    /^\s*(создай|добавь|поставь|запиши|запланируй)\s+(задачу|напоминание)/i.test(text) ||
    /\bв\s+todoist\b/i.test(text)
  ) {
    return true;
  }
  return false;
}

export async function verifyTelegramBotConnection(params?: {
  token?: string;
  botName?: string;
}): Promise<{
  ok: boolean;
  message: string;
  botUsername?: string;
  botFirstName?: string;
}> {
  const db = store.getDb();
  const token = (params?.token || '').trim() || store.getTelegramToken();
  if (!token) {
    return { ok: false, message: 'Введите токен Telegram-бота' };
  }

  try {
    const me = await telegramApiCall<TelegramUser>('getMe', {}, token);
    const username = me.username || '';
    const firstName = me.first_name || '';

    db.settings.telegramBotUsername = username;
    if (typeof params?.botName === 'string' && params.botName.trim()) {
      db.settings.telegramBotName = params.botName.trim();
    } else if (!db.settings.telegramBotName?.trim()) {
      db.settings.telegramBotName = firstName || (username ? `@${username}` : 'Telegram Bot');
    }
    db.settings.telegramVerified = true;
    db.settings.telegramVerifyMessage = username
      ? `Бот подключён: @${username}${firstName ? ` (${firstName})` : ''}`
      : `Бот подключён (${firstName || `ID ${me.id}`})`;
    store.saveDb();

    store.addLog({
      module: 'settings',
      actionType: 'Проверка Telegram Bot API',
      decisionSummary: db.settings.telegramVerifyMessage,
      reasoningSummary: 'Выполнен запрос getMe к Telegram Bot API, токен подтверждён.',
      toolsCalledRu: ['Проверка Telegram Bot API'],
      status: 'success',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.2,
      costUsd: 0,
    });

    // Ensure polling isn't blocked by an old webhook and fetch any pending updates
    await telegramApiCall('deleteWebhook', { drop_pending_updates: false }, token).catch(
      () => undefined,
    );
    await syncTelegramUpdates({ waitTimeoutSec: 0 }).catch(() => undefined);
    restartTelegramPolling();

    return {
      ok: true,
      message: db.settings.telegramVerifyMessage,
      botUsername: username,
      botFirstName: firstName,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.settings.telegramVerified = false;
    db.settings.telegramVerifyMessage = msg;
    store.saveDb();

    store.addLog({
      module: 'settings',
      actionType: 'Проверка Telegram Bot API',
      decisionSummary: 'Ошибка подключения Telegram-бота',
      reasoningSummary: msg,
      toolsCalledRu: ['Проверка Telegram Bot API'],
      status: 'error',
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: 0.2,
      costUsd: 0,
    });

    return { ok: false, message: msg };
  }
}

let activeSyncPromise: Promise<{ newMessagesCount: number; discoveredGroupsCount: number }> | null =
  null;
let activePollAbort: AbortController | null = null;
let pollingEnabled = false;
let pollingTimer: ReturnType<typeof setTimeout> | null = null;

export async function syncTelegramUpdates(options?: {
  waitTimeoutSec?: number;
}): Promise<{ newMessagesCount: number; discoveredGroupsCount: number }> {
  const token = store.getTelegramToken();
  if (!token) {
    return { newMessagesCount: 0, discoveredGroupsCount: 0 };
  }

  const waitTimeout = Math.max(0, Math.min(15, options?.waitTimeoutSec ?? 0));

  // If an idle background long-poll is currently blocked waiting, abort it so immediate sync runs cleanly
  if (waitTimeout === 0 && activePollAbort) {
    activePollAbort.abort();
  }

  if (activeSyncPromise) {
    try {
      await activeSyncPromise;
    } catch {
      // previous poll aborted or failed; proceed with fresh call if manual sync
    }
    if (waitTimeout > 0) {
      return { newMessagesCount: 0, discoveredGroupsCount: 0 };
    }
  }

  const runSync = async (): Promise<{
    newMessagesCount: number;
    discoveredGroupsCount: number;
  }> => {
    const db = store.getDb();
    const offset = db.settings.telegramUpdateOffset || 0;
    const controller = new AbortController();
    if (waitTimeout > 0) {
      activePollAbort = controller;
    }

    let updates: TelegramRawUpdate[] = [];
    try {
      updates = await telegramApiCall<TelegramRawUpdate[]>(
        'getUpdates',
        {
          offset,
          limit: 50,
          timeout: waitTimeout,
          allowed_updates: ['message', 'edited_message', 'channel_post', 'callback_query', 'my_chat_member'],
        },
        token,
        controller.signal,
      );
    } catch (err) {
      const code = (err as { code?: number })?.code;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('abort')) {
        return { newMessagesCount: 0, discoveredGroupsCount: 0 };
      }
      if (code === 409) {
        await telegramApiCall('deleteWebhook', { drop_pending_updates: false }, token).catch(
          () => undefined,
        );
      }
      throw err;
    } finally {
      if (activePollAbort === controller) {
        activePollAbort = null;
      }
    }

    if (!Array.isArray(updates) || updates.length === 0) {
      return { newMessagesCount: 0, discoveredGroupsCount: 0 };
    }

    const beforeGroupsCount = (db.telegramGroups || []).length;
    let newMessagesCount = 0;
    let maxUpdateId = offset - 1;
    const touchedRagChats = new Set<number>();
    const directRequests: Array<{ chatId: number; item: TelegramMessageItem }> = [];
    const passiveGroupChats = new Set<number>();
    const botUsername = db.settings.telegramBotUsername || '';

    for (const upd of updates) {
      if (upd.update_id > maxUpdateId) {
        maxUpdateId = upd.update_id;
      }

      if (upd.my_chat_member?.chat) {
        const status = upd.my_chat_member.new_chat_member?.status;
        if (status !== 'left' && status !== 'kicked') {
          upsertTelegramGroup(upd.my_chat_member.chat, upd.my_chat_member.from);
        }
      }

      if (upd.callback_query) {
        await handleCallbackQuery(upd.callback_query);
      }

      const rawMsg = upd.message || upd.edited_message || upd.channel_post;
      if (rawMsg && !rawMsg.from?.is_bot) {
        const text = (rawMsg.text || rawMsg.caption || '').trim();
        const group = upsertTelegramGroup(rawMsg.chat, rawMsg.from);
        if (text) {
          const chatKey = String(rawMsg.chat.id);
          if (!db.telegramMessages) db.telegramMessages = {};
          if (!db.telegramMessages[chatKey]) db.telegramMessages[chatKey] = [];
          const list = db.telegramMessages[chatKey];

          const existing = list.find((m) => m.messageId === rawMsg.message_id);
          const createdAt = rawMsg.date
            ? new Date(rawMsg.date * 1000).toISOString()
            : new Date().toISOString();

          if (existing) {
            existing.text = text;
            touchedRagChats.add(rawMsg.chat.id);
          } else {
            const item: TelegramMessageItem = {
              id: `tgmsg-${rawMsg.chat.id}-${rawMsg.message_id}`,
              chatId: rawMsg.chat.id,
              messageId: rawMsg.message_id,
              senderName: formatSenderName(rawMsg.from, rawMsg.chat),
              senderUsername: rawMsg.from?.username,
              fromBot: false,
              text,
              createdAt,
            };
            list.push(item);
            if (list.length > 500) {
              db.telegramMessages[chatKey] = list.slice(-500);
            }
            group.lastMessageAt = createdAt;
            group.lastMessagePreview = text.slice(0, 120);
            group.messageCount = db.telegramMessages[chatKey].length;
            newMessagesCount += 1;
            touchedRagChats.add(rawMsg.chat.id);

            if (isDirectBotRequest(rawMsg, text, botUsername)) {
              item.analyzedForTasks = true;
              directRequests.push({ chatId: rawMsg.chat.id, item });
            } else if (rawMsg.chat.type === 'group' || rawMsg.chat.type === 'supergroup') {
              passiveGroupChats.add(rawMsg.chat.id);
            }
          }
        }
      }
    }

    if (maxUpdateId >= offset) {
      db.settings.telegramUpdateOffset = maxUpdateId + 1;
    }
    store.saveDb();

    for (const chatId of touchedRagChats) {
      await indexTelegramGroupIntoRag(chatId);
    }

    if (aiBridge) {
      for (const reqItem of directRequests) {
        try {
          await aiBridge.handleBotMessage(reqItem.chatId, reqItem.item);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          await sendTelegramTextMessage({
            chatId: reqItem.chatId,
            text: `Не удалось выполнить запрос: ${errMsg}`,
            replyToMessageId: reqItem.item.messageId,
          }).catch(() => undefined);
        }
      }

      if (store.getOpenAiKey()) {
        for (const chatId of passiveGroupChats) {
          try {
            await aiBridge.analyzeGroupForTasks(chatId, {
              onlyUnanalyzed: true,
              sendProposalsToTelegram: true,
            });
          } catch {
            // background analysis failure is logged inside analyzeGroupForTasks
          }
        }
      }
    }

    const afterGroupsCount = (db.telegramGroups || []).length;
    return {
      newMessagesCount,
      discoveredGroupsCount: Math.max(0, afterGroupsCount - beforeGroupsCount),
    };
  };

  activeSyncPromise = runSync().finally(() => {
    activeSyncPromise = null;
  });

  return activeSyncPromise;
}

async function pollIteration(): Promise<void> {
  if (!pollingEnabled) return;
  if (store.getTelegramToken()) {
    try {
      await syncTelegramUpdates({ waitTimeoutSec: 5 });
    } catch {
      // transient network/API failure; back off briefly before retrying
    }
  }
  if (!pollingEnabled) return;
  const delay = store.getTelegramToken() ? 600 : 4000;
  pollingTimer = setTimeout(() => {
    void pollIteration();
  }, delay);
}

export function startTelegramPolling(): void {
  if (pollingEnabled) return;
  pollingEnabled = true;
  pollingTimer = setTimeout(() => {
    void pollIteration();
  }, 800);
}

export function restartTelegramPolling(): void {
  if (pollingTimer) {
    clearTimeout(pollingTimer);
    pollingTimer = null;
  }
  if (activePollAbort) {
    activePollAbort.abort();
  }
  pollingEnabled = true;
  pollingTimer = setTimeout(() => {
    void pollIteration();
  }, 300);
}

export function stopTelegramPolling(): void {
  pollingEnabled = false;
  if (pollingTimer) {
    clearTimeout(pollingTimer);
    pollingTimer = null;
  }
  if (activePollAbort) {
    activePollAbort.abort();
  }
}
