import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  CircleDot,
  Flag,
  ListFilter,
  Plus,
  Trash2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { TaskPriority } from '@/domain/task/Task';
import { TASK_PRIORITIES } from '@/domain/task/Task';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { VISIBLE_KANBAN_STATUSES } from '@/domain/kanban/KanbanSettings';
import { STATUS_LABEL } from '../../statusLabels';
import {
  STATUS_DOT,
  VIEW_SORT_LABELS,
  type ViewDueFilter,
  type ViewFilters,
  type ViewSort,
  type ViewSortKey,
} from '../viewShared';
import { DUE_FILTER_LABELS } from './boardShared';

// ---- Фильтры (Notion Filter by…): попап с поиском свойств → чекбоксы значений ----

type FilterProp = 'status' | 'priority' | 'due';

const FILTER_PROPS: { key: FilterProp; label: string; icon: LucideIcon }[] = [
  { key: 'status', label: 'Статус', icon: CircleDot },
  { key: 'priority', label: 'Приоритет', icon: Flag },
  { key: 'due', label: 'Срок', icon: CalendarDays },
];

// Чекбоксы значений свойства (мультивыбор, применяется сразу — как в Notion).
function FilterValueList({
  prop,
  filters,
  onChange,
}: {
  prop: FilterProp;
  filters: ViewFilters;
  onChange: (patch: Partial<ViewFilters>) => void;
}): React.ReactElement {
  const row = (
    key: string,
    label: React.ReactNode,
    checked: boolean,
    toggle: () => void,
  ): React.ReactElement => (
    <label
      key={key}
      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-hover"
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={toggle}
        className="size-3.5 cursor-pointer accent-primary"
      />
      {label}
    </label>
  );
  if (prop === 'status') {
    return (
      <div className="flex flex-col">
        {VISIBLE_KANBAN_STATUSES.map((s) =>
          row(
            s,
            <span className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', STATUS_DOT[s])} />
              {STATUS_LABEL[s]}
            </span>,
            filters.statuses.includes(s),
            () =>
              onChange({
                statuses: filters.statuses.includes(s)
                  ? filters.statuses.filter((x) => x !== s)
                  : [...filters.statuses, s],
              }),
          ),
        )}
      </div>
    );
  }
  if (prop === 'priority') {
    return (
      <div className="flex flex-col">
        {TASK_PRIORITIES.map((p: TaskPriority) =>
          row(
            String(p),
            <span className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', PRIORITY_META[p].dotColor)} />
              {PRIORITY_META[p].label}
            </span>,
            filters.priorities.includes(p),
            () =>
              onChange({
                priorities: filters.priorities.includes(p)
                  ? filters.priorities.filter((x) => x !== p)
                  : [...filters.priorities, p],
              }),
          ),
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      {(Object.keys(DUE_FILTER_LABELS) as ViewDueFilter[]).map((d) =>
        row(d, DUE_FILTER_LABELS[d], filters.due === d, () =>
          onChange({ due: filters.due === d ? null : d }),
        ),
      )}
    </div>
  );
}

// Шаг выбора свойства: инпут «Фильтровать по…» + плоский список свойств (Notion).
export function FilterPicker({
  filters,
  onChange,
}: {
  filters: ViewFilters;
  onChange: (patch: Partial<ViewFilters>) => void;
}): React.ReactElement {
  const [step, setStep] = useState<'pick' | FilterProp>('pick');
  const [search, setSearch] = useState('');
  if (step !== 'pick') {
    const meta = FILTER_PROPS.find((p) => p.key === step)!;
    return (
      <div className="flex flex-col gap-1">
        <button
          type="button"
          onClick={() => setStep('pick')}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
        >
          <ChevronLeft className="size-3.5" />
          {meta.label}
        </button>
        <FilterValueList prop={step} filters={filters} onChange={onChange} />
      </div>
    );
  }
  const list = FILTER_PROPS.filter((p) =>
    p.label.toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')),
  );
  return (
    <div className="flex flex-col gap-1">
      <input
        autoFocus
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Фильтровать по…"
        aria-label="Фильтровать по"
        className="w-full rounded-md border border-primary/60 bg-background px-2.5 py-1.5 text-sm outline-none ring-2 ring-primary/20"
      />
      <div className="flex flex-col">
        {list.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setStep(p.key)}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-hover"
          >
            <p.icon className="size-4 text-muted-foreground/80" />
            {p.label}
          </button>
        ))}
        {list.length === 0 && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Ничего не найдено</p>
        )}
      </div>
    </div>
  );
}

// Кнопка-иконка фильтра в тулбаре → попап FilterPicker.
export function FilterMenu({
  filters,
  onChange,
  active,
}: {
  filters: ViewFilters;
  onChange: (patch: Partial<ViewFilters>) => void;
  active: boolean;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Фильтр"
          title="Фильтр"
          className={cn(
            'inline-flex size-11 items-center justify-center rounded-lg transition-colors hover:bg-hover sm:size-9 sm:rounded-md md:size-7',
            active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <ListFilter className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1.5">
        <FilterPicker key={open ? 'o' : 'c'} filters={filters} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}

// «Сортировка» — попап с поиском свойств (Notion Sort by…): клик выбирает по
// возрастанию, повторный — меняет направление.
export function SortMenu({
  sort,
  onChange,
}: {
  sort: ViewSort | null;
  onChange: (s: ViewSort | null) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!open) setSearch('');
  }, [open]);
  const keys = (Object.keys(VIEW_SORT_LABELS) as ViewSortKey[]).filter((k) =>
    VIEW_SORT_LABELS[k].toLocaleLowerCase('ru').includes(search.trim().toLocaleLowerCase('ru')),
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Сортировка"
          title="Сортировка"
          className={cn(
            'inline-flex size-7 items-center justify-center rounded-md transition-colors hover:bg-hover',
            sort ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <ArrowUpDown className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-1.5">
        <div className="flex flex-col gap-1">
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Сортировать по…"
            aria-label="Сортировать по"
            className="w-full rounded-md border border-primary/60 bg-background px-2.5 py-1.5 text-sm outline-none ring-2 ring-primary/20"
          />
          <div className="flex flex-col">
            {keys.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  onChange(
                    sort?.key === k
                      ? { key: k, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
                      : { key: k, dir: 'asc' },
                  )
                }
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors hover:bg-hover"
              >
                {VIEW_SORT_LABELS[k]}
                {sort?.key === k &&
                  (sort.dir === 'asc' ? (
                    <ArrowUp className="ms-auto size-3.5" />
                  ) : (
                    <ArrowDown className="ms-auto size-3.5" />
                  ))}
              </button>
            ))}
            {keys.length === 0 && (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">Ничего не найдено</p>
            )}
          </div>
          {sort && (
            <div className="border-bs pbs-1">
              <button
                type="button"
                onClick={() => onChange(null)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm text-muted-foreground transition-colors hover:bg-hover"
              >
                <X className="size-3.5" />
                Убрать сортировку
              </button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Chip активного фильтра: клик — попап значений (чекбоксы) + «Убрать фильтр» (Notion).
export function FilterChipPopover({
  prop,
  label,
  filters,
  onChange,
  onClear,
}: {
  prop: FilterProp;
  label: string;
  filters: ViewFilters;
  onChange: (patch: Partial<ViewFilters>) => void;
  onClear: () => void;
}): React.ReactElement {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/40 bg-primary-soft px-2 text-xs text-primary-ink transition-colors hover:bg-primary/15"
        >
          {label}
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-1.5">
        <FilterValueList prop={prop} filters={filters} onChange={onChange} />
        <div className="mbs-1 border-bs pbs-1">
          <button
            type="button"
            onClick={onClear}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm text-destructive transition-colors hover:bg-destructive/10"
          >
            <Trash2 className="size-3.5" />
            Убрать фильтр
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// «+ Фильтр» в конце chips-строки — добавить ещё один фильтр (Notion «+ Filter»).
export function AddFilterChip({
  filters,
  onChange,
}: {
  filters: ViewFilters;
  onChange: (patch: Partial<ViewFilters>) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
        >
          <Plus className="size-3" />
          Фильтр
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1.5">
        <FilterPicker key={open ? 'o' : 'c'} filters={filters} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}
