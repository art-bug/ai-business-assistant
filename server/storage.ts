import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CallModelId,
  ChatMessage,
  ChatSession,
  DecisionCostLogEntry,
  DocumentItem,
  EndpointConnectionMode,
  MeetingItem,
  RagChunk,
  ReasoningEffort,
  SettingsStatus,
  SttProvider,
  SuggestedTask,
  TelegramGroup,
  TelegramMessageItem,
} from '../src/types.ts';
import {
  DEFAULT_CALL_MODEL,
  DEFAULT_GOOGLE_LIVE_BASE_URL,
  DEFAULT_OPENAI_BASE_URL,
  getAvailableDialogModels,
  getCallModelOfficialBaseUrl,
  getDefaultEchoCheckModelId,
  getEchoCheckModels,
  getModelReasoningSpec,
  getSttProviderOfficialBaseUrl,
  isChatCapableModelId,
  isDialogModelId,
  isEchoCheckModelId,
  isEndpointConnectionMode,
  isReasoningEffort,
  matchDefaultModelId,
  normalizeCallModelId,
  resolveGatewayModelId,
} from '../src/models.ts';
import { getNemotronStatus } from './nemotron.ts';
import { convertUsdToRub } from './pricing.ts';

export interface StoredCallModelConfig {
  endpointMode: EndpointConnectionMode;
  baseUrl: string;
  verified: boolean;
  verifyMessage: string;
}

export interface StoredSecrets {
  openaiApiKeyEnc?: string;
  sttOpenaiApiKeyEnc?: string;
  callApiKeyEnc?: string;
  callApiKeysEnc?: Partial<Record<CallModelId, string>>;
  mcpAuthTokenEnc?: string;
  todoistApiTokenEnc?: string;
  telegramBotTokenEnc?: string;
  googleClientSecretEnc?: string;
  googleAccessTokenEnc?: string;
  googleRefreshTokenEnc?: string;
  googleTokenExpiry?: number;
}

export interface StoredSettings {
  modelCatalogVersion?: number;
  openaiBaseUrl?: string;
  openaiModel: string;
  openaiCheckModel: string;
  callModel?: CallModelId;
  callEndpointMode?: EndpointConnectionMode;
  callBaseUrl?: string;
  callVerified?: boolean;
  callVerifyMessage?: string;
  callConfigs?: Partial<Record<CallModelId, StoredCallModelConfig>>;
  reasoningEffort?: ReasoningEffort;
  reasoningByModel?: Record<string, ReasoningEffort>;
  sttProvider?: SttProvider;
  sttEndpointMode?: EndpointConnectionMode;
  sttBaseUrl?: string;
  sttOpenaiVerified?: boolean;
  sttOpenaiVerifyMessage?: string;
  openaiAvailableModels?: string[];
  openaiEmbeddingModels?: string[];
  openaiMcpServerUrl: string;
  openaiVerified: boolean;
  openaiVerifyMessage: string;
  todoistVerified: boolean;
  todoistVerifyMessage: string;
  telegramBotName?: string;
  telegramBotUsername?: string;
  telegramVerified?: boolean;
  telegramVerifyMessage?: string;
  telegramUpdateOffset?: number;
  googleClientId: string;
  googleRedirectUri: string;
  googleVerified: boolean;
  usdToRubRate?: number;
  googleVerifyMessage: string;
  secrets: StoredSecrets;
}

export interface WorkspaceDatabase {
  settings: StoredSettings;
  chats: ChatSession[];
  messages: Record<string, ChatMessage[]>;
  suggestedTasks: SuggestedTask[];
  documents: DocumentItem[];
  meetings: MeetingItem[];
  telegramGroups?: TelegramGroup[];
  telegramMessages?: Record<string, TelegramMessageItem[]>;
  logs: DecisionCostLogEntry[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'workspace-db.json');
const VECTORS_PATH = path.join(DATA_DIR, 'rag-vectors.json');
const KEY_PATH = path.join(DATA_DIR, '.enc.key');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getEncryptionKey(): Buffer {
  ensureDataDir();
  const envKey = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  if (fs.existsSync(KEY_PATH)) {
    const raw = fs.readFileSync(KEY_PATH, 'utf8').trim();
    if (raw.length >= 32) {
      return Buffer.from(raw, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(KEY_PATH, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

export function encryptSecret(plain: string): string {
  if (!plain) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload?: string): string {
  if (!payload) return '';
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plain: string): string {
  if (!plain) return '';
  if (plain.length <= 8) return '••••••••';
  return `${plain.slice(0, 4)}••••••••${plain.slice(-4)}`;
}

export function computeLocalHashEmbedding(text: string, dims = 128): number[] {
  const vec = new Array<number>(dims).fill(0);
  const normalized = text
    .toLowerCase()
    .replace(/[^a-zа-яё0-9\s]/gi, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  for (const token of normalized) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash ^= token.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const idx = Math.abs(hash) % dims;
    vec[idx] += 1;
    // character bigram projection for Russian morphology resilience
    for (let i = 0; i < token.length - 1; i++) {
      const bg = token.slice(i, i + 2);
      let bh = 5381;
      for (let j = 0; j < bg.length; j++) {
        bh = ((bh << 5) + bh) ^ bg.charCodeAt(j);
      }
      vec[Math.abs(bh) % dims] += 0.5;
    }
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

export function splitTextIntoChunks(
  text: string,
  chunkSize = 700,
  overlap = 120,
): string[] {
  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];

  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    let end = Math.min(start + chunkSize, cleaned.length);
    if (end < cleaned.length) {
      const lastBreak = Math.max(
        cleaned.lastIndexOf('\n\n', end),
        cleaned.lastIndexOf('. ', end),
        cleaned.lastIndexOf('\n', end),
      );
      if (lastBreak > start + chunkSize * 0.45) {
        end = lastBreak + 1;
      }
    }
    const slice = cleaned.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= cleaned.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

function createSeedDatabase(): { db: WorkspaceDatabase; chunks: RagChunk[] } {
  const now = Date.now();
  const iso = (offsetMinutes: number) =>
    new Date(now - offsetMinutes * 60_000).toISOString();

  const effectiveRedirect = process.env.APP_URL
    ? `${process.env.APP_URL.replace(/\/$/, '')}/auth/google/callback`
    : 'http://localhost:3000/auth/google/callback';

  const envOpenai = process.env.OPENAI_API_KEY?.trim() || '';
  const envTodoist = process.env.TODOIST_API_TOKEN?.trim() || '';
  const envGoogleId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
  const envGoogleSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';

  const docs: DocumentItem[] = [
    {
      id: 'doc-q4-budget',
      title: 'Бюджет маркетинга и R&D на Q4 2026.txt',
      sourceType: 'file',
      mimeType: 'text/plain',
      content: [
        'Финансовый ориентир на Q4 2026 по направлению AI-платформы и маркетинга:',
        '1. Общий лимит расходов на Q4: 4 800 000 руб. (включая резерв 10% на пилоты с корпоративными клиентами).',
        '2. Распределение по статьям:',
        '- Performance-маркетинг и лидогенерация: 1 650 000 руб.',
        '- Отраслевые конференции и демо-стенды: 750 000 руб.',
        '- Облачная инфраструктура, GPU и токены LLM: 1 100 000 руб.',
        '- Подрядчики по дизайну и аналитике: 820 000 руб.',
        '- Резервный фонд: 480 000 руб.',
        '3. KPI квартала: снижение CAC на 18%, вывод AI-ассистента на 12 активных пилотов до 15 декабря 2026 года.',
        '4. Ответственные: финансовый блок согласовывает заявки свыше 150 000 руб. за 3 рабочих дня до оплаты.',
      ].join('\n'),
      chunkCount: 1,
      createdAt: iso(1440),
      updatedAt: iso(1440),
    },
    {
      id: 'doc-contractors-policy',
      title: 'Регламент работы с подрядчиками 2026',
      sourceType: 'rich',
      mimeType: 'text/html',
      content: [
        'Регламент привлечения внешних подрядчиков и согласования смет:',
        'Все договоры с внешними исполнителями заключаются при наличии утвержденного ТЗ, сроков сдачи этапов и NDA.',
        'Авансовый платеж не превышает 30% от стоимости этапа, закрытие работ оформляется актом приемки в течение 5 рабочих дней.',
        'Привлечение подрядчиков на сумму более 200 000 руб. требует предварительного сравнения минимум двух коммерческих предложений.',
        'Запрещена передача персональных данных клиентов и закрытых ключей API внешним подрядчикам без изолированной тестовой среды.',
      ].join('\n'),
      richHtml:
        '<h2>Регламент привлечения внешних подрядчиков</h2><p>Все договоры с внешними исполнителями заключаются при наличии утвержденного ТЗ, сроков сдачи этапов и NDA.</p><ul><li><strong>Аванс:</strong> не более 30% от стоимости этапа.</li><li><strong>Тендер:</strong> от 200 000 руб. требуется минимум 2 коммерческих предложения.</li><li><strong>Безопасность:</strong> запрещена передача ключей API и ПДн без тестового контура.</li></ul>',
      chunkCount: 1,
      createdAt: iso(2880),
      updatedAt: iso(2100),
    },
    {
      id: 'doc-release-checklist',
      title: 'Чек-лист продуктового релиза v2.4.md',
      sourceType: 'text',
      mimeType: 'text/markdown',
      content: [
        'Обязательные проверки перед выкаткой минорного или мажорного релиза:',
        '1. Прогон интеграционных тестов и проверка обратной совместимости API.',
        '2. Валидация затрат на LLM: средний чек одного диалогового запроса не должен превышать 2,50 руб.',
        '3. Подготовка release notes для команды поддержки за 24 часа до деплоя.',
        '4. Мониторинг ошибок и Decision Log в течение первых 2 часов после релиза.',
      ].join('\n'),
      chunkCount: 1,
      createdAt: iso(4200),
      updatedAt: iso(4200),
    },
  ];

  const meeting1Id = 'mtg-product-sync';
  const meeting2Id = 'mtg-budget-review';

  const suggestedTasks: SuggestedTask[] = [
    {
      id: 'sug-1',
      meetingId: meeting1Id,
      meetingTitle: 'Еженедельный синк по AI-ассистенту и пилотам',
      title: 'Подготовить презентацию архитектуры RAG и безопасности для банка-партнера',
      description:
        'Включить схему хранения ключей на сервере, изоляцию контуров и расчет стоимости одного обращения в рублях.',
      suggestedProject: 'Пилоты B2B',
      priority: 4,
      dueDate: new Date(now + 2 * 86_400_000).toISOString().slice(0, 10),
      status: 'pending',
    },
    {
      id: 'sug-2',
      meetingId: meeting1Id,
      meetingTitle: 'Еженедельный синк по AI-ассистенту и пилотам',
      title: 'Настроить автоматическую выгрузку отчетов из Google Таблиц по лидам',
      description:
        'Добавить публичную ссылку на таблицу воронки в раздел Документы и проверять обновления перед утренним синком.',
      suggestedProject: 'Продукт',
      priority: 3,
      dueDate: new Date(now + 3 * 86_400_000).toISOString().slice(0, 10),
      status: 'pending',
    },
    {
      id: 'sug-3',
      meetingId: meeting2Id,
      meetingTitle: 'Разбор бюджета Q4 и согласование подрядчиков',
      title: 'Собрать два коммерческих предложения от дизайн-студий до среды',
      description:
        'По регламенту при бюджете свыше 200 000 руб. нужно сравнить минимум двух подрядчиков и приложить смету.',
      suggestedProject: 'Операционка',
      priority: 3,
      dueDate: new Date(now + 4 * 86_400_000).toISOString().slice(0, 10),
      status: 'pending',
    },
    {
      id: 'sug-4',
      meetingId: meeting2Id,
      meetingTitle: 'Разбор бюджета Q4 и согласование подрядчиков',
      title: 'Согласовать резерв 150 000 руб. на дополнительную квоту OpenAI для пилотов',
      description:
        'Передать финансовому контролеру обоснование расхода токенов из Decision Log за прошлый месяц.',
      suggestedProject: 'Финансы',
      priority: 2,
      dueDate: new Date(now + 5 * 86_400_000).toISOString().slice(0, 10),
      status: 'pending',
    },
  ];

  const meetings: MeetingItem[] = [
    {
      id: meeting1Id,
      title: 'Еженедельный синк по AI-ассистенту и пилотам',
      startedAt: iso(360),
      durationLabel: '34 мин',
      mediaType: 'audio',
      fileName: 'weekly_product_sync_q4.mp3',
      summary:
        'Обсудили готовность корпоративного пилота, требования службы безопасности по серверному хранению ключей и подключение живой аналитики из Google Таблиц. Договорились подготовить архитектуру RAG к четвергу.',
      transcript: [
        '[00:00] Артем: Коллеги, доброе утро. Начнем с пилота для финансового департамента. Им важно видеть, где лежат токены и как считается стоимость каждого запроса.',
        '[04:15] Марина: Мы уже вынесли все ключи на сервер, в браузере ничего не хранится. Плюс Decision Log сразу показывает время ответа и сумму в рублях по курсу 80.',
        '[11:40] Артем: Отлично. Тогда к четвергу нужна компактная презентация архитектуры RAG и безопасности для банка-партнера.',
        '[18:20] Дмитрий: По маркетинговой воронке — таблицу лидов ведем в Google Таблицах. Было бы удобно подгрузить ее как документ и при необходимости перечитывать в реальном времени.',
        '[26:05] Артем: Договорились, добавим ссылку в Документы и настроим проверку перед утренним синком. На этом фиксируем договоренности.',
      ].join('\n'),
      keyDecisions: [
        'Показать заказчику единый Decision + Cost Log с прозрачным расчетом в рублях.',
        'Подключить публичную Google Таблицу с воронкой лидов в базу документов.',
        'Подготовить материалы по архитектуре RAG до четверга.',
      ],
      suggestedTaskIds: ['sug-1', 'sug-2'],
      proposedDocSpecs: [
        {
          id: 'pdoc-1',
          title: 'Архитектурная записка RAG для пилота.md',
          docType: 'rich',
          rationale:
            'На совещании договорились подготовить описание архитектуры RAG и безопасности для партнера.',
          content:
            '<h2>Архитектура RAG и контур безопасности</h2><p>Ключи API хранятся исключительно на сервере в зашифрованном виде. Все документы и транскрипты встреч дробятся на чанки с перекрытием и индексируются в векторном хранилище.</p><ul><li>Прозрачный аудит каждого вызова в Decision Log</li><li>Контроль стоимости запросов в USD и RUB</li></ul>',
        },
      ],
      chunkCount: 1,
      createdAt: iso(360),
    },
    {
      id: meeting2Id,
      title: 'Разбор бюджета Q4 и согласование подрядчиков',
      startedAt: iso(1800),
      durationLabel: '28 мин',
      mediaType: 'transcript',
      fileName: 'q4_budget_contractors_review.txt',
      summary:
        'Проверили лимиты бюджета Q4 (4,8 млн руб.), напомнили о правиле двух коммерческих предложений для смет свыше 200 тыс. руб. и решили выделить резерв 150 тыс. руб. на токены под новые пилоты.',
      transcript: [
        '[00:00] Елена: Давайте сверимся по бюджету Q4. Общий потолок у нас 4 800 000 рублей, из них 820 000 на внешних подрядчиков.',
        '[07:30] Артем: По дизайну интерфейса отчетов есть оценка на 260 000 рублей. Помним про регламент — нужно второе коммерческое предложение до среды.',
        '[15:10] Елена: И по токенам LLM: с учетом загрузки аудио-совещаний и RAG лучше заложить резерв 150 000 рублей в квоту OpenAI.',
        '[22:45] Артем: Согласен. Возьмем выгрузку из логов расходов за последний месяц и передадим финансовому контролеру.',
      ].join('\n'),
      keyDecisions: [
        'Собрать два коммерческих предложения по дизайну в соответствии с регламентом.',
        'Подготовить обоснование резерва 150 000 руб. на квоту OpenAI.',
      ],
      suggestedTaskIds: ['sug-3', 'sug-4'],
      proposedDocSpecs: [
        {
          id: 'pdoc-2',
          title: 'Обоснование квоты LLM на Q4.txt',
          docType: 'text',
          rationale:
            'По итогам разбора бюджета требуется передать финансовому контролеру расчет дополнительного резерва 150 000 руб.',
          content:
            'Обоснование дополнительного резерва 150 000 руб. на API LLM в Q4:\n- Расшифровка аудио/видео совещаний\n- Векторная индексация документов\n- Пилотные диалоги с внешними заказчиками.',
        },
      ],
      chunkCount: 1,
      createdAt: iso(1800),
    },
  ];

  const generalChat1 = 'chat-q4-plan';
  const generalChat2 = 'chat-board-prep';

  const chats: ChatSession[] = [
    {
      id: generalChat1,
      title: 'Бюджет Q4 и статус пилотов',
      kind: 'general',
      autoTitled: true,
      createdAt: iso(180),
      updatedAt: iso(120),
    },
    {
      id: generalChat2,
      title: 'Подготовка материалов к созвону',
      kind: 'general',
      autoTitled: true,
      createdAt: iso(900),
      updatedAt: iso(850),
    },
    {
      id: 'tool-tasks',
      title: 'Задачи',
      kind: 'tool',
      toolId: 'tasks',
      autoTitled: true,
      createdAt: iso(3000),
      updatedAt: iso(300),
    },
    {
      id: 'tool-calendar',
      title: 'Календарь',
      kind: 'tool',
      toolId: 'calendar',
      autoTitled: true,
      createdAt: iso(3000),
      updatedAt: iso(300),
    },
    {
      id: 'tool-documents',
      title: 'Документы',
      kind: 'tool',
      toolId: 'documents',
      autoTitled: true,
      createdAt: iso(3000),
      updatedAt: iso(300),
    },
    {
      id: 'tool-meetings',
      title: 'Совещания',
      kind: 'tool',
      toolId: 'meetings',
      autoTitled: true,
      createdAt: iso(3000),
      updatedAt: iso(300),
    },
    {
      id: 'tool-telegram',
      title: 'Telegram',
      kind: 'tool',
      toolId: 'telegram',
      autoTitled: true,
      createdAt: iso(3000),
      updatedAt: iso(300),
    },
  ];

  const messages: Record<string, ChatMessage[]> = {
    [generalChat1]: [
      {
        id: 'msg-seed-1',
        chatId: generalChat1,
        role: 'user',
        content: 'Собери сводку по нашему бюджету Q4 из документов и покажи ключевые лимиты в таблице.',
        createdAt: iso(125),
      },
      {
        id: 'msg-seed-2',
        chatId: generalChat1,
        role: 'assistant',
        content:
          'Нашел актуальный бюджет Q4 2026 в базе знаний и свел статьи расходов. Общий лимит составляет 4 800 000 ₽, включая резервный фонд 10%. Подробная таблица выведена в рабочей области справа.',
        createdAt: iso(124),
        reasoningSteps: [
          {
            id: 'rs-1',
            stepTitle: 'Поиск релевантных фрагментов в документах',
            toolNameRu: 'Поиск по базе знаний (RAG)',
            thought:
              'Пользователь запрашивает структуру бюджета Q4. Ищу по векторной базе документы с финансовыми лимитами.',
            outcome: 'Найдены чанки из «Бюджет маркетинга и R&D на Q4 2026.txt».',
            durationMs: 420,
          },
          {
            id: 'rs-2',
            stepTitle: 'Формирование таблицы для рабочей области',
            toolNameRu: 'Публикация материалов в рабочей области',
            thought:
              'Упаковываю статьи расходов, суммы и доли в структурированную таблицу справа для удобного обзора.',
            outcome: 'Таблица из 5 статей опубликована в рабочей области.',
            durationMs: 180,
          },
        ],
        artifacts: [
          {
            id: 'art-q4-table',
            type: 'table',
            title: 'Структура бюджета Q4 2026',
            subtitle: 'Источник: Бюджет маркетинга и R&D на Q4 2026.txt',
            columns: ['Статья расходов', 'Лимит, ₽', 'Доля', 'Примечание'],
            rows: [
              ['Performance-маркетинг и лиды', '1 650 000', '34.4%', 'Цель: снижение CAC на 18%'],
              ['Облако, GPU и токены LLM', '1 100 000', '22.9%', 'Возможен доп. резерв +150 тыс.'],
              ['Подрядчики (дизайн/аналитика)', '820 000', '17.1%', 'Тендер от 200 тыс. ₽'],
              ['Конференции и демо-стенды', '750 000', '15.6%', 'Пилотная программа'],
              ['Резервный фонд', '480 000', '10.0%', 'Согласование за 3 дня'],
            ],
            createdAt: iso(124),
          },
          {
            id: 'art-q4-summary',
            type: 'list',
            title: 'Ключевые контрольные точки',
            items: [
              {
                label: '12 активных корпоративных пилотов',
                detail: 'Целевой срок запуска — до 15 декабря 2026 года',
              },
              {
                label: 'Порог согласования заявок',
                detail: 'Заявки свыше 150 000 ₽ согласуются с финансовым блоком за 3 рабочих дня',
              },
            ],
            createdAt: iso(124),
          },
        ],
        metrics: {
          promptTokens: 1140,
          completionTokens: 320,
          totalTokens: 1460,
          durationSec: 1.9,
          costUsd: 0.00605,
          costRub: convertUsdToRub(0.00605),
          model: 'gpt-6-luna',
        },
      },
    ],
    [generalChat2]: [
      {
        id: 'msg-seed-3',
        chatId: generalChat2,
        role: 'user',
        content: 'Какие основные правила привлечения подрядчиков действуют в 2026 году?',
        createdAt: iso(860),
      },
      {
        id: 'msg-seed-4',
        chatId: generalChat2,
        role: 'assistant',
        content:
          'По регламенту 2026 года максимальный аванс составляет 30%, при сделке свыше 200 000 ₽ требуется минимум два коммерческих предложения, а передача рабочих ключей API и ПДн подрядчикам строго запрещена.',
        createdAt: iso(859),
        reasoningSteps: [
          {
            id: 'rs-3',
            stepTitle: 'Обращение к базе регламентов',
            toolNameRu: 'Поиск по базе знаний (RAG)',
            thought: 'Извлекаю нормы по авансам, тендерам и информационной безопасности подрядчиков.',
            outcome: 'Найден «Регламент работы с подрядчиками 2026».',
            durationMs: 310,
          },
        ],
        artifacts: [
          {
            id: 'art-rules-text',
            type: 'summary',
            title: 'Выжимка из регламента подрядчиков 2026',
            content:
              '1. Обязательные документы: ТЗ, календарный план этапов и NDA.\n2. Финансы: аванс ≤ 30%, акт приемки за 5 рабочих дней.\n3. Порог тендера: от 200 000 ₽ — минимум 2 КП.\n4. Безопасность: работа только в изолированной тестовой среде.',
            createdAt: iso(859),
          },
        ],
        metrics: {
          promptTokens: 890,
          completionTokens: 185,
          totalTokens: 1075,
          durationSec: 1.4,
          costUsd: 0.00408,
          costRub: convertUsdToRub(0.00408),
          model: 'gpt-6-luna',
        },
      },
    ],
    'tool-tasks': [
      {
        id: 'msg-tool-tasks-1',
        chatId: 'tool-tasks',
        role: 'assistant',
        content:
          'Это изолированный чат раздела «Задачи». После подключения токена Todoist в Настройках я смогу синхронизировать проекты, создавать и закрывать задачи. Сейчас во второй вкладке «Предложенные со встреч» уже ждут 4 задачи из загруженных совещаний — можете попросить создать или отклонить любую из них текстом или голосом.',
        createdAt: iso(300),
      },
    ],
    'tool-calendar': [
      {
        id: 'msg-tool-cal-1',
        chatId: 'tool-calendar',
        role: 'assistant',
        content:
          'Это чат раздела «Календарь». Подключите Google Calendar (Client ID, Client Secret и Callback URL из Google Cloud Console) в Настройках, чтобы я видел ваше реальное расписание на неделю и помогал планировать встречи.',
        createdAt: iso(300),
      },
    ],
    'tool-documents': [
      {
        id: 'msg-tool-docs-1',
        chatId: 'tool-documents',
        role: 'assistant',
        content:
          'Это чат раздела «Документы». В базе уже проиндексированы 3 стартовых документа. Вы можете загружать PDF, DOCX, TXT, публичные ссылки на Google Документы/Таблицы/Презентации или попросить меня создать новый документ прямо здесь.',
        createdAt: iso(300),
      },
    ],
    'tool-meetings': [
      {
        id: 'msg-tool-mtg-1',
        chatId: 'tool-meetings',
        role: 'assistant',
        content:
          'По итогам загруженного совещания «Еженедельный синк по AI-ассистенту и пилотам» я сформировал предложения задач в разделе Задачи и подготовил проект документа для партнера. Создать его в базе документов?',
        createdAt: iso(355),
        form: {
          formId: 'form-seed-doc-1',
          title: 'Создать итоговый документ по совещанию',
          description:
            'Документ будет сохранён в разделе «Документы» и автоматически проиндексирован в RAG.',
          actionType: 'create_document_from_meeting',
          submitLabel: 'Создать документ',
          cancelLabel: 'Пропустить',
          fields: [
            {
              name: 'title',
              label: 'Название документа',
              type: 'text',
              required: true,
              defaultValue: 'Архитектурная записка RAG для пилота.md',
            },
            {
              name: 'docType',
              label: 'Формат',
              type: 'select',
              defaultValue: 'rich',
              options: [
                { value: 'rich', label: 'Rich Text (форматированный)' },
                { value: 'text', label: 'Plain Text' },
              ],
            },
            {
              name: 'content',
              label: 'Содержимое',
              type: 'textarea',
              defaultValue:
                'Архитектура RAG и контур безопасности:\n- Серверное шифрованное хранение ключей\n- Чанкинг документов и встреч с перекрытием\n- Прозрачный Decision + Cost Log в рублях.',
            },
          ],
        },
      },
    ],
    'tool-telegram': [
      {
        id: 'msg-tool-telegram-1',
        chatId: 'tool-telegram',
        role: 'assistant',
        content:
          'Это чат раздела «Telegram». Подключите бота в Настройках, выберите группу справа — я смогу читать переписку из базы знаний, отправлять сообщения в выбранную группу, находить поручения и предлагать задачи в Todoist прямо в Telegram с кнопками подтверждения.',
        createdAt: iso(300),
      },
    ],
  };

  const logs: DecisionCostLogEntry[] = [
    {
      id: 'log-seed-1',
      timestamp: iso(360),
      module: 'meetings',
      actionType: 'Анализ и транскрибация совещания',
      decisionSummary:
        'Обработано совещание «Еженедельный синк по AI-ассистенту и пилотам», предложено 2 задачи и 1 документ',
      reasoningSummary:
        'Выделены ключевые договоренности, проверено отсутствие дублей в задачах, сформированы предложения в Задачи и в чат Совещаний.',
      toolsCalledRu: ['Расшифровка аудио', 'Индексация в RAG', 'Генерация предложений задач'],
      status: 'success',
      model: 'gpt-6.1-terra',
      promptTokens: 2450,
      completionTokens: 680,
      totalTokens: 3130,
      durationSec: 3.4,
      costUsd: 0.012925,
      costRub: convertUsdToRub(0.012925),
      details: 'Файл: weekly_product_sync_q4.mp3',
    },
    {
      id: 'log-seed-2',
      timestamp: iso(1800),
      module: 'rag',
      actionType: 'Векторная индексация базы знаний',
      decisionSummary: 'Проиндексировано 3 документа и 2 совещания в векторное хранилище',
      reasoningSummary:
        'Тексты разбиты на смысловые чанки по 700 символов с перекрытием 120 символов и сохранены в индекс.',
      toolsCalledRu: ['Чанкинг и векторизация'],
      status: 'success',
      model: 'text-embedding-3-large',
      promptTokens: 1820,
      completionTokens: 0,
      totalTokens: 1820,
      durationSec: 0.8,
      costUsd: 0.000237,
      costRub: convertUsdToRub(0.000237),
    },
    {
      id: 'log-seed-3',
      timestamp: iso(124),
      module: 'chat',
      actionType: 'Ответ ассистента с таблицей',
      decisionSummary: 'Сформирована сводка бюджета Q4 2026 и опубликована таблица в рабочей области',
      reasoningSummary:
        'Найден документ бюджета через RAG, статьи расходов нормализованы в таблицу с долями и контрольными точками.',
      toolsCalledRu: ['Поиск по базе знаний (RAG)', 'Публикация материалов в рабочей области'],
      status: 'success',
      model: 'gpt-6-luna',
      promptTokens: 1140,
      completionTokens: 320,
      totalTokens: 1460,
      durationSec: 1.9,
      costUsd: 0.00605,
      costRub: convertUsdToRub(0.00605),
    },
    {
      id: 'log-seed-4',
      timestamp: iso(859),
      module: 'chat',
      actionType: 'Ответ ассистента по регламенту',
      decisionSummary: 'Предоставлены условия авансирования и тендера для подрядчиков',
      reasoningSummary:
        'Поиск в векторном индексе по запросу правил 2026 года, извлечены ограничения по сумме 200 тыс. ₽ и NDA.',
      toolsCalledRu: ['Поиск по базе знаний (RAG)'],
      status: 'success',
      model: 'gpt-6-luna',
      promptTokens: 890,
      completionTokens: 185,
      totalTokens: 1075,
      durationSec: 1.4,
      costUsd: 0.00408,
      costRub: convertUsdToRub(0.00408),
    },
  ];

  // Build initial RAG chunks for seeded docs & meetings
  const chunks: RagChunk[] = [];
  for (const doc of docs) {
    const parts = splitTextIntoChunks(doc.content);
    doc.chunkCount = parts.length;
    parts.forEach((part, idx) => {
      chunks.push({
        id: `chunk-${doc.id}-${idx}`,
        sourceType: 'document',
        sourceId: doc.id,
        sourceTitle: doc.title,
        chunkIndex: idx,
        text: part,
        embedding: computeLocalHashEmbedding(part),
        embeddingSource: 'local',
        createdAt: doc.createdAt,
      });
    });
  }
  for (const mtg of meetings) {
    const combined = `${mtg.title}\n${mtg.summary}\n${mtg.transcript}`;
    const parts = splitTextIntoChunks(combined);
    mtg.chunkCount = parts.length;
    parts.forEach((part, idx) => {
      chunks.push({
        id: `chunk-${mtg.id}-${idx}`,
        sourceType: 'meeting',
        sourceId: mtg.id,
        sourceTitle: mtg.title,
        chunkIndex: idx,
        text: part,
        embedding: computeLocalHashEmbedding(part),
        embeddingSource: 'local',
        createdAt: mtg.createdAt,
      });
    });
  }

  const db: WorkspaceDatabase = {
    settings: {
      modelCatalogVersion: 3,
      openaiBaseUrl: process.env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1',
      openaiModel: 'gpt-6-luna',
      openaiCheckModel: 'gpt-6-luna',
      callModel: DEFAULT_CALL_MODEL,
      callEndpointMode: 'default',
      callBaseUrl: '',
      callVerified: false,
      callVerifyMessage: '',
      callConfigs: {
        'gemini-4-live': {
          endpointMode: 'default',
          baseUrl: '',
          verified: false,
          verifyMessage: '',
        },
        'gpt-live-1.1': {
          endpointMode: 'default',
          baseUrl: '',
          verified: false,
          verifyMessage: '',
        },
      },
      reasoningEffort: 'medium',
      sttProvider: 'nemotron',
      sttEndpointMode: 'default',
      sttBaseUrl: '',
      sttOpenaiVerified: false,
      sttOpenaiVerifyMessage: '',
      openaiMcpServerUrl: '',
      openaiVerified: Boolean(envOpenai),
      openaiVerifyMessage: envOpenai ? 'Задан из переменной окружения' : '',
      todoistVerified: false,
      todoistVerifyMessage: '',
      telegramBotName: '',
      telegramBotUsername: '',
      telegramVerified: false,
      telegramVerifyMessage: '',
      telegramUpdateOffset: 0,
      googleClientId: envGoogleId,
      googleRedirectUri: effectiveRedirect,
      usdToRubRate: 80,
      googleVerified: false,
      googleVerifyMessage: '',
      secrets: {
        openaiApiKeyEnc: envOpenai ? encryptSecret(envOpenai) : undefined,
        todoistApiTokenEnc: envTodoist ? encryptSecret(envTodoist) : undefined,
        googleClientSecretEnc: envGoogleSecret ? encryptSecret(envGoogleSecret) : undefined,
      },
    },
    chats,
    messages,
    suggestedTasks,
    documents: docs,
    meetings,
    telegramGroups: [],
    telegramMessages: {},
    logs,
  };

  return { db, chunks };
}

class WorkspaceStore {
  private db: WorkspaceDatabase;
  private chunks: RagChunk[];

  constructor() {
    ensureDataDir();
    if (fs.existsSync(DB_PATH) && fs.existsSync(VECTORS_PATH)) {
      try {
        this.db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as WorkspaceDatabase;
        this.chunks = JSON.parse(fs.readFileSync(VECTORS_PATH, 'utf8')) as RagChunk[];
        this.ensureTelegramDefaults();
        return;
      } catch {
        // fallback to fresh seed if corrupted
      }
    }
    const seed = createSeedDatabase();
    this.db = seed.db;
    this.chunks = seed.chunks;
    this.ensureTelegramDefaults();
    this.saveAll();
  }

  private ensureTelegramDefaults(): void {
    let changed = false;
    const legacyModelRemap: Record<string, string> = {
      'gpt-6.3-luna': 'gpt-6-luna',
      'gpt-6.2-luna': 'gpt-6-luna',
      'gpt-6.3-terra': 'gpt-6.1-terra',
      'gpt-6.2-terra': 'gpt-6.1-terra',
      'gpt-6-terra': 'gpt-6.1-terra',
      'gemini-3.5-flash': 'gemini-4-hydrogen',
      'deepseek-v4.1-flash': 'deepseek-flash',
      'deepseek-reasoner': 'deepseek-flash',
      'grok-4.3': 'grok-4-3',
      'grok-4.7': 'grok-4-7',
      'qwen4-plus': 'qwen4-max',
    };
    if ((this.db.settings.modelCatalogVersion ?? 0) < 3) {
      if (!this.db.settings.openaiModel || legacyModelRemap[this.db.settings.openaiModel]) {
        this.db.settings.openaiModel =
          legacyModelRemap[this.db.settings.openaiModel || ''] || 'gpt-6-luna';
      }
      if (
        !this.db.settings.openaiCheckModel ||
        legacyModelRemap[this.db.settings.openaiCheckModel]
      ) {
        this.db.settings.openaiCheckModel =
          legacyModelRemap[this.db.settings.openaiCheckModel || ''] || 'gpt-6-luna';
      }
      for (const msgList of Object.values(this.db.messages || {})) {
        for (const msg of msgList) {
          if (msg.metrics?.model && legacyModelRemap[msg.metrics.model]) {
            msg.metrics.model = legacyModelRemap[msg.metrics.model];
          }
        }
      }
      for (const log of this.db.logs || []) {
        if (log.id.startsWith('log-seed-')) {
          if (log.model === 'gpt-4o') {
            log.model = log.id === 'log-seed-1' ? 'gpt-6.1-terra' : 'gpt-6-luna';
          } else if (log.model && legacyModelRemap[log.model]) {
            log.model = legacyModelRemap[log.model];
          }
        }
      }
      this.db.settings.modelCatalogVersion = 3;
      changed = true;
    }
    for (const log of this.db.logs || []) {
      if (log.id.startsWith('log-seed-') && log.model === 'gpt-4o') {
        log.model = log.id === 'log-seed-1' ? 'gpt-6.1-terra' : 'gpt-6-luna';
        changed = true;
      }
      if (log.id === 'log-seed-2' && log.model === 'text-embedding-3-small') {
        log.model = 'text-embedding-3-large';
        changed = true;
      }
    }
    const normalizedCallModel = normalizeCallModelId(this.db.settings.callModel);
    if (normalizedCallModel && normalizedCallModel !== this.db.settings.callModel) {
      this.db.settings.callModel = normalizedCallModel;
      changed = true;
    } else if (!normalizedCallModel) {
      this.db.settings.callModel = DEFAULT_CALL_MODEL;
      changed = true;
    }
    const activeCallModel: CallModelId =
      normalizeCallModelId(this.db.settings.callModel) || DEFAULT_CALL_MODEL;
    if (!this.db.settings.secrets.callApiKeysEnc || typeof this.db.settings.secrets.callApiKeysEnc !== 'object') {
      this.db.settings.secrets.callApiKeysEnc = {};
      if (this.db.settings.secrets.callApiKeyEnc) {
        this.db.settings.secrets.callApiKeysEnc[activeCallModel] =
          this.db.settings.secrets.callApiKeyEnc;
      }
      changed = true;
    }
    if (!this.db.settings.callConfigs || typeof this.db.settings.callConfigs !== 'object') {
      const legacyBase = (this.db.settings.callBaseUrl || '').trim();
      const legacyMode: EndpointConnectionMode = isEndpointConnectionMode(
        this.db.settings.callEndpointMode,
      )
        ? this.db.settings.callEndpointMode
        : legacyBase
          ? legacyBase.replace(/\/+$/, '').toLowerCase() === DEFAULT_OPENAI_BASE_URL.toLowerCase() ||
            legacyBase.replace(/\/+$/, '').toLowerCase() === DEFAULT_GOOGLE_LIVE_BASE_URL.toLowerCase()
            ? 'provider'
            : 'custom'
          : this.db.settings.secrets.callApiKeyEnc
            ? 'provider'
            : 'default';
      this.db.settings.callConfigs = {
        'gemini-4-live': {
          endpointMode: activeCallModel === 'gemini-4-live' ? legacyMode : 'default',
          baseUrl: activeCallModel === 'gemini-4-live' ? legacyBase : '',
          verified:
            activeCallModel === 'gemini-4-live' ? Boolean(this.db.settings.callVerified) : false,
          verifyMessage:
            activeCallModel === 'gemini-4-live' ? this.db.settings.callVerifyMessage || '' : '',
        },
        'gpt-live-1.1': {
          endpointMode: activeCallModel === 'gpt-live-1.1' ? legacyMode : 'default',
          baseUrl: activeCallModel === 'gpt-live-1.1' ? legacyBase : '',
          verified:
            activeCallModel === 'gpt-live-1.1' ? Boolean(this.db.settings.callVerified) : false,
          verifyMessage:
            activeCallModel === 'gpt-live-1.1' ? this.db.settings.callVerifyMessage || '' : '',
        },
      };
      changed = true;
    } else {
      const modelIds: CallModelId[] = ['gemini-4-live', 'gpt-live-1.1'];
      for (const mid of modelIds) {
        if (!this.db.settings.callConfigs[mid]) {
          this.db.settings.callConfigs[mid] = {
            endpointMode: 'default',
            baseUrl: '',
            verified: false,
            verifyMessage: '',
          };
          changed = true;
        }
      }
    }
    if (!Array.isArray(this.db.telegramGroups)) {
      this.db.telegramGroups = [];
      changed = true;
    }
    if (!this.db.telegramMessages || typeof this.db.telegramMessages !== 'object') {
      this.db.telegramMessages = {};
      changed = true;
    }
    if (!this.db.chats.some((c) => c.id === 'tool-telegram')) {
      const now = new Date().toISOString();
      this.db.chats.push({
        id: 'tool-telegram',
        title: 'Telegram',
        kind: 'tool',
        toolId: 'telegram',
        autoTitled: true,
        createdAt: now,
        updatedAt: now,
      });
      changed = true;
    }
    if (!this.db.messages['tool-telegram']) {
      this.db.messages['tool-telegram'] = [
        {
          id: 'msg-tool-telegram-1',
          chatId: 'tool-telegram',
          role: 'assistant',
          content:
            'Это чат раздела «Telegram». Подключите бота в Настройках, выберите группу справа — я смогу читать переписку из базы знаний, отправлять сообщения в выбранную группу, находить поручения и предлагать задачи в Todoist прямо в Telegram с кнопками подтверждения.',
          createdAt: new Date().toISOString(),
        },
      ];
      changed = true;
    }
    if (changed) {
      this.saveDb();
    }
  }

  saveDb(): void {
    ensureDataDir();
    const tmp = `${DB_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), 'utf8');
    fs.renameSync(tmp, DB_PATH);
  }

  saveChunks(): void {
    ensureDataDir();
    const tmp = `${VECTORS_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.chunks), 'utf8');
    fs.renameSync(tmp, VECTORS_PATH);
  }

  saveAll(): void {
    this.saveDb();
    this.saveChunks();
  }

  getDb(): WorkspaceDatabase {
    return this.db;
  }

  getChunks(): RagChunk[] {
    return this.chunks;
  }

  setChunksForSource(
    sourceType: 'document' | 'meeting' | 'calendar' | 'telegram',
    sourceId: string,
    newChunks: RagChunk[],
  ): void {
    this.chunks = this.chunks.filter(
      (c) => !(c.sourceType === sourceType && c.sourceId === sourceId),
    );
    this.chunks.push(...newChunks);
    this.saveChunks();
  }

  removeChunksForSource(
    sourceType: 'document' | 'meeting' | 'calendar' | 'telegram',
    sourceId: string,
  ): void {
    this.chunks = this.chunks.filter(
      (c) => !(c.sourceType === sourceType && c.sourceId === sourceId),
    );
    this.saveChunks();
  }

  addLog(entry: Omit<DecisionCostLogEntry, 'id' | 'timestamp' | 'costRub'>): DecisionCostLogEntry {
    const full: DecisionCostLogEntry = {
      ...entry,
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      costRub: convertUsdToRub(entry.costUsd),
    };
    this.db.logs.unshift(full);
    if (this.db.logs.length > 500) {
      this.db.logs = this.db.logs.slice(0, 500);
    }
    this.saveDb();
    return full;
  }

  getOpenAiKey(): string {
    return (
      decryptSecret(this.db.settings.secrets.openaiApiKeyEnc) ||
      process.env.OPENAI_API_KEY?.trim() ||
      ''
    );
  }

  getOpenAiBaseUrl(): string {
    return (
      (this.db.settings.openaiBaseUrl || '').trim() ||
      process.env.OPENAI_BASE_URL?.trim() ||
      'https://api.openai.com/v1'
    );
  }

  getDedicatedSttOpenAiKey(): string {
    return decryptSecret(this.db.settings.secrets.sttOpenaiApiKeyEnc);
  }

  getSttEndpointMode(): EndpointConnectionMode {
    if (isEndpointConnectionMode(this.db.settings.sttEndpointMode)) {
      return this.db.settings.sttEndpointMode;
    }
    const dedicatedBase = this.getDedicatedSttBaseUrl();
    if (dedicatedBase) {
      return dedicatedBase.replace(/\/+$/, '').toLowerCase() ===
        DEFAULT_OPENAI_BASE_URL.toLowerCase()
        ? 'provider'
        : 'custom';
    }
    if (this.getDedicatedSttOpenAiKey()) {
      return 'provider';
    }
    return 'default';
  }

  getSttOpenAiKey(): string {
    if (this.getSttEndpointMode() === 'default') {
      return this.getOpenAiKey();
    }
    return this.getDedicatedSttOpenAiKey();
  }

  getDedicatedSttBaseUrl(): string {
    return (this.db.settings.sttBaseUrl || '').trim();
  }

  getSttBaseUrl(): string {
    const mode = this.getSttEndpointMode();
    if (mode === 'default') {
      return this.getOpenAiBaseUrl();
    }
    if (mode === 'provider') {
      return getSttProviderOfficialBaseUrl('openai_whisper') || DEFAULT_OPENAI_BASE_URL;
    }
    return this.getDedicatedSttBaseUrl();
  }

  getActiveCallModelId(): CallModelId {
    return normalizeCallModelId(this.db.settings.callModel) || DEFAULT_CALL_MODEL;
  }

  getCallConfig(modelId?: CallModelId): StoredCallModelConfig {
    const target = modelId || this.getActiveCallModelId();
    const existing = this.db.settings.callConfigs?.[target];
    if (existing) {
      return {
        endpointMode: isEndpointConnectionMode(existing.endpointMode)
          ? existing.endpointMode
          : 'default',
        baseUrl: (existing.baseUrl || '').trim(),
        verified: Boolean(existing.verified),
        verifyMessage: existing.verifyMessage || '',
      };
    }
    return {
      endpointMode: 'default',
      baseUrl: '',
      verified: false,
      verifyMessage: '',
    };
  }

  updateCallConfig(
    modelId: CallModelId,
    patch: Partial<StoredCallModelConfig>,
  ): StoredCallModelConfig {
    if (!this.db.settings.callConfigs || typeof this.db.settings.callConfigs !== 'object') {
      this.db.settings.callConfigs = {};
    }
    const current = this.getCallConfig(modelId);
    const next: StoredCallModelConfig = {
      endpointMode: isEndpointConnectionMode(patch.endpointMode)
        ? patch.endpointMode
        : current.endpointMode,
      baseUrl: typeof patch.baseUrl === 'string' ? patch.baseUrl.trim() : current.baseUrl,
      verified: typeof patch.verified === 'boolean' ? patch.verified : current.verified,
      verifyMessage:
        typeof patch.verifyMessage === 'string' ? patch.verifyMessage : current.verifyMessage,
    };
    this.db.settings.callConfigs[modelId] = next;
    if (modelId === this.getActiveCallModelId()) {
      this.db.settings.callEndpointMode = next.endpointMode;
      this.db.settings.callBaseUrl = next.baseUrl;
      this.db.settings.callVerified = next.verified;
      this.db.settings.callVerifyMessage = next.verifyMessage;
    }
    return next;
  }

  setCallApiKey(modelId: CallModelId, apiKey?: string | null): void {
    if (
      !this.db.settings.secrets.callApiKeysEnc ||
      typeof this.db.settings.secrets.callApiKeysEnc !== 'object'
    ) {
      this.db.settings.secrets.callApiKeysEnc = {};
    }
    if (apiKey && apiKey.trim()) {
      const enc = encryptSecret(apiKey.trim());
      this.db.settings.secrets.callApiKeysEnc[modelId] = enc;
      if (modelId === this.getActiveCallModelId()) {
        this.db.settings.secrets.callApiKeyEnc = enc;
      }
    } else {
      delete this.db.settings.secrets.callApiKeysEnc[modelId];
      if (modelId === this.getActiveCallModelId()) {
        delete this.db.settings.secrets.callApiKeyEnc;
      }
    }
  }

  syncActiveCallMirror(): void {
    const active = this.getActiveCallModelId();
    const cfg = this.getCallConfig(active);
    this.db.settings.callEndpointMode = cfg.endpointMode;
    this.db.settings.callBaseUrl = cfg.baseUrl;
    this.db.settings.callVerified = cfg.verified;
    this.db.settings.callVerifyMessage = cfg.verifyMessage;
    const enc = this.db.settings.secrets.callApiKeysEnc?.[active];
    if (enc) {
      this.db.settings.secrets.callApiKeyEnc = enc;
    } else {
      delete this.db.settings.secrets.callApiKeyEnc;
    }
  }

  getDedicatedCallApiKey(modelId?: CallModelId): string {
    const target = modelId || this.getActiveCallModelId();
    const map = this.db.settings.secrets.callApiKeysEnc;
    if (map && typeof map === 'object' && target in map) {
      return decryptSecret(map[target]);
    }
    if (!map && target === this.getActiveCallModelId()) {
      return decryptSecret(this.db.settings.secrets.callApiKeyEnc);
    }
    return '';
  }

  getCallEndpointMode(modelId?: CallModelId): EndpointConnectionMode {
    const target = modelId || this.getActiveCallModelId();
    return this.getCallConfig(target).endpointMode;
  }

  getCallApiKey(modelId?: CallModelId): string {
    const target = modelId || this.getActiveCallModelId();
    if (this.getCallEndpointMode(target) === 'default') {
      return this.getOpenAiKey();
    }
    return this.getDedicatedCallApiKey(target);
  }

  getDedicatedCallBaseUrl(modelId?: CallModelId): string {
    const target = modelId || this.getActiveCallModelId();
    return this.getCallConfig(target).baseUrl;
  }

  getCallBaseUrl(modelId?: CallModelId): string {
    const target = modelId || this.getActiveCallModelId();
    const mode = this.getCallEndpointMode(target);
    if (mode === 'default') {
      return this.getOpenAiBaseUrl();
    }
    if (mode === 'provider') {
      return getCallModelOfficialBaseUrl(target);
    }
    return this.getDedicatedCallBaseUrl(target);
  }

  getMcpAuthToken(): string {
    return (
      decryptSecret(this.db.settings.secrets.mcpAuthTokenEnc) ||
      this.getOpenAiKey()
    );
  }

  getDedicatedMcpAuthToken(): string {
    return decryptSecret(this.db.settings.secrets.mcpAuthTokenEnc);
  }

  getTodoistToken(): string {
    return (
      decryptSecret(this.db.settings.secrets.todoistApiTokenEnc) ||
      process.env.TODOIST_API_TOKEN?.trim() ||
      ''
    );
  }

  getTelegramToken(): string {
    return (
      decryptSecret(this.db.settings.secrets.telegramBotTokenEnc) ||
      process.env.TELEGRAM_BOT_TOKEN?.trim() ||
      ''
    );
  }

  getGoogleCredentials(): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    accessToken: string;
    refreshToken: string;
    tokenExpiry: number;
  } {
    const defaultRedirect = process.env.APP_URL
      ? `${process.env.APP_URL.replace(/\/$/, '')}/auth/google/callback`
      : 'http://localhost:3000/auth/google/callback';
    return {
      clientId: this.db.settings.googleClientId || process.env.GOOGLE_CLIENT_ID?.trim() || '',
      clientSecret:
        decryptSecret(this.db.settings.secrets.googleClientSecretEnc) ||
        process.env.GOOGLE_CLIENT_SECRET?.trim() ||
        '',
      redirectUri: this.db.settings.googleRedirectUri || defaultRedirect,
      accessToken: decryptSecret(this.db.settings.secrets.googleAccessTokenEnc),
      refreshToken: decryptSecret(this.db.settings.secrets.googleRefreshTokenEnc),
      tokenExpiry: this.db.settings.secrets.googleTokenExpiry || 0,
    };
  }

  getPublicSettingsStatus(): SettingsStatus {
    const openai = this.getOpenAiKey();
    const dedicatedSttOpenai = this.getDedicatedSttOpenAiKey();
    const dedicatedMcpToken = this.getDedicatedMcpAuthToken();
    const todoist = this.getTodoistToken();
    const google = this.getGoogleCredentials();
    const effectiveCallbackUrl = process.env.APP_URL
      ? `${process.env.APP_URL.replace(/\/$/, '')}/auth/google/callback`
      : google.redirectUri;

    const baseUrl = this.getOpenAiBaseUrl();
    const storedModels = Array.isArray(this.db.settings.openaiAvailableModels)
      ? this.db.settings.openaiAvailableModels
      : [];
    const availableModels = getAvailableDialogModels(baseUrl, storedModels).map(
      (m) => m.id,
    );

    const rawSavedModel =
      isDialogModelId(this.db.settings.openaiModel) &&
      isChatCapableModelId(this.db.settings.openaiModel)
        ? this.db.settings.openaiModel.trim()
        : '';
    const resolvedSavedModel = rawSavedModel
      ? resolveGatewayModelId(rawSavedModel, availableModels)
      : '';
    const dialogModel =
      resolvedSavedModel && availableModels.includes(resolvedSavedModel)
        ? resolvedSavedModel
        : availableModels[0] || rawSavedModel || 'gpt-6-luna';

    const echoModels = getEchoCheckModels(baseUrl, storedModels);
    const echoIds = echoModels.map((m) => m.id);
    const defaultCheckModel = getDefaultEchoCheckModelId(baseUrl, storedModels);
    const rawSavedCheck = isEchoCheckModelId(this.db.settings.openaiCheckModel)
      ? this.db.settings.openaiCheckModel.trim()
      : '';
    const resolvedCheck = rawSavedCheck
      ? resolveGatewayModelId(rawSavedCheck, echoIds)
      : '';
    const checkModel =
      resolvedCheck && echoIds.includes(resolvedCheck)
        ? resolvedCheck
        : defaultCheckModel;

    const reasoningByModel: Record<string, ReasoningEffort> = {};
    if (
      this.db.settings.reasoningByModel &&
      typeof this.db.settings.reasoningByModel === 'object'
    ) {
      for (const [k, v] of Object.entries(this.db.settings.reasoningByModel)) {
        if (isDialogModelId(k) && isReasoningEffort(v)) {
          reasoningByModel[k.trim()] = v;
        }
      }
    }

    let savedForActiveModel: ReasoningEffort | undefined = reasoningByModel[dialogModel];
    if (!savedForActiveModel) {
      const canonical = matchDefaultModelId(dialogModel);
      if (canonical) {
        savedForActiveModel =
          reasoningByModel[canonical] ||
          Object.entries(reasoningByModel).find(([k]) => matchDefaultModelId(k) === canonical)?.[1];
      }
    }
    const reasoningEffort: ReasoningEffort = isReasoningEffort(savedForActiveModel)
      ? savedForActiveModel
      : getModelReasoningSpec(dialogModel, baseUrl).defaultEffort;
    const sttProvider: SttProvider =
      this.db.settings.sttProvider === 'openai_whisper' ? 'openai_whisper' : 'nemotron';
    const sttEndpointMode = this.getSttEndpointMode();

    const callModel: CallModelId = this.getActiveCallModelId();
    const buildPublicCallConfig = (mid: CallModelId) => {
      const cfg = this.getCallConfig(mid);
      return {
        endpointMode: cfg.endpointMode,
        baseUrl: cfg.baseUrl,
        hasApiKey: Boolean(this.getDedicatedCallApiKey(mid)),
        verified: cfg.verified,
        verifyMessage: cfg.verifyMessage,
      };
    };
    const callConfigs = {
      'gemini-4-live': buildPublicCallConfig('gemini-4-live'),
      'gpt-live-1.1': buildPublicCallConfig('gpt-live-1.1'),
    };
    const activeCallCfg = callConfigs[callModel];

    return {
      hasOpenaiKey: Boolean(openai),
      openaiBaseUrl: baseUrl,
      openaiModel: dialogModel,
      openaiCheckModel: checkModel,
      callModel,
      callEndpointMode: activeCallCfg.endpointMode,
      callBaseUrl: activeCallCfg.baseUrl,
      hasCallApiKey: activeCallCfg.hasApiKey,
      callVerified: activeCallCfg.verified,
      callVerifyMessage: activeCallCfg.verifyMessage,
      callConfigs,
      reasoningEffort,
      reasoningByModel,
      sttProvider,
      sttEndpointMode,
      sttBaseUrl: this.getDedicatedSttBaseUrl(),
      hasSttOpenaiKey: Boolean(dedicatedSttOpenai),
      sttOpenaiVerified: Boolean(this.db.settings.sttOpenaiVerified),
      sttOpenaiVerifyMessage: this.db.settings.sttOpenaiVerifyMessage || '',
      nemotronStatus: getNemotronStatus(),
      availableModels,
      openaiMcpServerUrl: this.db.settings.openaiMcpServerUrl || '',
      hasMcpAuthToken: Boolean(dedicatedMcpToken),
      openaiVerified: this.db.settings.openaiVerified,
      openaiVerifyMessage: this.db.settings.openaiVerifyMessage,
      hasTodoistToken: Boolean(todoist),
      todoistVerified: this.db.settings.todoistVerified,
      todoistVerifyMessage: this.db.settings.todoistVerifyMessage,
      telegramBotName: this.db.settings.telegramBotName || '',
      telegramBotUsername: this.db.settings.telegramBotUsername || '',
      hasTelegramToken: Boolean(this.getTelegramToken()),
      telegramVerified: Boolean(this.db.settings.telegramVerified),
      telegramVerifyMessage: this.db.settings.telegramVerifyMessage || '',
      googleClientId: google.clientId,
      hasGoogleClientSecret: Boolean(google.clientSecret),
      googleRedirectUri: google.redirectUri,
      usdToRubRate:
        typeof this.db.settings.usdToRubRate === 'number' &&
        Number.isFinite(this.db.settings.usdToRubRate) &&
        this.db.settings.usdToRubRate > 0
          ? this.db.settings.usdToRubRate
          : 80,
      googleConnected: Boolean(google.accessToken || google.refreshToken) && this.db.settings.googleVerified,
      googleVerifyMessage: this.db.settings.googleVerifyMessage,
      effectiveCallbackUrl,
    };
  }
}

export const store = new WorkspaceStore();
