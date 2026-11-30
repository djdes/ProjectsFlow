import {
  type TableViewState,
  type ViewColorRule,
  type ViewColumn,
  type ViewFilters,
  type ViewGrouping,
  type ViewSort,
  type ViewSortKey,
} from '../viewShared';
import { type TableNavigationKey } from '../tableSelection';
import type { ViewCreateRequest } from '../board/boardShared';

export type Props = {
  projectId: string;
  projectName?: string;
  memberCount?: number;
  filters: ViewFilters;
  onFiltersChange: (patch: Partial<ViewFilters>) => void;
  sort: ViewSort | null;
  onSortChange: (s: ViewSort | null) => void;
  // Скрытые колонки: ViewColumn | `p:<propertyId>`.
  hiddenCols: string[];
  onToggleCol: (c: string) => void;
  tableState: TableViewState;
  onTableState: (patch: Partial<TableViewState>) => void;
  grouping: ViewGrouping | null;
  // Меню select-колонки: «Группировать по этому свойству» (Notion Group).
  onGroupingChange?: (g: ViewGrouping | null) => void;
  colorRules: ViewColorRule[];
  createRequest: ViewCreateRequest | null;
  // «Скрыть все»/«Показать все» в панели «Видимость свойств».
  onSetHiddenCols?: (keys: string[]) => void;
  // Открытая правая панель уже резервирует 496px в родительском rail; таблица не должна
  // заходить отрицательным правым отступом в 16px gutter перед панелью.
  sidePanelOpen?: boolean;
  showVerticalLines?: boolean;
  wrapAllContent?: boolean;
  canEdit?: boolean;
};

// Ширины колонок; сетка собирается из видимых (скрытие свойств — как в Notion).
export const COLUMN_WIDTH: Record<ViewColumn, string> = {
  status: '12.5rem',
  priority: '12.5rem',
  deadline: '12.5rem',
  assignee: '12.5rem',
  created: '19rem',
};

export const ALL_COLUMNS: readonly ViewColumn[] = ['status', 'priority', 'deadline', 'assignee', 'created'];

export const TABLE_NAVIGATION_KEYS = new Set<TableNavigationKey>([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

// Сортируемое свойство колонки (у «Ответственного» сортировки нет).
export const COLUMN_SORT_KEY: Partial<Record<ViewColumn, ViewSortKey>> = {
  status: 'status',
  priority: 'priority',
  deadline: 'deadline',
  created: 'created',
};

// Формат «Создано» (Notion Created time): «12 июл. 2026 г., 21:41».
export const CREATED_FMT = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
