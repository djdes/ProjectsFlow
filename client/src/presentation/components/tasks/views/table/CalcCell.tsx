import { CalendarDays, ChevronDown, CircleDot, Clock, Flag, User } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { Task } from '@/domain/task/Task';
import type { TaskProperty } from '@/domain/task/TaskProperty';
import { VIEW_CALC_LABELS, type ViewCalc, type ViewColumn } from '../viewShared';
import { DropdownEntries, type MenuEntry } from '../menuEntries';
import { hasValue } from './tableHelpers';
import { formatPropertyNumber } from '../customProperties';

// Ячейка подсчёта под колонкой (Notion Calculate): «Подсчёт ⌄» при наведении → меню;
// выбранный подсчёт показывается всегда.
export function CalcCell({
  col,
  rows,
  value,
  onChange,
}: {
  col: ViewColumn;
  rows: readonly Task[];
  value: ViewCalc | undefined;
  onChange: (v: ViewCalc | undefined) => void;
}): React.ReactElement {
  const filled = rows.filter((t) => hasValue(t, col)).length;
  const text = (v: ViewCalc): string => {
    switch (v) {
      case 'count':
        return `Всего ${rows.length}`;
      case 'notEmpty':
        return `Заполнено ${filled}`;
      case 'empty':
        return `Пусто ${rows.length - filled}`;
      case 'pctNotEmpty':
        return rows.length === 0 ? '—' : `${Math.round((filled / rows.length) * 100)}%`;
      default:
        return '—'; // sum/avg — только числовые кастомные (PropCalcCell)
    }
  };
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Нет', muted: true, onSelect: () => onChange(undefined) },
    ...(Object.keys(VIEW_CALC_LABELS) as ViewCalc[])
      .filter((v) => v !== 'sum' && v !== 'avg')
      .map((v) => ({
        kind: 'item' as const,
        label: VIEW_CALC_LABELS[v],
        checked: value === v,
        onSelect: () => onChange(v),
      })),
  ];
  return (
    <div role="gridcell" className="flex min-h-14 items-center justify-end border-s border-transparent px-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex items-center gap-1 rounded px-1 text-2xs transition-opacity hover:bg-hover',
              value
                ? 'text-muted-foreground'
                : 'text-muted-foreground/60 opacity-0 group-hover/calc:opacity-100',
            )}
          >
            {value ? text(value) : 'Подсчёт'}
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[10rem]">
          <DropdownEntries entries={entries} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function ColumnIcon({ col }: { col: ViewColumn }): React.ReactElement {
  const cls = 'size-3.5 text-muted-foreground/70';
  switch (col) {
    case 'status':
      return <CircleDot className={cls} />;
    case 'priority':
      return <Flag className={cls} />;
    case 'deadline':
      return <CalendarDays className={cls} />;
    case 'assignee':
      return <User className={cls} />;
    case 'created':
      return <Clock className={cls} />;
  }
}

// Подсчёт под КАСТОМНОЙ колонкой (Notion Calculate): Всего/Заполнено/Пусто/%,
// для числового свойства — ещё Сумма/Среднее.
export function PropCalcCell({
  property,
  rows,
  valueFor,
  value,
  onChange,
}: {
  property: TaskProperty;
  rows: readonly Task[];
  valueFor: (taskId: string, propertyId: string) => string;
  value: ViewCalc | undefined;
  onChange: (v: ViewCalc | undefined) => void;
}): React.ReactElement {
  const isEmpty = (raw: string): boolean => {
    if (!raw) return true;
    if (property.type === 'multi_select') {
      try {
        return (JSON.parse(raw) as string[]).length === 0;
      } catch {
        return true;
      }
    }
    return false;
  };
  const vals = rows.map((t) => valueFor(t.id, property.id));
  const filled = vals.filter((v) => !isEmpty(v)).length;
  const nums = property.type === 'number' ? vals.filter((v) => v !== '').map((v) => parseFloat(v) || 0) : [];
  // Сумма и среднее — по-русски, как сами ячейки: «1 246 612,25», а не «1246612.25».
  const fmt = (n: number): string => formatPropertyNumber(String(Math.round(n * 100) / 100), 2);
  const text = (v: ViewCalc): string => {
    switch (v) {
      case 'count':
        return `Всего ${rows.length}`;
      case 'notEmpty':
        return `Заполнено ${filled}`;
      case 'empty':
        return `Пусто ${rows.length - filled}`;
      case 'pctNotEmpty':
        return rows.length === 0 ? '—' : `${Math.round((filled / rows.length) * 100)}%`;
      case 'sum':
        return `Сумма ${fmt(nums.reduce((s, n) => s + n, 0))}`;
      case 'avg':
        return nums.length === 0 ? '—' : `Среднее ${fmt(nums.reduce((s, n) => s + n, 0) / nums.length)}`;
    }
  };
  const available = (Object.keys(VIEW_CALC_LABELS) as ViewCalc[]).filter(
    (v) => (v !== 'sum' && v !== 'avg') || property.type === 'number',
  );
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Нет', muted: true, onSelect: () => onChange(undefined) },
    ...available.map((v) => ({
      kind: 'item' as const,
      label: VIEW_CALC_LABELS[v],
      checked: value === v,
      onSelect: () => onChange(v),
    })),
  ];
  return (
    <div role="gridcell" className="flex min-h-14 items-center justify-end border-s border-transparent px-4">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={cn(
              'inline-flex items-center gap-1 rounded px-1 text-2xs transition-opacity hover:bg-hover',
              value
                ? 'text-muted-foreground'
                : 'text-muted-foreground/60 opacity-0 group-hover/calc:opacity-100',
            )}
          >
            {value ? text(value) : 'Подсчёт'}
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-[10rem]">
          <DropdownEntries entries={entries} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
