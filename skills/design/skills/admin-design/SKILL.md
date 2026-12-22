---
name: admin-design
description: Sub-skill of design for building Admin / Audit Log dashboards — sticky header, 4-card KPI strip, module tabs + multi-field filter bar, sortable audit table with colored text statuses, expandable reasoning/cost detail rows, and empty-state reset flow.
---

# Admin Design (Дизайн админки и журнала аудита)

Дочерний скилл общей дизайн-системы [`design`](../../SKILL.md). Задаёт точные паттерны для экранов администрирования, сквозного аудита, логов действий и аналитики расходов.

---

## 1. Структура экрана

Весь экран занимает правую рабочую область (на месте центральной и правой колонок, левая панель навигации остаётся доступной):

```
div.flex-1.min-w-0.h-full.flex.flex-col.overflow-hidden.bg-slate-50.dark:bg-slate-950
├── 1. Header (shrink-0, white / slate-900, border-b)
├── 2. KPI Strip (shrink-0, grid 2x2 → 4 колонки)
├── 3. Filter Toolbar (shrink-0, 2 строки: табы+поиск и селекты+даты+сброс)
└── 4. Scrollable Table Container (flex-1 overflow-auto px-6 pb-6)
```

---

## 2. Шапка админки

- Классы: `px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4 shrink-0`.
- **Слева:**
  - Кнопка `Назад` (`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium`).
  - Заголовок `h1`: `font-display font-semibold text-base text-slate-900 dark:text-slate-100`.
  - Подзаголовок: `text-xs text-slate-500 dark:text-slate-400` (кратко поясняет назначение аудита, точность времени и курс валюты, например `1 $ = 80 ₽`).
- **Справа (`flex items-center gap-2 shrink-0`):**
  - Кнопка `Обновить` (outlined с иконкой `RefreshCw w-3.5 h-3.5`).
  - Кнопка `Очистить` — обязательно через `ConfirmDeleteButton` (`variant="button"`, красный контур → двухшаговое подтверждение `Подтвердить?`).

---

## 3. Полоса агрегированных KPI-карточек

- Сетка: `px-6 pt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0`.
- Каждая карточка: `rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4`.
- Содержимое (строго сверху вниз):
  1. Подпись метрики: `text-xs text-slate-500 dark:text-slate-400`.
  2. Главное число: `font-mono tabular-nums text-xl font-semibold mt-1`.
  3. (Опционально) уточнение внизу: `font-mono tabular-nums text-[11px] text-slate-400 mt-0.5`.
- Цветовое кодирование метрик:
  - Количество событий / длительность: нейтральный (`text-slate-900 dark:text-slate-100`).
  - Объём токенов: основной акцент (`text-blue-600 dark:text-blue-400`).
  - Денежные расходы (₽): тёплый акцент админки (`text-orange-600 dark:text-orange-400`), под ним сырое значение в `$`.
- Все KPI всегда пересчитываются **по текущим отфильтрованным записям**, а не по общему массиву.

---

## 4. Панель фильтров (2 строки)

Контейнер: `px-6 py-3 space-y-2.5 shrink-0`.

### Строка 1: Вкладки разделов + глобальный поиск
- Слева — группа вкладок модулей: `flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800`.
  - Активная вкладка: `bg-blue-600 text-white rounded-md px-2.5 py-1 text-xs font-medium`.
  - Неактивная: `text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white`.
- Справа — поле поиска (`relative w-full sm:w-64`), иконка `Search w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none`, отступ текста `pl-8 pr-3 py-1.5 text-xs rounded-lg border focus:border-blue-500`.

### Строка 2: Полевые фильтры + диапазон дат + сброс
- `<select>` фильтры (статус, модель, событие/тег): `px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 outline-none focus:border-blue-500 cursor-pointer`. Для длинных списков ограничивай ширину `max-w-[200px]`–`max-w-[240px]`.
- Диапазон дат — единый составной блок: `flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900` с подписями `Дата с` / `по` (`text-[11px] text-slate-400`) и прозрачными `<input type="date" className="text-xs font-mono tabular-nums bg-transparent outline-none cursor-pointer" />`.
- Кнопка `Сбросить` (иконка `RotateCcw w-3 h-3`) отображается **условно**, только когда активен хотя бы один фильтр или нестандартная сортировка.

---

## 5. Сортируемая таблица аудита

### Карточка-обёртка
`rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto`.

### Шапка таблицы (`<thead>`)
- Строка: `border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400`.
- Ячейки: `px-3.5 py-2.5 font-medium whitespace-nowrap`; числовые колонки (Токены, Длит., Цена) выровнены **вправо** (`text-right`).
- Каждая колонка — кликабельная кнопка сортировки:
  - Не отсортирована: `ArrowUpDown w-3 h-3 text-slate-400 opacity-70`.
  - Активная сортировка: `ArrowUp` / `ArrowDown` в цвете `text-blue-600 dark:text-blue-400`.
  - При первом клике на числовую колонку или дату сортировка начинается с `desc`, на текстовую — с `asc`.

### Строки данных (`<tbody>`)
- Разделители: `divide-y divide-slate-100 dark:divide-slate-800`.
- Ховер: `hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors`.
- Вся строка кликабельна для раскрытия/сворачивания подробностей; крайняя правая узкая колонка (`w-8`) содержит индикатор `ChevronDown` / `ChevronUp`.
- **Чистые статусы без цветных таблеток:**
  - `success` → `text-emerald-600 dark:text-emerald-400 font-medium`
  - `error` → `text-red-600 dark:text-red-400 font-medium`
  - `info` → `text-slate-500 dark:text-slate-400 font-medium`
- Раздел (module) выделяется чистым синим текстом `text-blue-600 dark:text-blue-400 font-medium`.
- Основная колонка «Решение и действие» (`max-w-md`) двустрочная: жирный тип действия + приглушённая сводка с `truncate`.
- Все временные метки, токены, длительность и стоимость — `font-mono tabular-nums whitespace-nowrap`.

### Раскрываемая строка деталей
- Появляется сразу под выбранной строкой через `<Fragment>`.
- Фон: `bg-slate-50/80 dark:bg-slate-950/60`, ячейка на всю ширину `colSpan={10} px-4 py-3 text-xs space-y-1.5`.
- Состав:
  1. Горизонтальная мета-строка (`flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums text-slate-500`): модель, тех. модель (если отличается), вход/выход токенов, цена в USD (6 знаков) и RUB.
  2. Абзац логики решения (`font-semibold` префикс + текст).
  3. (Опционально) технические детали приглушённым цветом `text-slate-500 dark:text-slate-400`.

### Пустое состояние
- Одна ячейка `colSpan={10} px-4 py-10 text-center text-slate-400 space-y-2`.
- Если активны фильтры — прямо под сообщением показать кнопку `Сбросить фильтры` с иконкой `RotateCcw`.

---

## 6. Чеклист качества для админки

- [ ] Все числовые колонки выровнены по правому краю и используют `font-mono tabular-nums`.
- [ ] Статусы и разделы отображаются чистым цветным текстом без лишних фоновых бейджей.
- [ ] KPI отражают именно отфильтрованную выборку.
- [ ] Любое удаление/очистка защищены двухшаговым `ConfirmDeleteButton`.
- [ ] Таблица безопасно прокручивается по горизонтали на узких экранах (`overflow-x-auto`).
- [ ] Пустое состояние всегда предлагает быстрый сброс фильтров, если они применены.
