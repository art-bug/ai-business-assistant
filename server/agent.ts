import crypto from 'node:crypto';
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
import type {
  ChatMessage,
  ChatSession,
  DocumentItem,
  InteractiveFormSpec,
  MeetingItem,
  ReasoningEffort,
  ReasoningStep,
  SuggestedTask,
  WorkspaceArtifact,
} from '../src/types.ts';
import { getReasoningLabel, isReasoningEffort } from '../src/models.ts';
import {
  createGoogleCalendarEventApi,
  createOpenAiClient,
  createTodoistTaskApi,
  discoverMcpTools,
  fetchGoogleCalendarEvents,
  fetchPublicGoogleDocument,
  fetchTodoistWorkspaceData,
  invokeMcpTool,
  toggleTodoistTaskApi,
} from './integrations.ts';
import { calculateCostUsd, convertUsdToRub, roundDurationSec } from './pricing.ts';
import { indexContentIntoRag, searchRagChunks } from './rag.ts';
import { store } from './storage.ts';

export const TOOL_LABELS_RU: Record<string, string> = {
  search_knowledge_base: 'Поиск по базе знаний (RAG)',
  list_todoist_tasks: 'Просмотр задач в Todoist',
  create_todoist_task: 'Создание задачи в Todoist',
  complete_todoist_task: 'Завершение задачи в Todoist',
  list_suggested_tasks: 'Просмотр предложенных задач со встреч',
  manage_suggested_tasks: 'Обработка предложенных задач',
  list_calendar_events: 'Просмотр расписания Google Календаря',
  create_calendar_event: 'Создание встречи в Google Календаре',
  list_documents: 'Просмотр списка документов',
  create_document: 'Создание нового документа',
  fetch_google_link_realtime: 'Чтение Google-документа в реальном времени',
  list_meetings: 'Просмотр списка совещаний',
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
            enum: ['document', 'meeting', 'calendar'],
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
                defaultValue: { type: ['string', 'number', 'boolean'] },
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
    case 'propose_interactive_form':
      return 'Подготовлена интерактивная форма для пользователя';
    case 'publish_workspace_artifact':
      return 'Материалы опубликованы в правой рабочей области';
    default:
      return 'Шаг выполнен';
  }
}

function resolveGatewayModelId(requested: string, availableModels?: string[]): string {
  const clean = requested.trim();
  if (!availableModels || availableModels.length === 0) return clean;
  if (availableModels.includes(clean)) return clean;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const target = norm(clean);
  const found = availableModels.find((m) => norm(m) === target);
  return found || clean;
}

export async function runAgentTurn(params: {
  chat: ChatSession;
  userText: string;
  language: 'ru' | 'en';
  model?: string;
  reasoningEffort?: ReasoningEffort;
}): Promise<{
  assistantMessage: ChatMessage;
  updatedTitle?: string;
  mutatedState: boolean;
}> {
  const apiKey = store.getOpenAiKey();
  const db = store.getDb();
  const requestedModel = (params.model || db.settings.openaiModel || 'gpt-6-luna').trim();
  const model = resolveGatewayModelId(requestedModel, db.settings.openaiAvailableModels);
  const reasoningEffort: ReasoningEffort = isReasoningEffort(params.reasoningEffort)
    ? params.reasoningEffort
    : isReasoningEffort(db.settings.reasoningEffort)
      ? db.settings.reasoningEffort
      : 'medium';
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
        reasoningEffort,
      },
    };
    return { assistantMessage: noKeyMsg, mutatedState: false };
  }

  const client = createOpenAiClient(apiKey);
  const history = (db.messages[params.chat.id] || []).slice(-14);

  const contextHintMap: Record<string, string> = {
    tasks:
      'Пользователь находится во вкладке «Задачи». Он может спрашивать про Todoist, просить создать/закрыть задачу или управлять задачами из «Предложенные со встреч» (например, голосом «вот эту создай, а вторую нет»).',
    calendar:
      'Пользователь находится во вкладке «Календарь». Помогай просматривать и планировать встречи в Google Календаре. При создании встречи уточняй или предлагай форму через propose_interactive_form, если не хватает времени/названия.',
    documents:
      'Пользователь находится во вкладке «Документы». Помогай искать по RAG-базе, создавать новые plain/rich документы и перечитывать публичные Google-ссылки в реальном времени.',
    meetings:
      'Пользователь находится во вкладке «Совещания». Помогай разбирать транскрипты, искать детали прошлых встреч, предлагать создание итоговых документов через propose_interactive_form и связывать решения с задачами.',
    general:
      'Пользователь находится в обычном чате. Если в ответе есть таблицы, сравнения, планы, списки или ссылки — обязательно вызывай publish_workspace_artifact, чтобы они красиво отобразились в правой рабочей области.',
  };

  const scopeHint =
    params.chat.kind === 'tool' && params.chat.toolId
      ? contextHintMap[params.chat.toolId]
      : contextHintMap.general;

  const nowIso = new Date().toISOString();
  const systemPrompt = [
    'Ты — персональный AI бизнес-ассистент FocusDesk.',
    `Текущая дата и время (ISO): ${nowIso}.`,
    scopeHint,
    'Правила работы:',
    '1. Отвечай четко, по делу, без канцелярщины и без рекламных фраз. Язык общения пользователя: ' +
      (params.language === 'en' ? 'английский (но рассуждения в JSON всегда на русском).' : 'русский.'),
    '2. У тебя есть полный доступ ко всем инструментам (RAG-база, Todoist, Google Календарь, Документы, Google-ссылки в реальном времени, Совещания, Формы, Артефакты).',
    '3. Если нужно подтверждение пользователя, выбор проекта, уточнение параметров встречи/документа или ввод текста — вызывай инструмент propose_interactive_form.',
    '4. В итоговом сообщении рассуждения и краткое резюме для журнала ВСЕГДА формируй на русском языке человеческими терминами.',
    '5. Никогда не придумывай несуществующие задачи Todoist или события календаря: если интеграция не подключена, честно сообщи об этом и предложи подключить ее в Настройках.',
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
            parameters: mt.inputSchema || { type: 'object', properties: {} },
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
  ): Promise<{ toolResult: unknown; labelRu: string }> => {
    const mcpEntry = mcpToolMap.get(fnName);
    const labelRu = mcpEntry
      ? `Внешний MCP-инструмент (${mcpEntry.rawName})`
      : TOOL_LABELS_RU[fnName] || fnName;
    if (!toolsCalledRu.includes(labelRu)) toolsCalledRu.push(labelRu);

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

    const tDur = Date.now() - tStart;
    reasoningSteps.push({
      id: `rs-${crypto.randomUUID().slice(0, 6)}`,
      stepTitle: labelRu,
      toolNameRu: labelRu,
      thought: `Выполняю «${labelRu}» для обработки запроса пользователя.`,
      outcome: summarizeToolOutcomeRu(fnName, toolResult),
      durationMs: tDur,
    });

    return { toolResult, labelRu };
  };

  const runViaResponsesApi = async () => {
    const mcpNames = Array.from(mcpToolMap.values()).map((m) => m.rawName);
    const compactTools: Array<{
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
          'Поиск по RAG (search_rag), список/создание документов (list_documents, create_document), чтение Google-ссылки (fetch_google_link), совещания (list_meetings).',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['search_rag', 'list_documents', 'create_document', 'fetch_google_link', 'list_meetings'],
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
          'Задачи Todoist (list_tasks, create_task, complete_task), предложенные со встреч (list_suggested, manage_suggested) и Google Календарь (list_calendar, create_calendar).',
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
          'Вывести интерактивную форму подтверждения в чат (mode=form) или таблицу/список/сводку в рабочую область справа (mode=artifact). Передай параметры JSON-строкой в payload_json.',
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
    ];

    if (mcpNames.length > 0) {
      compactTools.push({
        type: 'function',
        name: 'external_mcp',
        description: `Вызов внешнего MCP-инструмента. Доступны: ${mcpNames.join(', ')}.`,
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

    const inputItems: Array<Record<string, unknown>> = [
      ...history.slice(-6).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 1200),
      })),
      { role: 'user', content: params.userText.slice(0, 3000) },
    ];

    for (let iter = 0; iter < 5; iter++) {
      let resp;
      try {
        resp = await client.responses.create({
          model,
          instructions: systemPrompt.slice(0, 1800),
          input: inputItems as unknown as Parameters<typeof client.responses.create>[0]['input'],
          tools: compactTools as unknown as Parameters<typeof client.responses.create>[0]['tools'],
          tool_choice: 'auto',
          reasoning: { effort: reasoningEffort === 'xhigh' ? 'high' : reasoningEffort },
          max_output_tokens: 1024,
        });
      } catch (rErr) {
        const rStatus = (rErr as { status?: number })?.status;
        if (rStatus !== 400 && rStatus !== 404) throw rErr;
        resp = await client.responses.create({
          model,
          instructions: systemPrompt.slice(0, 1800),
          input: inputItems as unknown as Parameters<typeof client.responses.create>[0]['input'],
          tools: compactTools as unknown as Parameters<typeof client.responses.create>[0]['tools'],
          tool_choice: 'auto',
          max_output_tokens: 1024,
        });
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

        const { toolResult } = await executeToolAction(mappedFn, mappedArgs);
        const serialized = JSON.stringify(toolResult).slice(0, 3200);
        inputItems.push({
          type: 'function_call_output',
          call_id: callId,
          output: serialized,
        });
      }
    }
  };

  let usedResponsesFallback = false;
  let allowReasoningParam = true;
  const maxIterations = 6;
  for (let iter = 0; iter < maxIterations; iter++) {
    let resp: ChatCompletion;
    try {
      const chatPayload: ChatCompletionCreateParamsNonStreaming & {
        reasoning_effort?: ReasoningEffort;
      } = {
        model,
        messages: openAiMessages,
        tools: activeTools,
        tool_choice: 'auto',
      };
      if (allowReasoningParam) {
        chatPayload.reasoning_effort = reasoningEffort;
      }
      resp = await client.chat.completions.create(chatPayload);
    } catch (chatErr) {
      const status = (chatErr as { status?: number })?.status;
      if (allowReasoningParam && status === 400) {
        allowReasoningParam = false;
        try {
          resp = await client.chat.completions.create({
            model,
            messages: openAiMessages,
            tools: activeTools,
            tool_choice: 'auto',
          });
        } catch (retryErr) {
          const retryStatus = (retryErr as { status?: number })?.status;
          if (iter === 0 && (retryStatus === 400 || retryStatus === 404)) {
            usedResponsesFallback = true;
            await runViaResponsesApi();
            break;
          }
          throw retryErr;
        }
      } else if (iter === 0 && (status === 400 || status === 404)) {
        usedResponsesFallback = true;
        await runViaResponsesApi();
        break;
      } else {
        throw chatErr;
      }
    }

    totalPromptTokens += resp.usage?.prompt_tokens ?? 0;
    totalCompletionTokens += resp.usage?.completion_tokens ?? 0;

    const choice = resp.choices[0];
    const msg = choice?.message;
    if (!msg) break;

    if (msg.tool_calls && msg.tool_calls.length > 0) {
      openAiMessages.push({
        role: 'assistant',
        content: msg.content || '',
        tool_calls: msg.tool_calls,
      });

      for (const tc of msg.tool_calls) {
        if (tc.type !== 'function') continue;
        let args: Record<string, unknown> = {};
        try {
          args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }
        const { toolResult } = await executeToolAction(tc.function.name, args);
        openAiMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult),
        });
      }
      continue;
    }

    finalReplyText = (msg.content || '').trim();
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
      reasoningEffort,
    },
  };

  const moduleMap: Record<string, 'chat' | 'tasks' | 'calendar' | 'documents' | 'meetings'> = {
    tasks: 'tasks',
    calendar: 'calendar',
    documents: 'documents',
    meetings: 'meetings',
  };
  const logModule =
    params.chat.kind === 'tool' && params.chat.toolId
      ? moduleMap[params.chat.toolId] || 'chat'
      : 'chat';

  store.addLog({
    module: logModule,
    actionType: `Диалог (${params.chat.title})`,
    decisionSummary: finalReplyText.slice(0, 140),
    reasoningSummary: `Ризонинг: ${getReasoningLabel(reasoningEffort, 'ru')}. ${reasoningSteps.map((s) => `${s.stepTitle}: ${s.outcome || s.thought}`).join(' | ')}`,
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
  const model = db.settings.openaiModel || 'gpt-4o';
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
