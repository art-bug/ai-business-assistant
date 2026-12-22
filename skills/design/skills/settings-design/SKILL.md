---
name: settings-design
description: Sub-skill of design for building Settings and Integrations screens — sticky header, 2-column collapsible card grid (all sections collapsed by default), centered 3-card summary bar below, masked secret token inputs with inline Save/Verify/Clear controls, provider & endpointMode selectors, and per-model independent call settings.
---

# Settings Design (Дизайн настроек)

Дочерний скилл общей дизайн-системы [`design`](../../SKILL.md). Определяет структуру, визуальные токены и поведение экранов настроек доступов, API-провайдеров, моделей и интеграций.

---

## 1. Структура экрана

```
div.flex-1.min-w-0.h-full.flex.flex-col.overflow-hidden.bg-slate-50.dark:bg-slate-950
├── 1. Sticky Header (white / slate-900, border-b border-slate-300 dark:border-slate-700)
└── 2. Scrollable Body (flex-1 overflow-y-auto p-6)
    ├── Two-Column Global Cards Grid (max-w-6xl mx-auto grid-cols-1 lg:grid-cols-2 gap-6 items-start)
    │   ├── Left Global Card: «Доступы» (KeyRound, counter X/4)
    │   └── Right Global Card: «Параметры моделей и интеграций» (AudioLines, summary text)
    └── Centered Summary Metrics Bar (max-w-3xl mx-auto mt-6 grid-cols-1 sm:grid-cols-3 gap-3)
        ├── Конвертация цен (1 USD = 80.00 RUB)
        ├── Активная речь (STT)
        └── Модель звонка
```

**Ключевой принцип компоновки:**
- Обе глобальные карточки и **все вложенные подразделы по умолчанию свёрнуты** (`collapsedSections` = `true` для всех ключей). При открытии пользователь видит чистый, компактный обзор без длинной простыни форм.
- `items-start` у сетки гарантирует, что раскрытие одной колонки не растягивает соседнюю.
- Сводная полоса из 3 карточек всегда выровнена **строго по центру** (`max-w-3xl mx-auto`) **под** обоими глобальными блоками.

---

## 2. Шапка настроек

- Классы: `px-6 py-4 border-b border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0`.
- Кнопка `Назад` (outlined `border-slate-200 dark:border-slate-700`), заголовок `Настройки` (`font-display font-semibold text-base`) и короткое пояснение безопасности (`text-xs text-slate-500 dark:text-slate-400`: «Токены и секреты шифруются и хранятся строго на сервере»).

---

## 3. Глобальные карточки и аккордеоны

### Внешняя карточка
`rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5`.

Обрати внимание: в Настройках используются чуть более выразительные границы (`slate-300` / `dark:border-slate-700` и `dark:border-slate-600` у внутренних разделителей), чтобы свёрнутые блоки чётко читались на фоне `slate-50` / `slate-950`.

### Кнопка-заголовок глобального блока
- `w-full flex items-center justify-between gap-2 text-left cursor-pointer group`.
- Когда блок раскрыт, добавляется разделитель: `border-b border-slate-300 dark:border-slate-600 pb-3`.
- **Слева:** иконка (`w-4 h-4 text-blue-600 shrink-0`) + заголовок `h2` (`font-display font-semibold text-sm group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors truncate`).
- **Справа:** компактная сводка состояния (`text-[11px] font-normal text-slate-500 dark:text-slate-400`, например `3/4` или `Nemotron · Gemini 4 Live`) + стрелка `ChevronDown` / `ChevronUp` (`w-4 h-4 shrink-0`).

### Вложенные подразделы
- Внутренние секции разделяются линией `pb-4 border-b border-slate-300 dark:border-slate-600` (у последней секции в колонке нижняя граница не нужна).
- Заголовок подраздела: `text-xs font-semibold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400`, справа краткое значение (`truncate max-w-[160px]`) и `ChevronDown` / `ChevronUp` (`w-3.5 h-3.5`).
- **Третий уровень раскрытия (детали провайдера, Base URL, MCP):** без внешней рамки (`rounded-lg bg-slate-50/80 dark:bg-slate-950/60 overflow-hidden`), с мягкой подсветкой заголовка при наведении (`hover:bg-slate-100/80 dark:hover:bg-slate-900/70`).

---

## 4. Состав колонок

### Левая колонка — «Доступы»
Счётчик подключений справа (`X/4`). Подразделы:
1. **Токен OpenAI / API:** поле секретного токена, кнопки `Сохранить` и `Проверить`, выпадающий список «Модель для проверки токена» (строго модели выбранного провайдера, без изменения самого провайдера при смене модели проверки), ниже безрамочный аккордеон «Провайдер и адрес API (Base URL)» и вложенный блок MCP-сервера.
2. **Todoist:** токен + `Сохранить` / `Проверить` + статус.
3. **Telegram:** токен бота + `Сохранить` / `Проверить` + имя/`@username` бота после проверки.
4. **Google Calendar:** Client ID, Client Secret, поле только для чтения с эффективным Callback URL + кнопка копирования и явной подписью, что URL добавляется опционально в разделе `Authorized redirect URIs` Google Cloud Console.

### Правая колонка — «Параметры моделей и интеграций»
Сводка справа: `<Активная STT> · <Модель звонка>`. Подразделы:
1. **Серверная речь (STT):** радио-группа из 2 карточек (`grid-cols-1 sm:grid-cols-2 gap-2.5`) для выбора движка (локальный / API), выбор режима источника подключения (`По умолчанию` / `<Провайдер>` / `Кастомный`) + поле Base URL + (если режим ≠ `default`) отдельный токен.
2. **Модель звонка (Live Call):** переключатель модели звонка, где **каждая модель хранит собственные независимые черновик, сохранённый `endpointMode`, `baseUrl`, отдельный токен и статус проверки**. Акцентные кнопки и фокус внутри блока звонка используют изумрудный цвет (`bg-emerald-600 hover:bg-emerald-700`, `focus:border-emerald-500`), согласованный с кнопкой «Позвонить» в верхней шапке.

---

## 5. Паттерны полей, кнопок и обратной связи

- **Секретные поля (`type="password"`):**
  - Всегда используют `font-mono text-xs`.
  - Если токен уже сохранён на сервере, значение не возвращается в браузер — используется плейсхолдер `•••••••••••• (введите новый для замены)`.
  - Рядом с заголовком поля опционального отдельного токена показывается текстовая кнопка `Удалить токен` (`text-[11px] text-slate-500 hover:text-red-600`).
- **Кнопки действий в строке токена:**
  - `Сохранить`: вторичная контурная (`border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700`).
  - `Проверить`: основная залитая (`bg-blue-600 hover:bg-blue-700 text-white` или `bg-emerald-600 hover:bg-emerald-700 text-white` для звонка). При выполнении запроса добавляется спиннер `Loader2 w-3 h-3 animate-spin`.
- **Поле Base URL при `endpointMode`:**
  - Источник подключения **и есть** выбор Base URL: `default` (общий адрес из «Доступов»), `provider` (официальный адрес провайдера модели), `custom` (ручной ввод).
  - В режимах `default` и `provider` инпут заблокирован (`disabled:opacity-75 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800/70`).
  - Под кнопками обязательно размещается поясняющий абзац (`text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed`). При режиме ≠ `default` в нём **прямо указано**, что нужен отдельный токен и общий токен из блока «Доступы» **не используется**.
- **Статус проверки (inline):**
  - Успех: `text-emerald-600 dark:text-emerald-400` + `CheckCircle2 w-3.5 h-3.5 shrink-0 mt-0.5`.
  - Ошибка: `text-red-600 dark:text-red-400` + `XCircle w-3.5 h-3.5 shrink-0 mt-0.5`.
  - Информация / не проверено: `text-slate-500 dark:text-slate-400`.
  - Текст всегда оборачивается в `break-words`, чтобы длинные ответы API не ломали колонку.

---

## 6. Нижняя центрированная сводка

- Контейнер: `max-w-3xl mx-auto mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs`.
- Каждая мини-карточка: `p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center`.
- Подпись: `text-slate-500 dark:text-slate-400`.
- Значение: `font-mono font-semibold text-slate-900 dark:text-slate-100 mt-1` (`tabular-nums` для курса валюты).

---

## 7. Чеклист качества для настроек

- [ ] Все глобальные и вложенные секции свёрнуты по умолчанию.
- [ ] Сохранённые секреты никогда не подставляются в `value` полей на клиенте.
- [ ] Сетка `items-start`, чтобы раскрытие одной колонки не создавало пустого пространства в другой.
- [ ] Для разных вариантов модели звонка поддерживаются полностью раздельные состояния (черновик + сохранённые настройки).
- [ ] Когда выбран не дефолтный `endpointMode`, явно показано поле отдельного токена и подпись, что общий токен не используется.
- [ ] Сводная полоса из 3 карточек выровнена по центру под двумя глобальными блоками.
