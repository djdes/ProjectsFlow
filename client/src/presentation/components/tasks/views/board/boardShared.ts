import { Calendar, ChartGantt, LayoutGrid, List, Table as TableIcon, type LucideIcon } from 'lucide-react';
import type { TaskStatus } from '@/domain/task/Task';
import type { TaskTemplate } from '@/domain/task/TaskTemplate';
import { type BoardViewType } from '@/domain/project/BoardView';
import { type ViewDueFilter } from '../viewShared';

export const VIEW_TYPE_ICONS: Record<BoardViewType, LucideIcon> = {
  kanban: LayoutGrid,
  table: TableIcon,
  list: List,
  calendar: Calendar,
  timeline: ChartGantt,
};

// Иконка отображения: lucide-иконка типа ИЛИ кастомное эмодзи из config (Notion view icon).
export type ViewIconLike = LucideIcon | string;

export type Props = {
  projectId: string;
  projectName?: string;
  memberCount?: number;
  // Work with tasks: create, move, complete, edit.
  canEdit?: boolean;
  // Manage the board: views, columns, automation. undefined — same as canEdit.
  canManage?: boolean;
  onOpenAutomation?: () => void;
  // Full-bleed классы канбана (см. KanbanBoard) — остальные виды обычной ширины.
  bleedNegClass?: string;
  bleedPadClass?: string;
};

// id неявной дефолтной вкладки «Доска» (канбан). В БД не хранится, не переименовывается
// и не удаляется — это текущая доска проекта как есть.
export const DEFAULT_VIEW_ID = 'default';

export type ViewTabDisplay = 'text-icon' | 'text' | 'icon';

// Зазор между вкладками (gap-0.5) — участвует в расчёте, сколько вкладок влезает.
export const TAB_GAP = 2;

// === Метрики ряда вкладок: ОДИН источник для реальных кнопок и для невидимой линейки ===
// По линейке (tabsMeasureRef) считается переполнение ряда («ещё N…»), поэтому любое
// расхождение классов реплики и оригинала тихо врёт в расчёте. Чтобы они не разъезжались,
// геометрия вынесена в константы, а состояния (цвет, заливка, ховер) добавляются
// поверх и на размеры не влияют.

// Вкладка. Метрика снята с Notion (MEASURED.md §5a): пилюля 32px высотой, овал
// (radius 20 — на высоте 32 браузер клампит его до полной пилюли), паддинг 6/12,
// текст 14px/500. Прежние 16px/400 с подчёркиванием — от ошибочного первого замера:
// мерили ОБЁРТКУ ряда (её 40px — это пилюля 32 + по 4px), а не саму вкладку.
// Вертикальные 6px не пишем отдельно: h-8 при line-height 20px даёт ровно их, а дубль
// height+padding только путает при следующей правке.
// Вес 500 стоит и на НЕактивной: §5a фиксирует вес только для активной, а разный вес
// менял бы ширину вкладки при переключении — линейка мерит все реплики одной константой
// и начала бы врать, ряд бы дёргался. Активную отличают заливка и цвет текста, как в Notion.
export const TAB_METRICS_CLASS =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[20px] px-3 text-sm font-medium';

// Кнопка «ещё N…» стоит в том же ряду — метрика у неё та же (была 13px и без высоты:
// в переполненном ряду рядом оказывались два типоразмера). Экспортируется, потому что
// сама кнопка живёт в ViewsOverflowMenu; импорт обратно безопасен — константа читается
// на рендере, а не на инициализации модуля (тем же способом там берётся VIEW_TYPE_ICONS).
// gap-1 (у вкладок 1.5) — внутренний зазор до шеврона; на ряд не влияет, а реплика берёт
// ту же константу, так что расчёт переполнения остаётся точным.
export const VIEWS_MORE_METRICS_CLASS =
  'inline-flex h-8 shrink-0 items-center gap-1 rounded-[20px] px-3 text-sm font-medium';

// Ховер-«+» в конце ряда. Реплика обязана совпадать по размеру с кнопкой: пока реплика
// была size-7 (28px) против size-9 (36px) у кнопки, ветка «влезают все» недосчитывала
// 8px — ряд признавался помещающимся, и «+» срезался overflow-hidden контейнера.
// 32px, а не прежние 36: ряд по §5a ровно 40px (пилюля 32 + по 4px), и «+» на 36px стал бы
// самым высоким в ряду — он один растянул бы строку до 44px. У Notion иконочные кнопки
// как раз 32×32 (§5). size-* в классе обязателен: по нему глобальное правило
// `button:not([class*='size-'])` из globals.css не навешивает мобильные min-height 44px.
export const PLUS_METRICS_CLASS = 'inline-flex size-8 shrink-0';

export const DUE_FILTER_LABELS: Record<ViewDueFilter, string> = {
  has: 'Есть срок',
  none: 'Без срока',
  overdue: 'Просрочено',
};

// Запрос «создать задачу» из тулбара: seq растёт, вид ловит изменение и открывает окно.
// С template — задача создаётся сразу из шаблона (db/108), без окна (Notion Templates).
export type ViewCreateRequest = {
  readonly seq: number;
  readonly status: TaskStatus;
  readonly template?: TaskTemplate;
};
