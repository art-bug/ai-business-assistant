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

**Ключевые принципы компоновки:**
- **Авто-раскрытие незаданных доступов:** при входе в настройки глобальный блок «Доступы» автоматически **раскрывается**, если не задан хотя бы один доступ (`!hasOpenaiKey || !hasTodoistToken || !hasTelegramToken || !googleConnected`), и автоматически раскрываются **именно незаданные** подразделы внутри него. Настроенные подразделы стартуют свёрнутыми; если настроены все 4 доступа, свёрнут и сам блок «Доступы».
- **Правый глобальный блок** («Параметры моделей и интеграций») и все его подразделы по умолчанию **всегда свёрнуты**.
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

## 4. Структура блока API токена

Внутри левой колонки «Доступы» (счётчик подключений `X/4` справа в шапке блока) **блок токена OpenAI / API** имеет строго следующую структуру сверху вниз:

1. **Заголовок-аккордеон:** `text-xs font-semibold text-slate-800 dark:text-slate-200`, справа сводка текущего провайдера (`text-[11px] text-slate-500 truncate max-w-[160px]`) и стрелка `ChevronDown` / `ChevronUp` (`w-3.5 h-3.5`).
2. **Строка ввода токена и действий (`flex flex-wrap items-center gap-2`):**
   - Поле `type="password"`: `flex-1 min-w-[140px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono outline-none focus:border-blue-500`. При уже сохранённом токене — плейсхолдер `•••••••••••• (введите новый для замены)`.
   - Кнопка `Сохранить` (вторичная): `px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-medium shrink-0`.
   - Кнопка `Проверить` (основная): `inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium shrink-0` (во время запроса добавляется `Loader2 w-3 h-3 animate-spin`).
3. **Модель для проверки токена (`space-y-1.5`):**
   - Подпись `text-[11px] font-medium text-slate-600 dark:text-slate-400`.
   - Выпадающий список `<select>`: `w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-medium outline-none focus:border-blue-500 cursor-pointer`. Содержит строго модели выбранного провайдера и при смене не меняет самого провайдера.
4. **Безрамочный аккордеон «Провайдер и адрес API (Base URL)» (`rounded-lg bg-slate-50/80 dark:bg-slate-950/60 overflow-hidden`):**
   - Шапка-кнопка `w-full px-3 py-2 flex items-center justify-between gap-2 text-xs font-medium hover:bg-slate-100/80 dark:hover:bg-slate-900/70`; справа имя провайдера и шеврон.
   - Внутри (`px-3 pb-3 pt-1 space-y-3`):
     - `<select>` провайдера (`bg-white dark:bg-slate-900`) с группировкой через `<optgroup>`: **«Прямые провайдеры»** (OpenAI, Google, Anthropic, DeepSeek, xAI, Qwen, Mistral) и **«Шлюзы и роутеры»** (Groq, OpenRouter, RouterAI, свой шлюз Custom URL).
     - `<input type="url">` для Base URL (`font-mono bg-white dark:bg-slate-900`) + поясняющий текст `text-[11px] text-slate-400`.
     - **Блок MCP-сервера по флажку (`pt-1.5 border-t border-slate-200/70 dark:border-slate-800/70`):** чекбокс `accent-blue-600 w-3.5 h-3.5` с подписью «Подключить MCP-сервер» (и пометкой `(указан)`, если URL заполнен). Поля «MCP-сервер (URL, необязательно)» и «Bearer-токен MCP (необязательно)» отображаются **только когда флажок отмечен**; изначально флажок включён, если URL или Bearer-токен MCP уже сохранены.
5. **Пояснительный абзац (`text-[11px] text-slate-500 dark:text-slate-400`):** указывает имя модели эхо-проверки и поведение при подключённом MCP-сервере.
6. **Inline-статус проверки:** `CheckCircle2` (`emerald-600`) / `XCircle` (`red-600`) / нейтральный текст с `break-words`.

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

## 6. Нижняя центрированная плашка сводки (`settings-summary-bar`)

- **Расположение и сетка:** `max-w-3xl mx-auto mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs` — выровнена строго по горизонтальному центру **под** обоими глобальными блоками.
- **Состав (3 равноширинные карточки):**
  1. **«Конвертация цен» (редактируемая по клику, с минимальной подсказкой):**
     - *Режим просмотра (кнопка-карточка):* визуально повторяет соседние карточки (`relative group w-full p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-center transition-colors cursor-pointer`), без третьей строки и без пунктирной рамки.
     - В правом верхнем углу карточки размещается бледная мини-иконка `Pencil` (`w-3 h-3 absolute top-2.5 right-2.5 text-slate-300 dark:text-slate-600`), которая не сдвигает центрированный текст и **плавно пропадает при наведении/фокусе** (`group-hover:opacity-0 group-focus-visible:opacity-0`).
     - Внутри 2 строки: заголовок `text-slate-500 dark:text-slate-400` и значение `1 USD = XX.XX RUB` (`font-mono tabular-nums font-semibold mt-1`). При наведении вся строка курса получает мягкую округлую плашку (`rounded-full bg-slate-100 dark:bg-slate-800/80`), число выделяется рамкой-полем (`rounded-md bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600`), а **снизу под карточкой** появляется тёмная всплывающая подсказка «Изменить курс» (`bg-slate-900 dark:bg-slate-700 text-white text-[11px] rounded-md shadow-md`).
     - *Режим редактирования (по клику):* `p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-500 ring-2 ring-blue-500/15 text-center space-y-1.5`; внутри числовой `<input type="number" step="0.01">` (`w-24 font-mono tabular-nums text-center`) + подпись `RUB` + кнопки сохранения (`Check`, `bg-blue-600 text-white`) и отмены (`X`, outlined), поддержка `Enter` / `Escape`, ошибка валидации под полем (`text-[10px] text-red-600`).
  2. **«Активная речь (STT)» (только чтение):** `p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center`; подпись `text-slate-500 dark:text-slate-400` и значение `font-mono font-semibold mt-1`.
  3. **«Модель звонка» (только чтение):** та же структура карточки, подпись и название активной модели звонка `font-mono font-semibold mt-1`.

---

## 7. Чеклист качества для настроек

- [ ] Если доступы не заданы — блок «Доступы» и незаданные подразделы внутри раскрываются автоматически при заходе; правый блок свёрнут по умолчанию.
- [ ] Блок MCP-сервера внутри настроек API токена скрыт/показан по флажку (checkbox).
- [ ] Карточка «Конвертация цен» в нижней плашке повторяет стиль соседних карточек: иконка `Pencil` в углу пропадает при наведении, строка курса подсвечивается округлой плашкой с рамкой-полем вокруг числа, снизу появляется тёмная всплывашка «Изменить курс».
- [ ] Сохранённые секреты никогда не подставляются в `value` полей на клиенте.
- [ ] Сетка `items-start`, чтобы раскрытие одной колонки не создавало пустого пространства в другой.
- [ ] Для разных вариантов модели звонка поддерживаются полностью раздельные состояния (черновик + сохранённые настройки).
- [ ] Когда выбран не дефолтный `endpointMode`, явно показано поле отдельного токена и подпись, что общий токен не используется.
- [ ] Нижняя плашка из 3 карточек выровнена по горизонтальному центру под двумя глобальными блоками.
