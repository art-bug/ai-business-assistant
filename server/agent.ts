import crypto from 'node:crypto';
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionCreateParamsStreaming,
  ChatCompletionMessageParam,
  ChatCompletionMessageToolCall,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
import type {
  Response as OpenAiResponse,
  ResponseCreateParamsNonStreaming,
} from 'openai/resources/responses/responses';
import type {
  ChatMessage,
  ChatSession,
  DocumentItem,
  InteractiveFormSpec,
  MeetingItem,
  ReasoningEffort,
  ReasoningStep,
  SuggestedTask,
  TelegramMessageItem,
  WorkspaceArtifact,
} from '../src/types.ts';
import {
  getModelReasoningSpec,
  getReasoningLabel,
  isReasoningEffort,
  normalizeReasoningForModel,
  resolveGatewayModelId,
} from '../src/models.ts';
import {
  createGoogleCalendarEventApi,
  createOpenAiClient,
  createTodoistTaskApi,
  discoverMcpTools,
  fetchGoogleCalendarEvents,
  fetchOpenAiModels,
  fetchPublicGoogleDocument,
  fetchTodoistWorkspaceData,
  invokeMcpTool,
  toggleTodoistTaskApi,
} from './integrations.ts';
import { calculateCostUsd, convertUsdToRub, roundDurationSec } from './pricing.ts';
import { indexContentIntoRag, searchRagChunks } from './rag.ts';
import { store } from './storage.ts';
import {
  getTelegramGroupMessages,
  listTelegramGroups,
  proposeTaskToTelegram,
  sendTelegramTextMessage,
} from './telegram.ts';

export const TOOL_LABELS_RU: Record<string, string> = {
  search_knowledge_base: 'Поиск по базе знаний (RAG)',
  list_todoist_tasks: 'Просмотр задач в Todoist',
  create_todoist_task: 'Создание задачи в Todoist',
  complete_todoist_task: 'Завершение задачи в Todoist',
  list_suggested_tasks: 'Просмотр предлагаемых задач',
  manage_suggested_tasks: 'Обработка предлагаемых задач',
  list_calendar_events: 'Просмотр расписания Google Календаря',
  create_calendar_event: 'Создание встречи в Google Календаре',
  list_documents: 'Просмотр списка документов',
  create_document: 'Создание нового документа',
  fetch_google_link_realtime: 'Чтение Google-документа в реальном времени',
  list_meetings: 'Просмотр списка совещаний',
  list_telegram_groups: 'Список групп Telegram',
  read_telegram_messages: 'Чтение переписки Telegram',
  send_telegram_message: 'Отправка сообщения в Telegram',
  propose_telegram_task: 'Предложение задачи в Telegram и Todoist',
  analyze_telegram_group: 'Анализ переписки Telegram на поручения',
  propose_interactive_form: 'Формирование интерактивной формы',
  publish_workspace_artifact: 'Публикация материалов в рабочей области',
};

const AGENT_TOOLS: ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'search_knowledge_base',
      description:
        'Семантический поиск (RAG) по проиндексированным чанкам документов, Google-ссылок, расшифровок совещаний и событий календаря.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Поисковый запрос на естественном языке' },
          top_k: { type: 'number', description: 'Количество фрагментов (по умолчанию 5)' },
          source_filter: {
            type: 'string',
            enum: ['document', 'meeting', 'calendar', 'telegram'],
            description: 'Необязательный фильтр по типу источника',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_todoist_tasks',
      description: 'Получить реальные проекты и активные задачи пользователя из Todoist.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_todoist_task',
      description: 'Создать новую задачу в Todoist.',
      parameters: {
        type: 'object',
        properties: {
          content: { type: 'string', description: 'Название задачи' },
          description: { type: 'string', description: 'Описание задачи' },
          project_id: { type: 'string', description: 'ID проекта Todoist (необязательно)' },
          priority: {
            type: 'number',
            description: 'Приоритет от 1 (обычный) до 4 (критичный)',
          },
          due_date: { type: 'string', description: 'Дата в формате YYYY-MM-DD' },
        },
        required: ['content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'complete_todoist_task',
      description: 'Отметить задачу в Todoist как выполненную по ее ID.',
      parameters: {
        type: 'object',
        properties: {
          task_id: { type: 'string', description: 'ID задачи Todoist' },
        },
        required: ['task_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_suggested_tasks',
      description:
        'Получить список задач, предложенных из расшифровок совещаний (вкладка «Предложенные со встреч»).',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_suggested_tasks',
      description:
        'Создать или отклонить предложенную задачу из совещаний (по ID или номеру/названию), когда пользователь просит об этом в чате или голосом.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'dismiss'] },
          suggested_task_id: {
            type: 'string',
            description: 'ID предложенной задачи (например sug-1) или ключевые слова названия',
          },
          project_id: { type: 'string', description: 'Необязательный ID проекта Todoist' },
        },
        required: ['action', 'suggested_task_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_calendar_events',
      description: 'Загрузить реальные события из Google Календаря за выбранный период.',
      parameters: {
        type: 'object',
        properties: {
          time_min: { type: 'string', description: 'Начало периода ISO 8601' },
          time_max: { type: 'string', description: 'Конец периода ISO 8601' },
        },
        required: ['time_min', 'time_max'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_calendar_event',
      description: 'Создать новое мероприятие в Google Календаре.',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'Название встречи' },
          description: { type: 'string', description: 'Описание' },
          location: { type: 'string', description: 'Место или ссылка' },
          start: { type: 'string', description: 'Время начала ISO 8601' },
          end: { type: 'string', description: 'Время окончания ISO 8601' },
          color_id: { type: 'string', description: 'Идентификатор цвета Google (1..11)' },
        },
        required: ['summary', 'start', 'end'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_documents',
      description: 'Показать список всех документов и Google-ссылок в базе.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_document',
      description:
        'Создать новый документ (пустой, plain text или rich text) в разделе Документы и проиндексировать его в RAG.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Название документа' },
          doc_type: { type: 'string', enum: ['text', 'rich'] },
          content: { type: 'string', description: 'Текстовое содержимое документа' },
        },
        required: ['title', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_google_link_realtime',
      description:
        'Обратиться в реальном времени к открытому Google Документу, Google Таблице или Google Презентации по ссылке (или по ID сохраненного документа) для получения свежих данных.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Ссылка на docs.google.com' },
          document_id: {
            type: 'string',
            description: 'Либо ID существующего Google-документа в базе',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_meetings',
      description: 'Получить список загруженных совещаний с кратким содержанием.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_telegram_groups',
      description: 'Получить список Telegram-групп и чатов, обнаруженных ботом.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_telegram_messages',
      description:
        'Прочитать последние сообщения из выбранной или указанной Telegram-группы.',
      parameters: {
        type: 'object',
        properties: {
          chat_id: {
            type: 'number',
            description: 'ID Telegram-группы (если не указан — используется текущая выбранная группа)',
          },
          limit: { type: 'number', description: 'Количество последних сообщений (по умолчанию 25)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'send_telegram_message',
      description:
        'Отправить текстовое сообщение от имени бота в выбранную или указанную Telegram-группу.',
      parameters: {
        type: 'object',
        properties: {
          chat_id: {
            type: 'number',
            description: 'ID Telegram-группы (если не указан — используется текущая выбранная группа)',
          },
          text: { type: 'string', description: 'Текст сообщения для отправки в Telegram' },
        },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_telegram_task',
      description:
        'Предложить задачу: добавить её в раздел «Предлагаемые задачи» и отправить в Telegram-группу с кнопками «Создать в Todoist» и «Отклонить».',
      parameters: {
        type: 'object',
        properties: {
          chat_id: { type: 'number', description: 'ID Telegram-группы' },
          title: { type: 'string', description: 'Название задачи' },
          description: { type: 'string', description: 'Описание задачи' },
          due_date: { type: 'string', description: 'Срок в формате YYYY-MM-DD' },
          priority: { type: 'number', description: 'Приоритет 1 (обычный) .. 4 (критичный)' },
          suggested_project: { type: 'string', description: 'Название проекта (например Продукт)' },
        },
        required: ['title', 'description', 'due_date', 'priority'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'analyze_telegram_group',
      description:
        'Проанализировать сообщения выбранной или указанной Telegram-группы, найти поручения и предложить задачи в «Предлагаемые задачи» и в Telegram с кнопками подтверждения.',
      parameters: {
        type: 'object',
        properties: {
          chat_id: { type: 'number', description: 'ID Telegram-группы' },
          send_to_telegram: {
            type: 'boolean',
            description: 'Отправлять ли найденные задачи в Telegram с кнопками (по умолчанию true)',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_interactive_form',
      description:
        'Показать пользователю интерактивную форму в чате (кнопки, поля ввода, селекты, ползунки, даты) для подтверждения действия или уточнения параметров.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Заголовок формы' },
          description: { type: 'string', description: 'Пояснение' },
          action_type: {
            type: 'string',
            description:
              'Тип действия: create_task, create_event, create_document, approve_suggested_task, custom_confirm',
          },
          submit_label: { type: 'string', description: 'Текст кнопки подтверждения' },
          cancel_label: { type: 'string', description: 'Текст кнопки отмены' },
          fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                label: { type: 'string' },
                type: {
                  type: 'string',
                  enum: ['text', 'textarea', 'select', 'date', 'datetime', 'slider', 'checkbox'],
                },
                required: { type: 'boolean' },
                placeholder: { type: 'string' },
                defaultValue: { type: 'string', description: 'Значение по умолчанию' },
                min: { type: 'number' },
                max: { type: 'number' },
                step: { type: 'number' },
                options: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      value: { type: 'string' },
                      label: { type: 'string' },
                    },
                    required: ['value', 'label'],
                  },
                },
              },
              required: ['name', 'label', 'type'],
            },
          },
        },
        required: ['title', 'action_type', 'submit_label', 'fields'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'publish_workspace_artifact',
      description:
        'Вывести содержательный структурированный блок в правую рабочую область (таблицу, список, текстовый отчет, ссылки или сводку). Используй это в обычных чатах для наглядного представления данных.',
      parameters: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['table', 'list', 'text', 'links', 'summary'] },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          columns: { type: 'array', items: { type: 'string' } },
          rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                detail: { type: 'string' },
                meta: { type: 'string' },
              },
              required: ['label'],
            },
          },
          content: { type: 'string' },
          links: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                url: { type: 'string' },
                note: { type: 'string' },
              },
              required: ['label', 'url'],
            },
          },
        },
        required: ['type', 'title'],
      },
    },
  },
];

function summarizeToolOutcomeRu(toolName: string, result: unknown): string {
  if (!result || typeof result !== 'object') return 'Выполнено';
  const r = result as Record<string, unknown>;
  if (r.error) return `Ошибка: ${String(r.error)}`;
  switch (toolName) {
    case 'search_knowledge_base':
      return `Найдено фрагментов: ${Array.isArray(r.hits) ? r.hits.length : 0}`;
    case 'list_todoist_tasks':
      return `Получено задач: ${Array.isArray(r.tasks) ? r.tasks.length : 0}`;
    case 'create_todoist_task':
      return `Создана задача «${String((r.task as { content?: string })?.content || '')}»`;
    case 'complete_todoist_task':
      return 'Задача отмечена выполненной';
    case 'list_suggested_tasks':
      return `Предложенных задач: ${Array.isArray(r.tasks) ? r.tasks.length : 0}`;
    case 'manage_suggested_tasks':
      return String(r.message || 'Статус предложенной задачи обновлен');
    case 'list_calendar_events':
      return `Событий в календаре: ${Array.isArray(r.events) ? r.events.length : 0}`;
    case 'create_calendar_event':
      return `Создана встреча «${String((r.event as { summary?: string })?.summary || '')}»`;
    case 'list_documents':
      return `Документов в базе: ${Array.isArray(r.documents) ? r.documents.length : 0}`;
    case 'create_document':
      return `Создан документ «${String((r.document as { title?: string })?.title || '')}»`;
    case 'fetch_google_link_realtime':
      return `Загружены актуальные данные (${String(r.title || 'Google')})`;
    case 'list_meetings':
      return `Совещаний в базе: ${Array.isArray(r.meetings) ? r.meetings.length : 0}`;
    case 'list_telegram_groups':
      return `Групп Telegram: ${Array.isArray(r.groups) ? r.groups.length : 0}`;
    case 'read_telegram_messages':
      return `Сообщений Telegram: ${Array.isArray(r.messages) ? r.messages.length : 0}`;
    case 'send_telegram_message':
      return 'Сообщение отправлено в Telegram';
    case 'propose_telegram_task':
      return `Задача «${String((r.suggestedTask as { title?: string })?.title || '')}» предложена в Telegram и в приложении`;
    case 'analyze_telegram_group':
      return `Найдено и предложено задач: ${Array.isArray(r.proposedTasks) ? r.proposedTasks.length : 0}`;
    case 'propose_interactive_form':
      return 'Подготовлена интерактивная форма для пользователя';
    case 'publish_workspace_artifact':
      return 'Материалы опубликованы в правой рабочей области';
    default:
      return 'Шаг выполнен';
  }
}

function buildWeekDatesHint(): string {
  const daysRu = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const now = new Date();
  const lines: string[] = [];
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getTime() + i * 86_400_000);
    const isoDate = d.toISOString().slice(0, 10);
    const dayName = daysRu[d.getDay()];
    lines.push(
      i === 0
        ? `сегодня=${isoDate}(${dayName})`
        : i === 1
          ? `завтра=${isoDate}(${dayName})`
          : `${isoDate.slice(5)}(${dayName})`,
    );
  }
  return lines.join(', ');
}

function sanitizeToolSchema(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { type: 'object', properties: {} };
  }
  const clone = { ...(raw as Record<string, unknown>) };
  delete clone.$schema;
  delete clone.$id;
  if (Array.isArray(clone.type)) {
    const nonNull = clone.type.filter((t) => typeof t === 'string' && t !== 'null');
    clone.type = typeof nonNull[0] === 'string' ? nonNull[0] : 'string';
  }
  if (clone.type === 'object' || clone.properties) {
    clone.type = 'object';
    const rawProps =
      clone.properties && typeof clone.properties === 'object' && !Array.isArray(clone.properties)
        ? (clone.properties as Record<string, unknown>)
        : {};
    const nextProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawProps)) {
      nextProps[k] = sanitizeToolSchema(v);
    }
    clone.properties = nextProps;
  }
  if (clone.items) {
    clone.items = sanitizeToolSchema(clone.items);
  }
  return clone;
}

function sanitizeTurnHistory(
  turns: Array<{ role: 'user' | 'assistant'; content: string }>,
  maxTurns: number,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  // Collapse consecutive same-role entries and drop any leading assistant seed messages
  const collapsed: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const t of turns) {
    const text = (t.content || '').trim();
    if (!text) continue;
    const prev = collapsed[collapsed.length - 1];
    if (prev && prev.role === t.role) {
      if (prev.content !== text) {
        prev.content = `${prev.content}\n\n${text}`;
      }
    } else {
      collapsed.push({ role: t.role, content: text });
    }
  }
  const sliced = collapsed.slice(-maxTurns);
  while (sliced.length > 0 && sliced[0].role !== 'user') {
    sliced.shift();
  }
  if (sliced.length > 0 && sliced[sliced.length - 1].role === 'user') {
    // Trailing user turn is kept only if caller didn't already separate it; callers append current userTurn separately
    sliced.pop();
  }
  return sliced;
}

export type AgentStreamEvent =
  | { type: 'status'; text: string }
  | { type: 'step'; step: ReasoningStep }
  | { type: 'delta'; delta: string }
  | { type: 'replace'; content: string };

export async function runAgentTurn(params: {
  chat: ChatSession;
  userText: string;
  language: 'ru' | 'en';
  model?: string;
  reasoningEffort?: ReasoningEffort;
  selectedTelegramChatId?: number;
  excludeMessageId?: string;
  onStreamEvent?: (event: AgentStreamEvent) => void;
}): Promise<{
  assistantMessage: ChatMessage;
  updatedTitle?: string;
  mutatedState: boolean;
}> {
  const apiKey = store.getOpenAiKey();
  const db = store.getDb();
  const activeBaseUrl = store.getOpenAiBaseUrl();
  const requestedModel = (params.model || db.settings.openaiModel || 'gpt-6-luna').trim();
  let model = resolveGatewayModelId(requestedModel, db.settings.openaiAvailableModels);
  const reasoningSpec = getModelReasoningSpec(model, activeBaseUrl);
  const savedModelReasoning = db.settings.reasoningByModel?.[model];
  const rawReasoning: ReasoningEffort = isReasoningEffort(params.reasoningEffort)
    ? params.reasoningEffort
    : isReasoningEffort(savedModelReasoning)
      ? savedModelReasoning
      : reasoningSpec.defaultEffort;
  const effectiveReasoning = normalizeReasoningForModel(rawReasoning, model, activeBaseUrl);
  const shouldSendReasoning = reasoningSpec.supported && effectiveReasoning !== 'off';
  const wireReasoningEffort: 'low' | 'medium' | 'high' | 'xhigh' =
    effectiveReasoning === 'off'
      ? 'low'
      : effectiveReasoning === 'xhigh' && reasoningSpec.provider !== 'openai'
        ? 'high'
        : effectiveReasoning;
  const started = Date.now();

  if (!apiKey) {
    const durationSec = roundDurationSec(Date.now() - started);
    const noKeyMsg: ChatMessage = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      chatId: params.chat.id,
      role: 'assistant',
      content:
        params.language === 'en'
          ? 'OpenAI API token is not configured. Open Settings -> Access to add and verify your OpenAI token.'
          : 'Токен OpenAI не настроен. Откройте «Настройки» -> «Доступы», введите токен OpenAI и нажмите «Сохранить».',
      createdAt: new Date().toISOString(),
      reasoningSteps: [
        {
          id: 'rs-nokey',
          stepTitle: 'Проверка конфигурации OpenAI',
          toolNameRu: 'Проверка доступа OpenAI',
          thought:
            'Ассистент работает строго по токену OpenAI из настроек. Токен отсутствует.',
          outcome: 'Ожидается ввод токена OpenAI в разделе Настройки.',
          durationMs: 12,
        },
      ],
      metrics: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec,
        costUsd: 0,
        costRub: 0,
        model,
        reasoningEffort: shouldSendReasoning ? effectiveReasoning : undefined,
      },
    };
    params.onStreamEvent?.({ type: 'replace', content: noKeyMsg.content });
    return { assistantMessage: noKeyMsg, mutatedState: false };
  }

  const client = createOpenAiClient(apiKey);
  const rawHistory = (db.messages[params.chat.id] || []).filter(
    (m) => m.id !== params.excludeMessageId,
  );
  const history = sanitizeTurnHistory(
    rawHistory.map((m) => ({ role: m.role, content: m.content })),
    12,
  );

  const selectedTgGroup =
    params.selectedTelegramChatId !== undefined
      ? (db.telegramGroups || []).find((g) => g.chatId === params.selectedTelegramChatId)
      : (db.telegramGroups || [])[0];

  const contextHintMap: Record<string, string> = {
    tasks:
      'Вкладка «Задачи»: управляй задачами Todoist и «Предлагаемыми задачами».',
    calendar:
      'Вкладка «Календарь»: просматривай и создавай события Google Календаря.',
    documents:
      'Вкладка «Документы»: ищи по RAG-базе, создавай документы и читай Google-ссылки.',
    meetings:
      'Вкладка «Совещания»: разбирай встречи, ищи детали и создавай итоговые документы.',
    telegram: selectedTgGroup
      ? `Вкладка «Telegram» (выбрана группа «${selectedTgGroup.title}», chatId=${selectedTgGroup.chatId}): работай с перепиской, отправкой, анализом поручений и всеми инструментами (Календарь, Todoist, RAG).`
      : 'Вкладка «Telegram»: работай с группами Telegram и всеми доступными инструментами (Календарь, Todoist, RAG).',
    general:
      'Общий чат: при таблицах, планах и списках вызывай publish_workspace_artifact.',
  };

  const scopeHint =
    params.chat.kind === 'tool' && params.chat.toolId
      ? contextHintMap[params.chat.toolId]
      : contextHintMap.general;

  const nowIso = new Date().toISOString();
  const weekHint = buildWeekDatesHint();
  const systemPrompt = [
    'Ты — AI бизнес-ассистент FocusDesk.',
    `Дата (ISO): ${nowIso}. Дни: ${weekHint}.`,
    scopeHint,
    `Язык ответа: ${params.language === 'en' ? 'английский' : 'русский'}. Отвечай кратко и по делу, вызывай нужные инструменты (RAG, Todoist, Календарь, Документы, Совещания, Telegram). Не выдумывай данные, если интеграция не настроена.`,
  ].join('\n');

  const openAiMessages: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    ...history.map(
      (m): ChatCompletionMessageParam => ({
        role: m.role,
        content: m.content,
      }),
    ),
    { role: 'user', content: params.userText },
  ];

  const reasoningSteps: ReasoningStep[] = [];
  const toolsCalledRu: string[] = [];
  const artifacts: WorkspaceArtifact[] = [];
  const toolCallCounts = new Map<string, number>();
  let formSpec: InteractiveFormSpec | undefined;
  let mutatedState = false;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let finalReplyText = '';

  // Load external MCP tools if MCP server URL is configured
  const mcpServerUrl = (db.settings.openaiMcpServerUrl || '').trim();
  const mcpToolMap = new Map<string, { rawName: string; sessionId?: string }>();
  const activeTools: ChatCompletionTool[] = [...AGENT_TOOLS];
  if (mcpServerUrl) {
    try {
      const mcp = await discoverMcpTools(mcpServerUrl);
      for (const mt of mcp.tools) {
        const safeFnName = `mcp__${mt.name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        mcpToolMap.set(safeFnName, { rawName: mt.name, sessionId: mcp.sessionId });
        activeTools.push({
          type: 'function',
          function: {
            name: safeFnName,
            description: mt.description || `Внешний MCP-инструмент ${mt.name}`,
            parameters: sanitizeToolSchema(mt.inputSchema),
          },
        });
      }
      if (mcp.tools.length > 0) {
        reasoningSteps.push({
          id: `rs-mcp-init`,
          stepTitle: 'Подключение инструментов MCP-сервера',
          toolNameRu: 'Подключение MCP-сервера',
          thought: `Обнаружены внешние инструменты на MCP-сервере (${mcp.tools.length}).`,
          outcome: mcp.tools.map((t) => t.name).join(', '),
        });
      }
    } catch (err) {
      reasoningSteps.push({
        id: `rs-mcp-err`,
        stepTitle: 'Проверка внешнего MCP-сервера',
        toolNameRu: 'Подключение MCP-сервера',
        thought: 'Не удалось получить список инструментов с указанного MCP-сервера.',
        outcome: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const executeToolAction = async (
    fnName: string,
    args: Record<string, unknown>,
  ): Promise<{ toolResult: unknown; labelRu: string; isRepeatedLoop: boolean; repeatCount: number }> => {
    const mcpEntry = mcpToolMap.get(fnName);
    const labelRu = mcpEntry
      ? `Внешний MCP-инструмент (${mcpEntry.rawName})`
      : TOOL_LABELS_RU[fnName] || fnName;
    if (!toolsCalledRu.includes(labelRu)) toolsCalledRu.push(labelRu);
    params.onStreamEvent?.({
      type: 'status',
      text: params.language === 'en' ? `Running: ${labelRu}` : `Выполняю: ${labelRu}`,
    });

    const tStart = Date.now();
    let toolResult: unknown;

    try {
      switch (fnName) {
        case 'search_knowledge_base': {
          const query = String(args.query || '');
          const topK = Number(args.top_k || 5);
          const filter = args.source_filter as
            | 'document'
            | 'meeting'
            | 'calendar'
            | undefined;
          const { hits } = await searchRagChunks(query, topK, filter);
          toolResult = { hits };
          break;
        }
        case 'list_todoist_tasks': {
          const data = await fetchTodoistWorkspaceData();
          toolResult = { projects: data.projects, tasks: data.tasks };
          break;
        }
        case 'create_todoist_task': {
          const task = await createTodoistTaskApi({
            content: String(args.content),
            description: args.description ? String(args.description) : undefined,
            project_id: args.project_id ? String(args.project_id) : undefined,
            priority: args.priority ? (Number(args.priority) as 1 | 2 | 3 | 4) : undefined,
            due_date: args.due_date ? String(args.due_date) : undefined,
          });
          mutatedState = true;
          toolResult = { task };
          break;
        }
        case 'complete_todoist_task': {
          await toggleTodoistTaskApi(String(args.task_id), true);
          mutatedState = true;
          toolResult = { ok: true };
          break;
        }
        case 'list_suggested_tasks': {
          toolResult = { tasks: db.suggestedTasks };
          break;
        }
        case 'manage_suggested_tasks': {
          const targetKey = String(args.suggested_task_id || '').toLowerCase();
          const action = String(args.action || 'create');
          const match =
            db.suggestedTasks.find((t) => t.id.toLowerCase() === targetKey) ||
            db.suggestedTasks.find((t) => t.title.toLowerCase().includes(targetKey));
          if (!match) {
            toolResult = { error: 'Предложенная задача не найдена' };
            break;
          }
          if (action === 'dismiss') {
            match.status = 'dismissed';
            store.saveDb();
            mutatedState = true;
            toolResult = { message: `Предложение «${match.title}» отклонено` };
          } else {
            let createdId: string | undefined;
            if (store.getTodoistToken()) {
              const created = await createTodoistTaskApi({
                content: match.title,
                description: match.description,
                project_id: args.project_id ? String(args.project_id) : undefined,
                priority: match.priority,
                due_date: match.dueDate,
              });
              createdId = created.id;
            } else {
              throw new Error(
                'Токен Todoist не настроен. Подключите Todoist в Настройках для создания задачи.',
              );
            }
            match.status = 'created';
            match.createdTaskId = createdId;
            store.saveDb();
            mutatedState = true;
            toolResult = {
              message: `Задача «${match.title}» создана в Todoist`,
              createdTaskId: createdId,
            };
          }
          break;
        }
        case 'list_calendar_events': {
          const events = await fetchGoogleCalendarEvents(
            String(args.time_min),
            String(args.time_max),
          );
          toolResult = { events };
          break;
        }
        case 'create_calendar_event': {
          const event = await createGoogleCalendarEventApi({
            summary: String(args.summary),
            description: args.description ? String(args.description) : undefined,
            location: args.location ? String(args.location) : undefined,
            start: String(args.start),
            end: String(args.end),
            colorId: args.color_id ? String(args.color_id) : undefined,
          });
          mutatedState = true;
          toolResult = { event };
          break;
        }
        case 'list_documents': {
          toolResult = {
            documents: db.documents.map((d) => ({
              id: d.id,
              title: d.title,
              sourceType: d.sourceType,
              sourceUrl: d.sourceUrl,
              chunkCount: d.chunkCount,
              updatedAt: d.updatedAt,
            })),
          };
          break;
        }
        case 'create_document': {
          const title = String(args.title || 'Новый документ');
          const content = String(args.content || '');
          const docType = args.doc_type === 'rich' ? 'rich' : 'text';
          const newDoc: DocumentItem = {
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
            sourceId: newDoc.id,
            sourceTitle: newDoc.title,
            text: `${newDoc.title}\n${newDoc.content}`,
          });
          newDoc.chunkCount = chunkCount;
          db.documents.unshift(newDoc);
          store.saveDb();
          mutatedState = true;
          toolResult = { document: { id: newDoc.id, title: newDoc.title, chunkCount } };
          break;
        }
        case 'fetch_google_link_realtime': {
          let targetUrl = args.url ? String(args.url) : '';
          const existingDoc = args.document_id
            ? db.documents.find((d) => d.id === String(args.document_id))
            : undefined;
          if (!targetUrl && existingDoc?.sourceUrl) {
            targetUrl = existingDoc.sourceUrl;
          }
          if (!targetUrl) {
            throw new Error('Не указана ссылка на Google Документ');
          }
          const fresh = await fetchPublicGoogleDocument(targetUrl);
          if (existingDoc) {
            existingDoc.title = fresh.title;
            existingDoc.content = fresh.content;
            existingDoc.lastSyncedAt = new Date().toISOString();
            existingDoc.updatedAt = new Date().toISOString();
            const { chunkCount } = await indexContentIntoRag({
              sourceType: 'document',
              sourceId: existingDoc.id,
              sourceTitle: existingDoc.title,
              text: `${existingDoc.title}\n${existingDoc.content}`,
            });
            existingDoc.chunkCount = chunkCount;
            store.saveDb();
            mutatedState = true;
          }
          toolResult = {
            title: fresh.title,
            kind: fresh.kind,
            contentPreview: fresh.content.slice(0, 4000),
          };
          break;
        }
        case 'list_meetings': {
          toolResult = {
            meetings: db.meetings.map((m) => ({
              id: m.id,
              title: m.title,
              startedAt: m.startedAt,
              durationLabel: m.durationLabel,
              summary: m.summary,
              keyDecisions: m.keyDecisions,
            })),
          };
          break;
        }
        case 'list_telegram_groups': {
          toolResult = { groups: listTelegramGroups() };
          break;
        }
        case 'read_telegram_messages': {
          const targetId =
            Number(args.chat_id) ||
            params.selectedTelegramChatId ||
            listTelegramGroups()[0]?.chatId;
          if (!targetId) {
            toolResult = { error: 'Нет доступных Telegram-групп', messages: [] };
            break;
          }
          const limit = Math.max(1, Math.min(80, Number(args.limit) || 25));
          const msgs = getTelegramGroupMessages(targetId).slice(-limit);
          toolResult = { chatId: targetId, messages: msgs };
          break;
        }
        case 'send_telegram_message': {
          const targetId =
            Number(args.chat_id) ||
            params.selectedTelegramChatId ||
            listTelegramGroups()[0]?.chatId;
          if (!targetId) {
            throw new Error('Выберите Telegram-группу или укажите chat_id');
          }
          const textToSend = String(args.text || '').trim();
          if (!textToSend) {
            throw new Error('Текст сообщения пустой');
          }
          const sent = await sendTelegramTextMessage({
            chatId: targetId,
            text: textToSend,
          });
          mutatedState = true;
          toolResult = { ok: true, chatId: targetId, sentMessage: sent.item };
          break;
        }
        case 'propose_telegram_task': {
          const targetId =
            Number(args.chat_id) ||
            params.selectedTelegramChatId ||
            listTelegramGroups()[0]?.chatId;
          if (!targetId) {
            throw new Error('Выберите Telegram-группу или укажите chat_id');
          }
          const proposed = await proposeTaskToTelegram({
            chatId: targetId,
            title: String(args.title || 'Новая задача'),
            description: String(args.description || ''),
            dueDate: String(args.due_date || ''),
            priority: (Number(args.priority) || 3) as 1 | 2 | 3 | 4,
            suggestedProject: args.suggested_project
              ? String(args.suggested_project)
              : undefined,
            sendToTelegram: args.send_to_telegram !== false,
          });
          mutatedState = true;
          toolResult = proposed;
          break;
        }
        case 'analyze_telegram_group': {
          const targetId =
            Number(args.chat_id) ||
            params.selectedTelegramChatId ||
            listTelegramGroups()[0]?.chatId;
          if (!targetId) {
            throw new Error('Выберите Telegram-группу или укажите chat_id');
          }
          const proposedTasks = await analyzeTelegramGroupForTasks(targetId, {
            onlyUnanalyzed: false,
            sendProposalsToTelegram: args.send_to_telegram !== false,
          });
          mutatedState = true;
          toolResult = { chatId: targetId, proposedTasks };
          break;
        }
        case 'propose_interactive_form': {
          formSpec = {
            formId: `form-${crypto.randomUUID().slice(0, 8)}`,
            title: String(args.title || 'Подтвердите действие'),
            description: args.description ? String(args.description) : undefined,
            actionType: String(args.action_type || 'custom_confirm'),
            submitLabel: String(args.submit_label || 'Подтвердить'),
            cancelLabel: args.cancel_label ? String(args.cancel_label) : 'Отмена',
            fields: Array.isArray(args.fields)
              ? (args.fields as InteractiveFormSpec['fields'])
              : [],
          };
          toolResult = { ok: true, formId: formSpec.formId };
          break;
        }
        case 'publish_workspace_artifact': {
          const art: WorkspaceArtifact = {
            id: `art-${crypto.randomUUID().slice(0, 8)}`,
            type: (args.type as WorkspaceArtifact['type']) || 'summary',
            title: String(args.title || 'Материалы'),
            subtitle: args.subtitle ? String(args.subtitle) : undefined,
            columns: Array.isArray(args.columns) ? (args.columns as string[]) : undefined,
            rows: Array.isArray(args.rows) ? (args.rows as string[][]) : undefined,
            items: Array.isArray(args.items)
              ? (args.items as WorkspaceArtifact['items'])
              : undefined,
            content: args.content ? String(args.content) : undefined,
            links: Array.isArray(args.links)
              ? (args.links as WorkspaceArtifact['links'])
              : undefined,
            createdAt: new Date().toISOString(),
          };
          artifacts.push(art);
          toolResult = { ok: true, artifactId: art.id };
          break;
        }
        default: {
          if (mcpEntry && mcpServerUrl) {
            toolResult = await invokeMcpTool(
              mcpServerUrl,
              mcpEntry.rawName,
              args,
              mcpEntry.sessionId,
            );
          } else {
            toolResult = { error: `Неизвестный инструмент: ${fnName}` };
          }
        }
      }
    } catch (err) {
      toolResult = { error: err instanceof Error ? err.message : String(err) };
    }

    const sig = `${fnName}:${JSON.stringify(args || {})}`;
    const repeatCount = (toolCallCounts.get(sig) || 0) + 1;
    toolCallCounts.set(sig, repeatCount);
    const isRepeatedLoop = repeatCount >= 2;

    const tDur = Date.now() - tStart;
    const step: ReasoningStep = {
      id: `rs-${crypto.randomUUID().slice(0, 6)}`,
      stepTitle: labelRu,
      toolNameRu: labelRu,
      thought: isRepeatedLoop
        ? `Повторный циклический вызов «${labelRu}» с теми же параметрами.`
        : `Выполняю «${labelRu}» для обработки запроса пользователя.`,
      outcome: summarizeToolOutcomeRu(fnName, toolResult),
      durationMs: tDur,
      isLoop: isRepeatedLoop || undefined,
    };
    reasoningSteps.push(step);
    params.onStreamEvent?.({ type: 'step', step });

    return { toolResult, labelRu, isRepeatedLoop, repeatCount };
  };

  const buildCompactTools = () => {
    const mcpNames = Array.from(mcpToolMap.values()).map((m) => m.rawName);
    const list: Array<{
      type: 'function';
      name: string;
      description: string;
      parameters: Record<string, unknown>;
      strict: boolean;
    }> = [
      {
        type: 'function',
        name: 'workspace_data',
        description:
          'Поиск по RAG (search_rag), документы (list_documents, create_document), Google-ссылки (fetch_google_link), совещания (list_meetings).',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: [
                'search_rag',
                'list_documents',
                'create_document',
                'fetch_google_link',
                'list_meetings',
              ],
            },
            query: { type: 'string' },
            title: { type: 'string' },
            content: { type: 'string' },
            doc_type: { type: 'string', enum: ['text', 'rich'] },
            url: { type: 'string' },
            document_id: { type: 'string' },
          },
          required: ['action'],
          additionalProperties: false,
        },
        strict: false,
      },
      {
        type: 'function',
        name: 'productivity_actions',
        description:
          'Todoist (list_tasks, create_task, complete_task), предлагаемые задачи (list_suggested, manage_suggested) и Google Календарь (list_calendar, create_calendar).',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: [
                'list_tasks',
                'create_task',
                'complete_task',
                'list_suggested',
                'manage_suggested',
                'list_calendar',
                'create_calendar',
              ],
            },
            id: { type: 'string' },
            decision: { type: 'string', enum: ['create', 'dismiss'] },
            title: { type: 'string' },
            description: { type: 'string' },
            due_date: { type: 'string' },
            start: { type: 'string' },
            end: { type: 'string' },
            time_min: { type: 'string' },
            time_max: { type: 'string' },
            priority: { type: 'number' },
          },
          required: ['action'],
          additionalProperties: false,
        },
        strict: false,
      },
      {
        type: 'function',
        name: 'ui_interaction',
        description:
          'Форма подтверждения (mode=form) или артефакт справа (mode=artifact). Параметры JSON-строкой в payload_json.',
        parameters: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['form', 'artifact'] },
            payload_json: { type: 'string' },
          },
          required: ['mode', 'payload_json'],
          additionalProperties: false,
        },
        strict: false,
      },
      {
        type: 'function',
        name: 'telegram_actions',
        description:
          'Telegram: list_groups, read_messages, send_message, propose_task, analyze_group.',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: [
                'list_groups',
                'read_messages',
                'send_message',
                'propose_task',
                'analyze_group',
              ],
            },
            chat_id: { type: 'number' },
            text: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            due_date: { type: 'string' },
            priority: { type: 'number' },
            suggested_project: { type: 'string' },
            limit: { type: 'number' },
          },
          required: ['action'],
          additionalProperties: false,
        },
        strict: false,
      },
    ];

    if (mcpNames.length > 0) {
      list.push({
        type: 'function',
        name: 'external_mcp',
        description: `Вызов MCP-инструмента: ${mcpNames.join(', ')}.`,
        parameters: {
          type: 'object',
          properties: {
            tool_name: { type: 'string' },
            arguments_json: { type: 'string' },
          },
          required: ['tool_name'],
          additionalProperties: false,
        },
        strict: false,
      });
    }
    return list;
  };

  let modelDiscoveredLazily = false;
  const ensureGatewayModelResolved = async () => {
    if (modelDiscoveredLazily) return;
    modelDiscoveredLazily = true;
    if (db.settings.openaiAvailableModels && db.settings.openaiAvailableModels.length > 0) {
      return;
    }
    try {
      const discovered = await fetchOpenAiModels(apiKey);
      if (discovered.length > 0) {
        model = resolveGatewayModelId(requestedModel, discovered);
      }
    } catch {
      // /models may be unsupported on some endpoints
    }
  };

  const runViaResponsesApi = async () => {
    const compactTools = buildCompactTools();
    const relaxedCompactTools = compactTools.map((t) => {
      const paramsCopy = { ...(t.parameters as Record<string, unknown>) };
      delete paramsCopy.additionalProperties;
      return {
        type: 'function' as const,
        name: t.name,
        description: t.description,
        parameters: paramsCopy,
      };
    });

    const inputItems: Array<Record<string, unknown>> = [
      ...history.slice(-6).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1200),
      })),
      { role: 'user', content: params.userText.slice(0, 3000) },
    ];

    const singleTurnTextInput =
      history.length > 0
        ? `Контекст:\n${history
            .slice(-4)
            .map((m) => `${m.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${m.content.slice(0, 300)}`)
            .join('\n')}\n\nЗапрос: ${params.userText.slice(0, 2500)}`
        : params.userText.slice(0, 3000);

    let omitStrictAndToolChoice = false;
    let useStringInput = false;
    let disableToolsInResponses = false;

    for (let iter = 0; iter < 5; iter++) {
      let resp;
      const currentInput =
        iter === 0 && useStringInput
          ? singleTurnTextInput
          : (inputItems as unknown as Parameters<typeof client.responses.create>[0]['input']);
      const currentTools = disableToolsInResponses
        ? undefined
        : omitStrictAndToolChoice
          ? relaxedCompactTools
          : compactTools;

      const callResponses = async (opts: {
        withReasoning: boolean;
        withMaxTokens: boolean;
        withToolChoice: boolean;
        toolsOverride?: typeof compactTools | typeof relaxedCompactTools;
        inputOverride?: unknown;
        instructionsText: string;
      }) => {
        const payload: Record<string, unknown> = {
          model,
          instructions: opts.instructionsText,
          input: opts.inputOverride ?? currentInput,
        };
        if (opts.toolsOverride) {
          payload.tools = opts.toolsOverride;
          if (opts.withToolChoice) {
            payload.tool_choice = 'auto';
          }
        }
        if (opts.withReasoning && shouldSendReasoning) {
          payload.reasoning = {
            effort: wireReasoningEffort === 'xhigh' ? 'high' : wireReasoningEffort,
          };
        }
        if (opts.withMaxTokens) {
          payload.max_output_tokens = 1024;
        }
        return (await client.responses.create(
          payload as unknown as ResponseCreateParamsNonStreaming,
        )) as OpenAiResponse;
      };

      try {
        resp = await callResponses({
          withReasoning: shouldSendReasoning && !omitStrictAndToolChoice,
          withMaxTokens: !omitStrictAndToolChoice,
          withToolChoice: !omitStrictAndToolChoice,
          toolsOverride: currentTools,
          instructionsText: systemPrompt.slice(0, 1200),
        });
      } catch (rErr) {
        const rStatus = (rErr as { status?: number })?.status;
        if (rStatus !== 400 && rStatus !== 404) throw rErr;

        await ensureGatewayModelResolved();

        try {
          resp = await callResponses({
            withReasoning: false,
            withMaxTokens: false,
            withToolChoice: true,
            toolsOverride: compactTools,
            instructionsText: systemPrompt.slice(0, 1000),
          });
        } catch (rErr2) {
          const rStatus2 = (rErr2 as { status?: number })?.status;
          if (rStatus2 !== 400 && rStatus2 !== 404) throw rErr2;

          omitStrictAndToolChoice = true;
          try {
            resp = await callResponses({
              withReasoning: false,
              withMaxTokens: false,
              withToolChoice: false,
              toolsOverride: relaxedCompactTools,
              instructionsText: systemPrompt.slice(0, 900),
            });
          } catch (rErr3) {
            const rStatus3 = (rErr3 as { status?: number })?.status;
            if (iter !== 0 || (rStatus3 !== 400 && rStatus3 !== 404)) throw rErr3;

            useStringInput = true;
            inputItems.splice(0, inputItems.length, {
              role: 'user',
              content: singleTurnTextInput,
            });
            try {
              resp = await callResponses({
                withReasoning: false,
                withMaxTokens: false,
                withToolChoice: false,
                toolsOverride: relaxedCompactTools,
                inputOverride: singleTurnTextInput,
                instructionsText: systemPrompt.slice(0, 700),
              });
            } catch (rErr4) {
              const rStatus4 = (rErr4 as { status?: number })?.status;
              if (rStatus4 !== 400 && rStatus4 !== 404) throw rErr4;

              disableToolsInResponses = true;
              resp = await callResponses({
                withReasoning: false,
                withMaxTokens: false,
                withToolChoice: false,
                inputOverride: singleTurnTextInput,
                instructionsText:
                  'Ты — AI бизнес-ассистент FocusDesk. Отвечай кратко и по делу на языке пользователя.',
              });
            }
          }
        }
      }

      totalPromptTokens += resp.usage?.input_tokens ?? 0;
      totalCompletionTokens += resp.usage?.output_tokens ?? 0;

      const outputs = (resp.output || []) as Array<{
        type: string;
        call_id?: string;
        name?: string;
        arguments?: string;
      }>;
      const fnCalls = outputs.filter((o) => o.type === 'function_call');

      if (fnCalls.length === 0) {
        finalReplyText = (resp.output_text || '').trim();
        if (finalReplyText) {
          params.onStreamEvent?.({ type: 'replace', content: finalReplyText });
        }
        break;
      }

      for (const fc of fnCalls) {
        const callId = fc.call_id || `call_${crypto.randomUUID().slice(0, 6)}`;
        let rawArgs: Record<string, unknown> = {};
        try {
          rawArgs = fc.arguments ? JSON.parse(fc.arguments) : {};
        } catch {
          rawArgs = {};
        }

        inputItems.push({
          type: 'function_call',
          call_id: callId,
          name: fc.name,
          arguments: fc.arguments || '{}',
        });

        let mappedFn = '';
        let mappedArgs: Record<string, unknown> = rawArgs;
        if (fc.name === 'workspace_data') {
          const act = String(rawArgs.action || '');
          const map: Record<string, string> = {
            search_rag: 'search_knowledge_base',
            list_documents: 'list_documents',
            create_document: 'create_document',
            fetch_google_link: 'fetch_google_link_realtime',
            list_meetings: 'list_meetings',
          };
          mappedFn = map[act] || 'search_knowledge_base';
        } else if (fc.name === 'productivity_actions') {
          const act = String(rawArgs.action || '');
          const map: Record<string, string> = {
            list_tasks: 'list_todoist_tasks',
            create_task: 'create_todoist_task',
            complete_task: 'complete_todoist_task',
            list_suggested: 'list_suggested_tasks',
            manage_suggested: 'manage_suggested_tasks',
            list_calendar: 'list_calendar_events',
            create_calendar: 'create_calendar_event',
          };
          mappedFn = map[act] || 'list_todoist_tasks';
          mappedArgs = {
            ...rawArgs,
            content: rawArgs.title,
            task_id: rawArgs.id,
            suggested_task_id: rawArgs.id,
            action: rawArgs.decision || 'create',
            summary: rawArgs.title,
          };
        } else if (fc.name === 'ui_interaction') {
          mappedFn =
            rawArgs.mode === 'form'
              ? 'propose_interactive_form'
              : 'publish_workspace_artifact';
          try {
            mappedArgs = rawArgs.payload_json
              ? JSON.parse(String(rawArgs.payload_json))
              : {};
          } catch {
            mappedArgs = {};
          }
        } else if (fc.name === 'telegram_actions') {
          const act = String(rawArgs.action || '');
          const map: Record<string, string> = {
            list_groups: 'list_telegram_groups',
            read_messages: 'read_telegram_messages',
            send_message: 'send_telegram_message',
            propose_task: 'propose_telegram_task',
            analyze_group: 'analyze_telegram_group',
          };
          mappedFn = map[act] || 'list_telegram_groups';
        } else if (fc.name === 'external_mcp') {
          const requestedName = String(rawArgs.tool_name || '');
          const matchedKey = Array.from(mcpToolMap.entries()).find(
            ([, v]) => v.rawName === requestedName,
          )?.[0];
          mappedFn = matchedKey || `mcp__${requestedName}`;
          try {
            mappedArgs = rawArgs.arguments_json
              ? JSON.parse(String(rawArgs.arguments_json))
              : {};
          } catch {
            mappedArgs = {};
          }
        }

        const { toolResult, repeatCount } = await executeToolAction(mappedFn, mappedArgs);
        const serialized = JSON.stringify(toolResult).slice(0, 3200);
        inputItems.push({
          type: 'function_call_output',
          call_id: callId,
          output: serialized,
        });
        if (repeatCount >= 3) {
          disableToolsInResponses = true;
        }
      }
    }
  };

  let usedResponsesFallback = false;
  let allowReasoningParam = shouldSendReasoning;
  let omitToolChoiceInChat = false;
  let chatToolMode: 'full' | 'compact' = 'full';
  let allowStreamOptions = true;
  const compactChatTools: ChatCompletionTool[] = buildCompactTools().map((ct) => {
    const paramsCopy = { ...(ct.parameters as Record<string, unknown>) };
    delete paramsCopy.additionalProperties;
    return {
      type: 'function',
      function: {
        name: ct.name,
        description: ct.description,
        parameters: paramsCopy,
      },
    };
  });

  const runChatCompletionTurn = async (opts: {
    tools: ChatCompletionTool[];
    includeToolChoice: boolean;
    includeReasoning: boolean;
  }): Promise<{
    content: string;
    toolCalls: ChatCompletionMessageToolCall[];
    promptTokens: number;
    completionTokens: number;
    streamedAnyDelta: boolean;
  }> => {
    if (!params.onStreamEvent) {
      const chatPayload: ChatCompletionCreateParamsNonStreaming & {
        reasoning_effort?: 'low' | 'medium' | 'high' | 'xhigh';
      } = {
        model,
        messages: openAiMessages,
        tools: opts.tools,
      };
      if (opts.includeToolChoice) {
        chatPayload.tool_choice = 'auto';
      }
      if (opts.includeReasoning && shouldSendReasoning) {
        chatPayload.reasoning_effort = wireReasoningEffort;
      }
      const resp: ChatCompletion = await client.chat.completions.create(chatPayload);
      const msg = resp.choices[0]?.message;
      return {
        content: msg?.content || '',
        toolCalls: msg?.tool_calls || [],
        promptTokens: resp.usage?.prompt_tokens ?? 0,
        completionTokens: resp.usage?.completion_tokens ?? 0,
        streamedAnyDelta: false,
      };
    }

    const buildStreamPayload = (
      withStreamOptions: boolean,
    ): ChatCompletionCreateParamsStreaming & {
      reasoning_effort?: 'low' | 'medium' | 'high' | 'xhigh';
    } => {
      const payload: ChatCompletionCreateParamsStreaming & {
        reasoning_effort?: 'low' | 'medium' | 'high' | 'xhigh';
      } = {
        model,
        messages: openAiMessages,
        tools: opts.tools,
        stream: true,
      };
      if (withStreamOptions) {
        payload.stream_options = { include_usage: true };
      }
      if (opts.includeToolChoice) {
        payload.tool_choice = 'auto';
      }
      if (opts.includeReasoning && shouldSendReasoning) {
        payload.reasoning_effort = wireReasoningEffort;
      }
      return payload;
    };

    let stream: Awaited<ReturnType<typeof client.chat.completions.create>>;
    try {
      stream = await client.chat.completions.create(buildStreamPayload(allowStreamOptions));
    } catch (firstStreamErr) {
      const firstStatus = (firstStreamErr as { status?: number })?.status;
      if (allowStreamOptions && (firstStatus === 400 || firstStatus === 422)) {
        allowStreamOptions = false;
        stream = await client.chat.completions.create(buildStreamPayload(false));
      } else {
        throw firstStreamErr;
      }
    }

    let content = '';
    let streamedAnyDelta = false;
    let promptTokens = 0;
    let completionTokens = 0;
    const toolMap = new Map<
      number,
      { id: string; name: string; arguments: string }
    >();

    for await (const chunk of stream as AsyncIterable<{
      choices?: Array<{
        delta?: {
          content?: string | null;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
    }>) {
      if (chunk.usage) {
        if (typeof chunk.usage.prompt_tokens === 'number') {
          promptTokens = chunk.usage.prompt_tokens;
        }
        if (typeof chunk.usage.completion_tokens === 'number') {
          completionTokens = chunk.usage.completion_tokens;
        }
      }
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;

      if (typeof delta.content === 'string' && delta.content.length > 0) {
        content += delta.content;
        streamedAnyDelta = true;
        params.onStreamEvent({ type: 'delta', delta: delta.content });
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tcDelta of delta.tool_calls) {
          const idx = typeof tcDelta.index === 'number' ? tcDelta.index : 0;
          const existing = toolMap.get(idx) || {
            id: tcDelta.id || `call_${crypto.randomUUID().slice(0, 8)}`,
            name: '',
            arguments: '',
          };
          if (tcDelta.id) existing.id = tcDelta.id;
          if (tcDelta.function?.name) existing.name += tcDelta.function.name;
          if (tcDelta.function?.arguments) {
            existing.arguments += tcDelta.function.arguments;
          }
          toolMap.set(idx, existing);
        }
      }
    }

    const toolCalls: ChatCompletionMessageToolCall[] = Array.from(toolMap.entries())
      .sort((a, b) => a[0] - b[0])
      .filter(([, tc]) => Boolean(tc.name))
      .map(([, tc]) => ({
        id: tc.id,
        type: 'function' as const,
        function: {
          name: tc.name,
          arguments: tc.arguments || '{}',
        },
      }));

    return {
      content,
      toolCalls,
      promptTokens,
      completionTokens,
      streamedAnyDelta,
    };
  };

  const maxIterations = 6;
  for (let iter = 0; iter < maxIterations; iter++) {
    let turnResult: {
      content: string;
      toolCalls: ChatCompletionMessageToolCall[];
      promptTokens: number;
      completionTokens: number;
      streamedAnyDelta: boolean;
    };
    const toolsForChat = chatToolMode === 'compact' ? compactChatTools : activeTools;
    try {
      turnResult = await runChatCompletionTurn({
        tools: toolsForChat,
        includeToolChoice: !omitToolChoiceInChat,
        includeReasoning: allowReasoningParam,
      });
    } catch (chatErr) {
      const status = (chatErr as { status?: number })?.status;
      if (iter === 0 && (status === 400 || status === 404)) {
        await ensureGatewayModelResolved();
        allowReasoningParam = false;
        try {
          turnResult = await runChatCompletionTurn({
            tools: toolsForChat,
            includeToolChoice: true,
            includeReasoning: false,
          });
        } catch (retryErr) {
          const retryStatus = (retryErr as { status?: number })?.status;
          if (retryStatus === 400 || retryStatus === 404) {
            chatToolMode = 'compact';
            omitToolChoiceInChat = true;
            try {
              turnResult = await runChatCompletionTurn({
                tools: compactChatTools,
                includeToolChoice: false,
                includeReasoning: false,
              });
            } catch (compactErr) {
              const compactStatus = (compactErr as { status?: number })?.status;
              if (compactStatus === 400 || compactStatus === 404) {
                usedResponsesFallback = true;
                await runViaResponsesApi();
                break;
              }
              throw compactErr;
            }
          } else {
            throw retryErr;
          }
        }
      } else {
        throw chatErr;
      }
    }

    totalPromptTokens += turnResult.promptTokens;
    totalCompletionTokens += turnResult.completionTokens;

    if (turnResult.toolCalls.length > 0) {
      if (turnResult.streamedAnyDelta) {
        params.onStreamEvent?.({ type: 'replace', content: '' });
      }
      openAiMessages.push({
        role: 'assistant',
        content: turnResult.content || '',
        tool_calls: turnResult.toolCalls,
      });

      for (const tc of turnResult.toolCalls) {
        if (tc.type !== 'function') continue;
        let args: Record<string, unknown> = {};
        try {
          args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }
        let targetFnName = tc.function.name;
        let mappedArgs = args;
        if (targetFnName === 'workspace_data') {
          const act = String(args.action || '');
          const map: Record<string, string> = {
            search_rag: 'search_knowledge_base',
            list_documents: 'list_documents',
            create_document: 'create_document',
            fetch_google_link: 'fetch_google_link_realtime',
            list_meetings: 'list_meetings',
          };
          targetFnName = map[act] || 'search_knowledge_base';
        } else if (targetFnName === 'productivity_actions') {
          const act = String(args.action || '');
          const map: Record<string, string> = {
            list_tasks: 'list_todoist_tasks',
            create_task: 'create_todoist_task',
            complete_task: 'complete_todoist_task',
            list_suggested: 'list_suggested_tasks',
            manage_suggested: 'manage_suggested_tasks',
            list_calendar: 'list_calendar_events',
            create_calendar: 'create_calendar_event',
          };
          targetFnName = map[act] || 'list_todoist_tasks';
          mappedArgs = {
            ...args,
            content: args.title,
            task_id: args.id,
            suggested_task_id: args.id,
            action: args.decision || 'create',
            summary: args.title,
          };
        } else if (targetFnName === 'ui_interaction') {
          targetFnName =
            args.mode === 'form'
              ? 'propose_interactive_form'
              : 'publish_workspace_artifact';
          try {
            mappedArgs = args.payload_json ? JSON.parse(String(args.payload_json)) : {};
          } catch {
            mappedArgs = {};
          }
        } else if (targetFnName === 'telegram_actions') {
          const act = String(args.action || '');
          const map: Record<string, string> = {
            list_groups: 'list_telegram_groups',
            read_messages: 'read_telegram_messages',
            send_message: 'send_telegram_message',
            propose_task: 'propose_telegram_task',
            analyze_group: 'analyze_telegram_group',
          };
          targetFnName = map[act] || 'list_telegram_groups';
        } else if (targetFnName === 'external_mcp') {
          const requestedName = String(args.tool_name || '');
          const matchedKey = Array.from(mcpToolMap.entries()).find(
            ([, v]) => v.rawName === requestedName,
          )?.[0];
          targetFnName = matchedKey || `mcp__${requestedName}`;
          try {
            mappedArgs = args.arguments_json ? JSON.parse(String(args.arguments_json)) : {};
          } catch {
            mappedArgs = {};
          }
        }
        const { toolResult, repeatCount } = await executeToolAction(targetFnName, mappedArgs);
        openAiMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult),
        });
        if (repeatCount >= 3) {
          openAiMessages.push({
            role: 'system',
            content:
              'Обнаружен повторяющийся цикл вызова одного и того же инструмента. Не вызывай инструменты повторно — сразу дай финальный ответ пользователю на основе уже полученных данных.',
          });
        }
      }
      continue;
    }

    finalReplyText = turnResult.content.trim();
    break;
  }

  if (!finalReplyText) {
    finalReplyText = 'Действие выполнено.';
  }

  // Generate automatic topic title on first user message in a general chat
  let updatedTitle: string | undefined;
  if (params.chat.kind === 'general' && !params.chat.autoTitled) {
    try {
      let candidate = '';
      if (usedResponsesFallback) {
        const titleResp = await client.responses.create({
          model,
          instructions:
            'Сформулируй короткое название темы чата (2–5 слов, без кавычек и точек в конце) на языке запроса.',
          input: params.userText.slice(0, 500),
          max_output_tokens: 48,
        });
        totalPromptTokens += titleResp.usage?.input_tokens ?? 0;
        totalCompletionTokens += titleResp.usage?.output_tokens ?? 0;
        candidate = (titleResp.output_text || '').trim().replace(/["«»\.]+$/g, '');
      } else {
        const titleResp = await client.chat.completions.create({
          model,
          messages: [
            {
              role: 'system',
              content:
                'Сформулируй короткое название темы чата (2–5 слов, без кавычек и точек в конце) на языке запроса.',
            },
            { role: 'user', content: params.userText.slice(0, 500) },
          ],
          max_completion_tokens: 48,
        });
        totalPromptTokens += titleResp.usage?.prompt_tokens ?? 0;
        totalCompletionTokens += titleResp.usage?.completion_tokens ?? 0;
        candidate =
          titleResp.choices[0]?.message?.content?.trim().replace(/["«»\.]+$/g, '') || '';
      }
      if (candidate) {
        params.chat.title = candidate.slice(0, 60);
        params.chat.autoTitled = true;
        updatedTitle = params.chat.title;
      }
    } catch {
      params.chat.title = params.userText.slice(0, 42);
      params.chat.autoTitled = true;
      updatedTitle = params.chat.title;
    }
  }

  if (reasoningSteps.length === 0) {
    reasoningSteps.push({
      id: `rs-${crypto.randomUUID().slice(0, 6)}`,
      stepTitle: 'Анализ контекста диалога',
      thought:
        'Запрос обработан напрямую на основе контекста переписки без вызова внешних инструментов.',
      outcome: 'Сформирован ответ пользователю.',
      durationMs: Math.max(Date.now() - started, 50),
    });
  }

  const durationSec = roundDurationSec(Date.now() - started);
  const totalTokens = totalPromptTokens + totalCompletionTokens;
  const costUsd = calculateCostUsd(model, totalPromptTokens, totalCompletionTokens);
  const costRub = convertUsdToRub(costUsd);

  const assistantMessage: ChatMessage = {
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    chatId: params.chat.id,
    role: 'assistant',
    content: finalReplyText,
    createdAt: new Date().toISOString(),
    reasoningSteps,
    form: formSpec,
    artifacts: artifacts.length > 0 ? artifacts : undefined,
    metrics: {
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      totalTokens,
      durationSec,
      costUsd,
      costRub,
      model,
      reasoningEffort: shouldSendReasoning ? effectiveReasoning : undefined,
    },
  };

  const moduleMap: Record<
    string,
    'chat' | 'tasks' | 'calendar' | 'documents' | 'meetings' | 'telegram'
  > = {
    tasks: 'tasks',
    calendar: 'calendar',
    documents: 'documents',
    meetings: 'meetings',
    telegram: 'telegram',
  };
  const logModule =
    params.chat.kind === 'tool' && params.chat.toolId
      ? moduleMap[params.chat.toolId] || 'chat'
      : 'chat';

  const reasoningPrefix = reasoningSpec.supported
    ? `Ризонинг (${reasoningSpec.titleRu}): ${getReasoningLabel(effectiveReasoning, 'ru', model, activeBaseUrl)}. `
    : '';

  store.addLog({
    module: logModule,
    actionType: `Диалог (${params.chat.title})`,
    decisionSummary: finalReplyText.slice(0, 140),
    reasoningSummary: `${reasoningPrefix}${reasoningSteps.map((s) => `${s.stepTitle}: ${s.outcome || s.thought}`).join(' | ')}`,
    toolsCalledRu: toolsCalledRu.length > 0 ? toolsCalledRu : ['Прямой ответ ассистента'],
    status: 'success',
    model,
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    totalTokens,
    durationSec,
    costUsd,
  });

  return { assistantMessage, updatedTitle, mutatedState };
}

export async function analyzeUploadedMeeting(params: {
  title: string;
  fileName: string;
  mediaType: 'audio' | 'video' | 'transcript';
  transcript: string;
  durationLabel: string;
}): Promise<MeetingItem> {
  const db = store.getDb();
  const apiKey = store.getOpenAiKey();
  const model = resolveGatewayModelId(
    db.settings.openaiModel || 'gpt-6-luna',
    db.settings.openaiAvailableModels,
  );
  const started = Date.now();
  const meetingId = `mtg-${crypto.randomUUID().slice(0, 8)}`;

  // Check existing Todoist tasks if connected to prevent duplicates
  let existingTodoistTitles: string[] = [];
  if (store.getTodoistToken()) {
    try {
      const td = await fetchTodoistWorkspaceData();
      existingTodoistTitles = td.tasks.map((t) => t.content);
    } catch {
      existingTodoistTitles = [];
    }
  }
  const existingSuggestedTitles = db.suggestedTasks
    .filter((s) => s.status !== 'dismissed')
    .map((s) => s.title);

  let summary = params.transcript.slice(0, 320);
  let keyDecisions: string[] = [];
  let extractedTasks: Array<{
    title: string;
    description: string;
    suggestedProject: string;
    priority: 1 | 2 | 3 | 4;
    dueDaysOffset: number;
    duplicateWarning?: string;
  }> = [];
  let proposedDocs: Array<{
    title: string;
    docType: 'text' | 'rich';
    rationale: string;
    content: string;
  }> = [];

  if (apiKey) {
    const client = createOpenAiClient(apiKey);
    const prompt = [
      'Проанализируй транскрипт совещания и верни строго JSON без markdown-обертки со структурой:',
      '{',
      '  "title": "короткое название встречи на русском",',
      '  "summary": "краткое содержание 2-3 предложения на русском",',
      '  "keyDecisions": ["ключевое решение 1", ...],',
      '  "suggestedTasks": [{ "title": "...", "description": "...", "suggestedProject": "Продукт|Финансы|Операционка|Пилоты B2B", "priority": 1..4, "dueDaysOffset": 1..7, "duplicateWarning": "строка если похожа на существующую задачу, иначе пусто" }],',
      '  "proposedDocuments": [{ "title": "Название.md", "docType": "rich"|"text", "rationale": "почему стоит создать этот документ по итогам встречи", "content": "готовый черновик документа" }]',
      '}',
      `Существующие задачи в Todoist: ${JSON.stringify(existingTodoistTitles.slice(0, 40))}`,
      `Уже предложенные задачи: ${JSON.stringify(existingSuggestedTitles.slice(0, 30))}`,
      'Если задача из встречи уже есть среди существующих — НЕ предлагай ее повторно, либо укажи duplicateWarning.',
    ].join('\n');

    try {
      let raw = '{}';
      let pTok = 0;
      let cTok = 0;
      try {
        const resp = await client.chat.completions.create({
          model,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: prompt },
            {
              role: 'user',
              content: `Файл: ${params.fileName}\n\nТранскрипт:\n${params.transcript.slice(0, 6000)}`,
            },
          ],
        });
        raw = resp.choices[0]?.message?.content || '{}';
        pTok = resp.usage?.prompt_tokens ?? 0;
        cTok = resp.usage?.completion_tokens ?? 0;
      } catch (firstErr) {
        const status = (firstErr as { status?: number })?.status;
        if (status !== 400 && status !== 404) throw firstErr;
        const resp = await client.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: prompt },
            {
              role: 'user',
              content: `Файл: ${params.fileName}\n\nТранскрипт:\n${params.transcript.slice(0, 5000)}`,
            },
          ],
        });
        raw = resp.choices[0]?.message?.content || '{}';
        pTok = resp.usage?.prompt_tokens ?? 0;
        cTok = resp.usage?.completion_tokens ?? 0;
      }

      const cleanedJson = raw
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleanedJson) as {
        title?: string;
        summary?: string;
        keyDecisions?: string[];
        suggestedTasks?: typeof extractedTasks;
        proposedDocuments?: typeof proposedDocs;
      };

      if (parsed.title) params.title = parsed.title;
      if (parsed.summary) summary = parsed.summary;
      if (Array.isArray(parsed.keyDecisions)) keyDecisions = parsed.keyDecisions;
      if (Array.isArray(parsed.suggestedTasks)) extractedTasks = parsed.suggestedTasks;
      if (Array.isArray(parsed.proposedDocuments)) proposedDocs = parsed.proposedDocuments;

      const costUsd = calculateCostUsd(model, pTok, cTok);
      store.addLog({
        module: 'meetings',
        actionType: 'AI-разбор совещания и проверка дублей',
        decisionSummary: `Разбор «${params.title}»: предложено задач ${extractedTasks.length}, документов ${proposedDocs.length}`,
        reasoningSummary:
          'Извлечены договоренности, выполнена сверка с текущими задачами Todoist и сформированы предложения документов.',
        toolsCalledRu: ['Анализ совещания', 'Сверка задач с Todoist', 'Генерация предложений документов'],
        status: 'success',
        model,
        promptTokens: pTok,
        completionTokens: cTok,
        totalTokens: pTok + cTok,
        durationSec: roundDurationSec(Date.now() - started),
        costUsd,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      store.addLog({
        module: 'meetings',
        actionType: 'Ошибка AI-разбора совещания',
        decisionSummary: `Не удалось разобрать «${params.title}» через OpenAI`,
        reasoningSummary: errMsg,
        toolsCalledRu: ['Анализ совещания'],
        status: 'error',
        model,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        durationSec: roundDurationSec(Date.now() - started),
        costUsd: 0,
      });
    }
  }

  // Save suggested tasks
  const createdSuggestedIds: string[] = [];
  for (const t of extractedTasks) {
    const due = new Date(Date.now() + (t.dueDaysOffset || 3) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const sug: SuggestedTask = {
      id: `sug-${crypto.randomUUID().slice(0, 8)}`,
      meetingId,
      meetingTitle: params.title,
      title: t.title,
      description: t.description || '',
      suggestedProject: t.suggestedProject || 'Продукт',
      priority: ([1, 2, 3, 4].includes(Number(t.priority)) ? Number(t.priority) : 3) as
        | 1
        | 2
        | 3
        | 4,
      dueDate: due,
      status: 'pending',
      duplicateWarning: t.duplicateWarning || undefined,
    };
    db.suggestedTasks.unshift(sug);
    createdSuggestedIds.push(sug.id);
  }

  const proposedDocSpecs = proposedDocs.map((d) => ({
    id: `pdoc-${crypto.randomUUID().slice(0, 8)}`,
    title: d.title,
    docType: (d.docType === 'rich' ? 'rich' : 'text') as 'text' | 'rich',
    rationale: d.rationale,
    content: d.content,
  }));

  const meeting: MeetingItem = {
    id: meetingId,
    title: params.title,
    startedAt: new Date().toISOString(),
    durationLabel: params.durationLabel,
    mediaType: params.mediaType,
    fileName: params.fileName,
    summary,
    transcript: params.transcript,
    keyDecisions,
    suggestedTaskIds: createdSuggestedIds,
    proposedDocSpecs,
    chunkCount: 0,
    createdAt: new Date().toISOString(),
  };

  // Index meeting into RAG
  const { chunkCount } = await indexContentIntoRag({
    sourceType: 'meeting',
    sourceId: meeting.id,
    sourceTitle: meeting.title,
    text: `${meeting.title}\n${meeting.summary}\n${meeting.transcript}`,
  });
  meeting.chunkCount = chunkCount;
  db.meetings.unshift(meeting);

  // Post proposal message in tool-meetings chat
  const meetingsChatId = 'tool-meetings';
  if (!db.messages[meetingsChatId]) db.messages[meetingsChatId] = [];

  const firstDoc = proposedDocSpecs[0];
  const msgText = [
    `Загружено и проиндексировано совещание «${meeting.title}».`,
    createdSuggestedIds.length > 0
      ? `Во вкладку «Задачи -> Предложенные со встреч» добавлено задач: ${createdSuggestedIds.length} (с проверкой на дубли).`
      : 'Новых уникальных задач не выявлено.',
    firstDoc
      ? `Предлагаю создать документ «${firstDoc.title}»: ${firstDoc.rationale}`
      : 'При необходимости попросите меня сформировать протокол встречи в Документах.',
  ].join('\n');

  db.messages[meetingsChatId].push({
    id: `msg-${crypto.randomUUID().slice(0, 8)}`,
    chatId: meetingsChatId,
    role: 'assistant',
    content: msgText,
    createdAt: new Date().toISOString(),
    reasoningSteps: [
      {
        id: `rs-${crypto.randomUUID().slice(0, 6)}`,
        stepTitle: 'Обработка нового совещания',
        toolNameRu: 'Анализ совещания',
        thought:
          'Транскрипт разбит на чанки RAG, проверены существующие задачи в Todoist и подготовлены предложения документов.',
        outcome: `Чанков RAG: ${chunkCount}, предложено задач: ${createdSuggestedIds.length}.`,
      },
    ],
    form: firstDoc
      ? {
          formId: `form-${crypto.randomUUID().slice(0, 8)}`,
          title: 'Создать документ по итогам совещания',
          description: firstDoc.rationale,
          actionType: 'create_document_from_meeting',
          submitLabel: 'Создать документ',
          cancelLabel: 'Не создавать',
          fields: [
            {
              name: 'title',
              label: 'Название документа',
              type: 'text',
              required: true,
              defaultValue: firstDoc.title,
            },
            {
              name: 'docType',
              label: 'Формат',
              type: 'select',
              defaultValue: firstDoc.docType,
              options: [
                { value: 'rich', label: 'Rich Text' },
                { value: 'text', label: 'Plain Text' },
              ],
            },
            {
              name: 'content',
              label: 'Содержимое',
              type: 'textarea',
              defaultValue: firstDoc.content,
            },
          ],
        }
      : undefined,
  });

  store.saveDb();
  return meeting;
}

export async function analyzeTelegramGroupForTasks(
  chatId: number,
  options?: { onlyUnanalyzed?: boolean; sendProposalsToTelegram?: boolean },
): Promise<SuggestedTask[]> {
  const db = store.getDb();
  const group = (db.telegramGroups || []).find((g) => g.chatId === chatId);
  const allMessages = (db.telegramMessages || {})[String(chatId)] || [];
  const candidates = (options?.onlyUnanalyzed
    ? allMessages.filter((m) => !m.fromBot && !m.analyzedForTasks)
    : allMessages.filter((m) => !m.fromBot)
  ).slice(-30);

  if (candidates.length === 0) {
    return [];
  }

  const apiKey = store.getOpenAiKey();
  if (!apiKey) {
    throw new Error('Токен OpenAI не настроен для анализа переписки');
  }

  const client = createOpenAiClient(apiKey);
  const model = resolveGatewayModelId(
    db.settings.openaiModel || 'gpt-6-luna',
    db.settings.openaiAvailableModels,
  );
  const started = Date.now();

  let existingTodoistTitles: string[] = [];
  if (store.getTodoistToken()) {
    try {
      const td = await fetchTodoistWorkspaceData();
      existingTodoistTitles = td.tasks.map((t) => t.content);
    } catch {
      existingTodoistTitles = [];
    }
  }
  const existingSuggestedTitles = db.suggestedTasks
    .filter((s) => s.status !== 'dismissed')
    .map((s) => s.title);

  const formattedChat = candidates
    .map(
      (m) =>
        `[msgId:${m.messageId} | ${m.createdAt.slice(0, 16)}] ${m.senderName}: ${m.text}`,
    )
    .join('\n');

  const prompt = [
    'Ты анализируешь переписку рабочей Telegram-группы. Найди конкретные поручения, договорённости и задачи, которые стоит добавить в трекер задач.',
    `Текущая дата и ближайшие дни: ${buildWeekDatesHint()}.`,
    'Верни строго JSON без markdown-обертки вида:',
    '{',
    '  "tasks": [',
    '    {',
    '      "title": "краткое понятное название задачи",',
    '      "description": "подробное описание: кто, что должен сделать и контекст",',
    '      "dueDate": "YYYY-MM-DD",',
    '      "priority": 1..4,',
    '      "suggestedProject": "Продукт|Финансы|Операционка|Пилоты B2B",',
    '      "sourceMessageId": число_msgId_или_0,',
    '      "duplicateWarning": "строка если похожа на уже существующую задачу, иначе пусто"',
    '    }',
    '  ]',
    '}',
    'Если в сообщениях нет явных поручений или задач (например просто приветствия, флуд, общие вопросы) — верни {"tasks": []}.',
    'Приоритет: 4 — критичный/срочный, 3 — высокий, 2 — средний, 1 — обычный.',
    `Уже существующие задачи в Todoist: ${JSON.stringify(existingTodoistTitles.slice(0, 40))}`,
    `Уже предложенные задачи: ${JSON.stringify(existingSuggestedTitles.slice(0, 30))}`,
    'НЕ предлагай повторно задачи, которые уже есть в списке существующих или предложенных.',
  ].join('\n');

  let raw = '{"tasks":[]}';
  let pTok = 0;
  let cTok = 0;

  try {
    try {
      const resp = await client.chat.completions.create({
        model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: prompt },
          {
            role: 'user',
            content: `Группа: ${group?.title || chatId}\n\nСообщения:\n${formattedChat.slice(0, 7000)}`,
          },
        ],
      });
      raw = resp.choices[0]?.message?.content || '{"tasks":[]}';
      pTok = resp.usage?.prompt_tokens ?? 0;
      cTok = resp.usage?.completion_tokens ?? 0;
    } catch (chatErr) {
      const status = (chatErr as { status?: number })?.status;
      if (status !== 400 && status !== 404) throw chatErr;
      try {
        const resp = await client.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: prompt },
            {
              role: 'user',
              content: `Группа: ${group?.title || chatId}\n\nСообщения:\n${formattedChat.slice(0, 6000)}`,
            },
          ],
        });
        raw = resp.choices[0]?.message?.content || '{"tasks":[]}';
        pTok = resp.usage?.prompt_tokens ?? 0;
        cTok = resp.usage?.completion_tokens ?? 0;
      } catch (plainErr) {
        const pStatus = (plainErr as { status?: number })?.status;
        if (pStatus !== 400 && pStatus !== 404) throw plainErr;
        const rResp = await client.responses.create({
          model,
          instructions: prompt.slice(0, 1800),
          input: `Группа: ${group?.title || chatId}\n\nСообщения:\n${formattedChat.slice(0, 5000)}`,
          max_output_tokens: 900,
        });
        raw = rResp.output_text || '{"tasks":[]}';
        pTok = rResp.usage?.input_tokens ?? 0;
        cTok = rResp.usage?.output_tokens ?? 0;
      }
    }

    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as {
      tasks?: Array<{
        title?: string;
        description?: string;
        dueDate?: string;
        priority?: number;
        suggestedProject?: string;
        sourceMessageId?: number;
        duplicateWarning?: string;
      }>;
    };

    candidates.forEach((m) => {
      m.analyzedForTasks = true;
    });
    store.saveDb();

    const extracted = Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 5) : [];
    const created: SuggestedTask[] = [];

    for (const item of extracted) {
      const title = (item.title || '').trim();
      if (!title) continue;
      if (
        db.suggestedTasks.some(
          (s) =>
            s.status !== 'dismissed' &&
            s.title.toLowerCase() === title.toLowerCase(),
        )
      ) {
        continue;
      }
      const res = await proposeTaskToTelegram({
        chatId,
        title,
        description: (item.description || '').trim(),
        dueDate: (item.dueDate || '').trim(),
        priority: ([1, 2, 3, 4].includes(Number(item.priority))
          ? Number(item.priority)
          : 3) as 1 | 2 | 3 | 4,
        suggestedProject: item.suggestedProject,
        sourceMessageId: item.sourceMessageId || undefined,
        duplicateWarning: item.duplicateWarning || undefined,
        sendToTelegram: options?.sendProposalsToTelegram !== false,
      });
      created.push(res.suggestedTask);
    }

    const costUsd = calculateCostUsd(model, pTok, cTok);
    store.addLog({
      module: 'telegram',
      actionType: 'AI-анализ переписки Telegram',
      decisionSummary: `Группа «${group?.title || chatId}»: найдено и предложено задач — ${created.length}`,
      reasoningSummary: `Проанализировано сообщений: ${candidates.length}, добавлено предложений: ${created.length}.`,
      toolsCalledRu: ['Чтение переписки Telegram', 'Анализ поручений', 'Предложение задач'],
      status: 'success',
      model,
      promptTokens: pTok,
      completionTokens: cTok,
      totalTokens: pTok + cTok,
      durationSec: roundDurationSec(Date.now() - started),
      costUsd,
    });

    return created;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    store.addLog({
      module: 'telegram',
      actionType: 'Ошибка AI-анализа Telegram',
      decisionSummary: `Не удалось разобрать переписку «${group?.title || chatId}»`,
      reasoningSummary: errMsg,
      toolsCalledRu: ['AI-анализ Telegram'],
      status: 'error',
      model,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      durationSec: roundDurationSec(Date.now() - started),
      costUsd: 0,
    });
    throw err;
  }
}

export async function handleTelegramDirectBotMessage(
  chatId: number,
  incomingMsg: TelegramMessageItem,
): Promise<void> {
  const apiKey = store.getOpenAiKey();
  if (!apiKey) {
    await sendTelegramTextMessage({
      chatId,
      text: 'Токен OpenAI ещё не настроен в FocusDesk. Добавьте его в Настройках, чтобы бот мог выполнять команды.',
      replyToMessageId: incomingMsg.messageId,
    });
    return;
  }

  const db = store.getDb();
  const group = (db.telegramGroups || []).find((g) => g.chatId === chatId);
  const model = resolveGatewayModelId(
    db.settings.openaiModel || 'gpt-6-luna',
    db.settings.openaiAvailableModels,
  );
  const client = createOpenAiClient(apiKey);
  const started = Date.now();
  const toolsCalledRu: string[] = [];
  let pTok = 0;
  let cTok = 0;

  const recentHistoryRaw = getTelegramGroupMessages(chatId)
    .slice(-10)
    .filter((m) => m.id !== incomingMsg.id);
  const recentHistory = sanitizeTurnHistory(
    [
      ...recentHistoryRaw.map((m) => ({
        role: (m.fromBot ? 'assistant' : 'user') as 'user' | 'assistant',
        content: m.fromBot ? m.text : `${m.senderName}: ${m.text}`,
      })),
      { role: 'user' as const, content: `${incomingMsg.senderName}: ${incomingMsg.text}` },
    ],
    8,
  );

  const botTools = AGENT_TOOLS.filter((t) =>
    [
      'search_knowledge_base',
      'list_todoist_tasks',
      'create_todoist_task',
      'complete_todoist_task',
      'list_suggested_tasks',
      'manage_suggested_tasks',
      'list_calendar_events',
      'create_calendar_event',
      'list_documents',
      'list_meetings',
      'list_telegram_groups',
      'read_telegram_messages',
      'propose_telegram_task',
      'analyze_telegram_group',
    ].includes(t.type === 'function' ? t.function.name : ''),
  );

  const systemPrompt = [
    'Ты — AI-ассистент FocusDesk в Telegram.',
    `Дата (ISO): ${new Date().toISOString()}. Дни: ${buildWeekDatesHint()}.`,
    `Чат Telegram: «${group?.title || chatId}» (chatId=${chatId}).`,
    'Если просят создать задачу (например «Создай задачу ... к пятнице») — вызови create_todoist_task с названием и датой YYYY-MM-DD. Если просят предложить задачу на согласование — вызови propose_telegram_task. Отвечай кратко на русском.',
  ].join('\n');

  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    ...recentHistory.map(
      (m): ChatCompletionMessageParam => ({
        role: m.role,
        content: m.content,
      }),
    ),
    { role: 'user', content: `${incomingMsg.senderName}: ${incomingMsg.text}` },
  ];

  const runBotTool = async (fnName: string, args: Record<string, unknown>): Promise<unknown> => {
    const labelRu = TOOL_LABELS_RU[fnName] || fnName;
    if (!toolsCalledRu.includes(labelRu)) toolsCalledRu.push(labelRu);

    try {
      switch (fnName) {
        case 'search_knowledge_base':
          return await searchRagChunks(
            String(args.query || ''),
            Number(args.top_k || 6),
            args.source_filter as 'document' | 'meeting' | 'calendar' | 'telegram' | undefined,
          );
        case 'list_todoist_tasks':
          return await fetchTodoistWorkspaceData();
        case 'create_todoist_task':
          return {
            task: await createTodoistTaskApi({
              content: String(args.content),
              description: args.description ? String(args.description) : undefined,
              project_id: args.project_id ? String(args.project_id) : undefined,
              priority: args.priority ? (Number(args.priority) as 1 | 2 | 3 | 4) : undefined,
              due_date: args.due_date ? String(args.due_date) : undefined,
            }),
          };
        case 'complete_todoist_task':
          await toggleTodoistTaskApi(String(args.task_id), true);
          return { ok: true };
        case 'list_suggested_tasks':
          return { tasks: db.suggestedTasks };
        case 'manage_suggested_tasks': {
          const targetKey = String(args.suggested_task_id || '').toLowerCase();
          const match =
            db.suggestedTasks.find((s) => s.id.toLowerCase() === targetKey) ||
            db.suggestedTasks.find((s) => s.title.toLowerCase().includes(targetKey));
          if (!match) return { error: 'Предложенная задача не найдена' };
          if (args.action === 'dismiss') {
            match.status = 'dismissed';
            store.saveDb();
            return { message: `Предложение «${match.title}» отклонено` };
          }
          const created = await createTodoistTaskApi({
            content: match.title,
            description: match.description,
            priority: match.priority,
            due_date: match.dueDate,
          });
          match.status = 'created';
          match.createdTaskId = created.id;
          store.saveDb();
          return { message: `Задача «${match.title}» создана в Todoist`, created };
        }
        case 'list_calendar_events':
          return {
            events: await fetchGoogleCalendarEvents(
              String(args.time_min),
              String(args.time_max),
            ),
          };
        case 'create_calendar_event':
          return {
            event: await createGoogleCalendarEventApi({
              summary: String(args.summary),
              description: args.description ? String(args.description) : undefined,
              location: args.location ? String(args.location) : undefined,
              start: String(args.start),
              end: String(args.end),
            }),
          };
        case 'list_documents':
          return {
            documents: db.documents.map((d) => ({
              id: d.id,
              title: d.title,
              updatedAt: d.updatedAt,
            })),
          };
        case 'list_meetings':
          return {
            meetings: db.meetings.map((m) => ({
              id: m.id,
              title: m.title,
              summary: m.summary,
            })),
          };
        case 'list_telegram_groups':
          return { groups: listTelegramGroups() };
        case 'read_telegram_messages':
          return {
            chatId: Number(args.chat_id) || chatId,
            messages: getTelegramGroupMessages(Number(args.chat_id) || chatId).slice(
              -(Number(args.limit) || 25),
            ),
          };
        case 'propose_telegram_task':
          return await proposeTaskToTelegram({
            chatId: Number(args.chat_id) || chatId,
            title: String(args.title || 'Задача'),
            description: String(args.description || ''),
            dueDate: String(args.due_date || ''),
            priority: (Number(args.priority) || 3) as 1 | 2 | 3 | 4,
            suggestedProject: args.suggested_project
              ? String(args.suggested_project)
              : undefined,
            sendToTelegram: true,
          });
        case 'analyze_telegram_group':
          return {
            proposedTasks: await analyzeTelegramGroupForTasks(
              Number(args.chat_id) || chatId,
              { onlyUnanalyzed: false, sendProposalsToTelegram: true },
            ),
          };
        default:
          return { error: `Неизвестный инструмент: ${fnName}` };
      }
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  };

  let replyText = '';
  let useResponses = false;

  for (let iter = 0; iter < 5; iter++) {
    let resp: ChatCompletion;
    try {
      resp = await client.chat.completions.create({
        model,
        messages,
        tools: botTools,
        tool_choice: 'auto',
      });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (iter === 0 && (status === 400 || status === 404)) {
        useResponses = true;
        break;
      }
      throw err;
    }

    pTok += resp.usage?.prompt_tokens ?? 0;
    cTok += resp.usage?.completion_tokens ?? 0;
    const msg = resp.choices[0]?.message;
    if (!msg) break;

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      messages.push({
        role: 'assistant',
        content: msg.content || '',
        tool_calls: msg.tool_calls,
      });
      for (const tc of msg.tool_calls) {
        if (tc.type !== 'function') continue;
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          parsedArgs = {};
        }
        const toolOut = await runBotTool(tc.function.name, parsedArgs);
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolOut),
        });
      }
      continue;
    }

    replyText = (msg.content || '').trim();
    break;
  }

  if (useResponses) {
    const compactBotTools = [
      {
        type: 'function' as const,
        name: 'productivity_actions',
        description:
          'Задачи Todoist (list_tasks, create_task, complete_task) и база знаний (search_rag).',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['list_tasks', 'create_task', 'complete_task', 'search_rag'],
            },
            title: { type: 'string' },
            description: { type: 'string' },
            due_date: { type: 'string' },
            priority: { type: 'number' },
            id: { type: 'string' },
            query: { type: 'string' },
          },
          required: ['action'],
          additionalProperties: false,
        },
        strict: false,
      },
      {
        type: 'function' as const,
        name: 'telegram_actions',
        description: 'propose_task, analyze_group, read_messages',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['propose_task', 'analyze_group', 'read_messages'],
            },
            chat_id: { type: 'number' },
            title: { type: 'string' },
            description: { type: 'string' },
            due_date: { type: 'string' },
            priority: { type: 'number' },
          },
          required: ['action'],
          additionalProperties: false,
        },
        strict: false,
      },
    ];

    const inputItems: Array<Record<string, unknown>> = [
      ...recentHistory.slice(-6).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1000),
      })),
      { role: 'user', content: `${incomingMsg.senderName}: ${incomingMsg.text}` },
    ];

    let relaxBotTools = false;
    for (let iter = 0; iter < 4; iter++) {
      const relaxedCompactBotTools = compactBotTools.map((t) => {
        const p = { ...(t.parameters as Record<string, unknown>) };
        delete p.additionalProperties;
        return { type: t.type, name: t.name, description: t.description, parameters: p };
      });
      let rResp;
      try {
        rResp = await client.responses.create({
          model,
          instructions: systemPrompt.slice(0, 1000),
          input: inputItems as unknown as Parameters<typeof client.responses.create>[0]['input'],
          tools: (relaxBotTools
            ? relaxedCompactBotTools
            : compactBotTools) as unknown as Parameters<typeof client.responses.create>[0]['tools'],
          ...(relaxBotTools ? {} : { tool_choice: 'auto' as const, max_output_tokens: 700 }),
        });
      } catch (botRErr) {
        const bStatus = (botRErr as { status?: number })?.status;
        if (bStatus !== 400 && bStatus !== 404) throw botRErr;
        relaxBotTools = true;
        rResp = await client.responses.create({
          model,
          instructions: systemPrompt.slice(0, 900),
          input: inputItems as unknown as Parameters<typeof client.responses.create>[0]['input'],
          tools: relaxedCompactBotTools as unknown as Parameters<typeof client.responses.create>[0]['tools'],
        });
      }
      pTok += rResp.usage?.input_tokens ?? 0;
      cTok += rResp.usage?.output_tokens ?? 0;
      const outputs = (rResp.output || []) as Array<{
        type: string;
        call_id?: string;
        name?: string;
        arguments?: string;
      }>;
      const fnCalls = outputs.filter((o) => o.type === 'function_call');
      if (fnCalls.length === 0) {
        replyText = (rResp.output_text || '').trim();
        break;
      }
      for (const fc of fnCalls) {
        const callId = fc.call_id || `call_${crypto.randomUUID().slice(0, 6)}`;
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = fc.arguments ? JSON.parse(fc.arguments) : {};
        } catch {
          parsedArgs = {};
        }
        inputItems.push({
          type: 'function_call',
          call_id: callId,
          name: fc.name,
          arguments: fc.arguments || '{}',
        });
        const act = String(parsedArgs.action || '');
        const fnMap: Record<string, string> = {
          list_tasks: 'list_todoist_tasks',
          create_task: 'create_todoist_task',
          complete_task: 'complete_todoist_task',
          search_rag: 'search_knowledge_base',
          propose_task: 'propose_telegram_task',
          analyze_group: 'analyze_telegram_group',
          read_messages: 'read_telegram_messages',
        };
        const toolOut = await runBotTool(fnMap[act] || 'list_todoist_tasks', {
          ...parsedArgs,
          content: parsedArgs.title,
          task_id: parsedArgs.id,
        });
        inputItems.push({
          type: 'function_call_output',
          call_id: callId,
          output: JSON.stringify(toolOut).slice(0, 3000),
        });
      }
    }
  }

  if (!replyText) {
    replyText = 'Готово.';
  }

  await sendTelegramTextMessage({
    chatId,
    text: replyText,
    replyToMessageId: incomingMsg.messageId,
  });

  store.addLog({
    module: 'telegram',
    actionType: 'Команда Telegram-боту',
    decisionSummary: `${incomingMsg.senderName}: «${incomingMsg.text.slice(0, 80)}» → ${replyText.slice(0, 80)}`,
    reasoningSummary: `Бот обработал обращение в Telegram (${group?.title || chatId}).`,
    toolsCalledRu: toolsCalledRu.length > 0 ? toolsCalledRu : ['Ответ бота Telegram'],
    status: 'success',
    model,
    promptTokens: pTok,
    completionTokens: cTok,
    totalTokens: pTok + cTok,
    durationSec: roundDurationSec(Date.now() - started),
    costUsd: calculateCostUsd(model, pTok, cTok),
  });
}

