---
name: design
description: Common design system and UI architecture skill for high-density AI workspace web apps — calm Swiss utility aesthetic, exact Tailwind v4 color tokens, typography, 3-column collapsible shell with icon rail and GPU-composited drawer, chat composer popovers, and inline two-step destructive confirmations. Includes nested sub-skills for Admin Logs and Settings views.
---

# Design System (Общий дизайн)

Единая дизайн-система рабочего AI-пространства с высокой информационной плотностью, спокойной «швейцарской» эстетикой и строгой поддержкой светлой и тёмной тем.

## Вложенные скиллы

- **Админка (Журнал решений и расходов):** [`skills/admin-design/SKILL.md`](./skills/admin-design/SKILL.md)
- **Настройки (Доступы, провайдеры, модели и интеграции):** [`skills/settings-design/SKILL.md`](./skills/settings-design/SKILL.md)

Используй родительский скилл для каркаса приложения, чатов и общих компонентов, а при проектировании экранов аудита/логов или настроек обязательно подключай соответствующий вложенный скилл.

---

## 1. Визуальная философия

- **Спокойная утилитарность:** интерфейс не кричит градиентами и декоративными фонами. Иерархия строится за счёт контраста поверхностей (`slate-50` ↔ `white` / `slate-950` ↔ `slate-900`), тонких границ `1px` и типографики.
- **Плотные, но дышащие поверхности:** компактные отступы (`p-2.5`–`p-5`), чёткое выравнивание, минимальный визуальный шум.
- **Никакого декоративного «пилл-спама»:** статусы в таблицах и заголовках чаще отображаются чистым цветным текстом, а скруглённые плашки используются только для интерактивных переключателей, вкладок и карточек.
- **Глубина без тяжёлых теней:** структурные карточки и панели плоские (только `border`). Тени (`shadow-xl`, `shadow-2xl`) допустимы исключительно на всплывающих меню, поповерах и выдвижном drawer.
- **Иконки:** только `lucide-react` в едином контурном стиле (`w-3.5 h-3.5` в компактных кнопках и списках, `w-4 h-4` в навигации и заголовках карточек, всегда с `shrink-0`).

---

## 2. Цветовая система (Tailwind CSS v4)

Тёмная тема подключается через класс `.dark` на `<html>`:

```css
@import "tailwindcss";
@custom-variant dark (&:where(.dark, .dark *));
```

### Поверхности и границы

| Роль | Светлая тема | Тёмная тема |
| --- | --- | --- |
| Общий фон экрана (canvas) | `bg-slate-50` | `dark:bg-slate-950` |
| Основная панель / карточка / шапка | `bg-white` | `dark:bg-slate-900` |
| Вторичная область (поля ввода, вложенные блоки, таб-бар) | `bg-slate-50` / `bg-slate-100` | `dark:bg-slate-950` / `dark:bg-slate-800` |
| Базовая граница | `border-slate-200` | `dark:border-slate-800` |
| Усиленная граница (настройки, ресайзеры, разделители секций) | `border-slate-300` | `dark:border-slate-700` / `dark:border-slate-600` |
| Текст основной | `text-slate-900` | `dark:text-slate-100` |
| Текст вторичный | `text-slate-600` / `text-slate-500` | `dark:text-slate-300` / `dark:text-slate-400` |
| Текст приглушённый (метаданные, плейсхолдеры) | `text-slate-400` | `dark:text-slate-500` |

### Семантические акценты

| Назначение | Светлая тема | Тёмная тема |
| --- | --- | --- |
| Основной акцент (активный чат, настройки, primary CTA, фокус) | `bg-blue-600` / `text-blue-600` / `bg-blue-50` | `dark:text-blue-400` / `dark:bg-blue-950/60` |
| Инструменты и Админка / расходы | `bg-orange-600` / `text-orange-500` / `text-orange-600` | `dark:text-orange-400` |
| Успех / активный звонок / проверка OK | `bg-emerald-100 text-emerald-800 border-emerald-300` / `bg-emerald-600` | `dark:bg-emerald-950/60 dark:text-emerald-300` |
| Ошибка / удаление / завершение звонка | `bg-red-600` / `bg-red-100 text-red-800` | `dark:bg-red-950/60 dark:text-red-300` |

---

## 3. Типографика и числа

Шрифты (Google Fonts + CSS-переменные в `src/index.css`):

- **Заголовки (`.font-display`):** `Plus Jakarta Sans` (`font-semibold`, `tracking-tight`)
- **Интерфейс (`.font-sans`):** `DM Sans`
- **Числа, код, ключи, таймеры, цены (`.font-mono`):** `JetBrains Mono` с обязательным `font-variant-numeric: tabular-nums`

Шкала размеров:

- Бренд в шапке: `text-base font-display font-semibold tracking-tight`
- Заголовок страницы (`h1`): `text-base font-display font-semibold`
- Заголовок глобальной карточки (`h2`): `text-sm font-display font-semibold`
- Основной текст, кнопки, пункты списков, таблицы, инпуты: `text-xs`
- Метаданные, подписи полей, счётчики, бейджи-сводки: `text-[11px]`

---

## 4. Каркас приложения (App Shell)

### Верхняя шапка (`HeaderBar`)
- Фиксированная высота `h-12` (`48px`), `shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 sm:px-4`.
- **Слева:** название приложения + разделитель `/` (`text-slate-300 dark:text-slate-700`) + обрезаемый (`truncate`) заголовок текущего раздела/чата.
- **Справа (`gap-2.5 shrink-0`):**
  1. **Кнопка звонка:** `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer`; иконка `Phone` / `PhoneOff` — `w-3.5 h-3.5 shrink-0`; таймер — `font-mono tabular-nums text-[11px] opacity-90`. Цвет: `emerald-100` в простое, `red-100` в активном звонке.
  2. **Сегментный переключатель языка `RU | EN`:** контейнер `inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5`; каждая кнопка-сегмент — `px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer`; активный сегмент — `bg-blue-600 text-white shadow-xs`.
  3. **Кнопка переключения темы:** `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer`; иконка `Sun` (`text-orange-400`) / `Moon` (`text-blue-600`) — `w-3.5 h-3.5`.

### Трёхколоночная рабочая область
Контейнер `flex-1 min-h-0 flex overflow-hidden relative`:

1. **Левая панель (`LeftSidebar`):**
   - Поддерживает три состояния: полная ширина (изменяется перетаскиванием), свёрнута полностью (`0px`), **icon rail** фиксированной ширины **`64px`** (`ICON_RAIL_WIDTH_PX = 64`).
   - **Триггер авто-сворачивания в icon rail:** панель сворачивается в иконки **строго когда пользователь начинает вводить текст в каком-либо чате** (`onDraftChange` при `value.length > 0`). Обычные клики по вкладкам, выбору чатов, инструментов, переходу в Настройки/Админку, нажатия внутри рабочей области или запуск звонка **не** сворачивают панель автоматически.
   - **Плавность без рывков:** переход ширины `transition-[width] duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)]`; во время ручного ресайза (`isResizing`) — `transition-none`.
   - **Раскрытие в режиме icon rail:** тонкая сенсорная зона у самого левого края (`w-2`, `x = 0..8px`), чтобы наведение на иконки внутри рейла не вызывало случайного раскрытия. Drawer выезжает поверх контента через GPU-композицию (`transform: translateX(0|-100%)`, `opacity`, `willChange: 'transform, opacity'`, `220ms cubic-bezier(0.16, 1, 0.3, 1)`), не вызывая reflow соседних колонок.
   - **Структура панели:**
     - Верх: сегментный переключатель вкладок `Чаты | Инструменты`.
     - Центр: прокручиваемый список (`overflow-y-auto`, в рейле — с `overflow-x-hidden` и `[scrollbar-width:thin]`, при пустом списке — `overflow-hidden`). **Горизонтальный скролл в левой панели при сворачивании в иконки строго запрещён** (`overflow-x-hidden` на контейнере рейла и обоих списках). **Позиция прокрутки (`scrollTop` + `atBottom`) синхронизируется** между полной панелью, рейлом и выдвижным drawer.
     - **Скрытые точки меню в списке чатов:** кнопка с иконкой `MoreVertical` (`w-3.5 h-3.5`, `p-1 ml-1 rounded`) **полностью скрыта по умолчанию** (`opacity-0`) и плавно появляется (`transition-opacity duration-150`) только при наведении на строку (`group-hover:opacity-100`), фокусе с клавиатуры (`focus-visible:opacity-100`) или пока меню этого чата открыто (`opacity-100`).
     - Низ области списка чатов: кнопка «Новый чат» (`border border-dashed border-blue-500/50 text-blue-600`).
     - Футер панели: две равноширинные кнопки `Админка` (активная — `bg-orange-600 text-white`) и `Настройки` (активная — `bg-blue-600 text-white`).
2. **Вертикальные ресайзеры с кнопками сворачивания:**
   - Тонкий разделитель `w-1 shrink-0 bg-transparent hover:bg-blue-500/40 active:bg-blue-600`.
   - По вертикальному центру крепится изогнутая «ручка» сворачивания: `h-10 w-5 rounded-r-full border border-l-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm` с `ChevronLeft` / `ChevronRight`.
3. **Центральная колонка чата (`CenterChatPane`):**
   - При пустом чате вертикальная прокрутка отключается.
   - Пузыри сообщений `rounded-xl px-3 py-2 text-xs leading-relaxed` (`max-w-[94%]`); пользователь — `bg-blue-600 text-white`, ассистент — нейтральная карточка с раскрываемыми шагами рассуждений.
   - Курсор потокового ввода: `w-1.5 h-3.5 bg-blue-600 dark:bg-blue-400 animate-pulse`.
   - **Отдельный драфт для каждого чата:** черновик поля ввода хранится раздельно по `chatId` (`draftsByChatId: Record<string, string>`). При переключении между чатами и инструментами набранный текст не теряется и не переносится в другой чат; после отправки очищается только черновик активного чата.
   - Нижний композер: `relative rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-2 focus-within:border-blue-500 transition-colors`.
   - **Выбор модели в чате (стилистика и структура):**
     - *Кнопка-триггер* в нижней панели композера (`border-t border-slate-200/70 dark:border-slate-800/80 pt-1.5 mt-1`): `inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-medium min-w-0 max-w-full cursor-pointer`; слева `Cpu w-3 h-3 text-slate-400`, название модели с `truncate`, справа `ChevronDown w-3 h-3 opacity-60`. Открытое состояние: `bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100`; в покое: `text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/80`.
     - *Поповер вверх:* `absolute bottom-full left-0 right-0 mb-2 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-slate-900 shadow-2xl py-1.5 z-40`.
     - *Шапка поповера:* `px-3 py-1 flex items-center justify-between gap-2`; слева `text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500`, справа счётчик `text-[10px] font-mono tabular-nums text-slate-400`.
     - *Поиск (при > 10 моделей):* `px-2 pb-1.5`, иконка `Search w-3 h-3 text-slate-400` слева, поле `w-full pl-7 pr-2.5 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:border-blue-500`.
     - *Список (`max-h-64 overflow-y-auto px-1 space-y-1`):* при нескольких провайдерах модели объединяются в сворачиваемые группы (`rounded-lg overflow-hidden`, заголовок `bg-slate-50/80 dark:bg-slate-800/50 px-2.5 py-1.5` с `ChevronDown`/`ChevronRight w-3 h-3`, названием `text-[11px] font-semibold`, синей точкой `w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400` если в группе активная модель, и счётчиком `font-mono tabular-nums text-[10px] text-slate-400`). При поиске группы раскрываются автоматически.
     - *Строка модели (`role="option"`):* `w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left`; внутри 2 строки: название (`text-xs font-medium truncate`) и описание/уровень (`text-[10px] text-slate-400 dark:text-slate-500 truncate`). Активная строка: `bg-slate-100 dark:bg-slate-800` + `Check w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0`.
   - **Переключатель рассуждений (рядом с моделью):** такой же компактный триггер `px-1.5 py-1 rounded-md text-[11px] font-medium` и поповер вверх `rounded-xl shadow-2xl p-3 space-y-2.5` (ползунок с сеткой уровней для OpenAI или адаптивный список режимов для других провайдеров).
   - **Авто-закрытие поповеров модели/рассуждений при вводе:** при клике или фокусе в поле ввода сообщения (`textarea` — `onMouseDown` и `onFocus` → `setOpenMenu(null)`) открытая панель выбора модели или уровня рассуждений автоматически закрывается, чтобы не перекрывать переписку во время набора текста.
4. **Правая рабочая область (`<main>`):**
   - `flex-1 min-w-0 h-full overflow-hidden bg-white dark:bg-slate-900`.
   - Для адаптации внутренних карточек и тулбаров к ширине колонки используются container queries (`@container`, `@[540px]:...`).

---

## 5. Общие интерактивные паттерны

- **Двухшаговое удаление (`ConfirmDeleteButton`):**
  - Вместо `window.confirm` используется встроенная защита от случайного нажатия в трёх вариантах: `icon`, `button`, `menu-item`.
  - 1-й клик «взводит» состояние (`armed`): кнопка превращается в акцентный красный блок `bg-red-600 text-white ring-2 ring-red-500/25` с текстом «Подтвердить?» и маленькой кнопкой отмены `X`.
  - Автоматический сброс через `4500ms`, по `Escape` или клику вне элемента.
- **Скроллбары:** тонкие, ненавязчивые (`6px`, прозрачный трек, `rgba(100,116,139,0.25)`, на hover `0.45`).
- **Переполнение во flex-сетках:** на каждом flex-контейнере и дочерней колонке обязательно ставить `min-w-0` / `min-h-0`, чтобы длинные строки корректно обрезались через `truncate`, а списки прокручивались внутри своих границ.
- **Курсор:** на всех кликабельных элементах, включая `<select>`, табы и строки таблиц, явно задавать `cursor-pointer`.
- **Локализация:** все тексты, подписи, подсказки (`title`, `aria-label`) и форматы чисел/дат дублируются на `ru` и `en`.

---

## 6. Правила контроля качества (Checklist)

- [ ] Светлая и тёмная темы заданы парно для всех фонов, границ и текстов.
- [ ] Все числа, токены, таймеры, цены и даты используют `font-mono tabular-nums`.
- [ ] Никаких `window.alert` / `window.confirm` — все опасные действия проходят через `ConfirmDeleteButton`.
- [ ] В покое карточки плоские (`border`), тени используются только на поповерах, меню и drawer.
- [ ] Нет горизонтального переполнения экрана; в режиме icon rail левой панели строго запрещён горизонтальный скролл (`overflow-x-hidden`); длинный текст уходит в `truncate` или `break-words`.
- [ ] У каждого чата независимый черновик ввода (`draftsByChatId`), сохраняющийся при переключении между чатами.
- [ ] У всех сворачиваемых панелей плавные переходы без layout-скачков.
