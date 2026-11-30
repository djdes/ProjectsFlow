import { Eye, EyeOff, Filter, FolderKanban, Inbox as InboxIcon, ListFilter, Users, X, type LucideIcon } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { ASSIGNED_GROUPING_LABELS, ASSIGNED_GROUPINGS, type AssignedGrouping } from '@/domain/user/UiPrefs';

// #2: единая кнопка «Фильтры» «Входящих» — поповер, куда собраны ВСЕ контролы шапки, чтобы
// не «летали» по строке: сортировка блока (когда есть задачи), тумблер «скрыть выполненные»
// (всегда — действует и на доску ниже) и фильтры Ответственный/Проект (только вкладка «Другим»).
// Инлайн-чипы/строки без вложенного DropdownMenu-портала — выбор не закрывает поповер.
export function InboxFiltersPopover({
  showSort,
  showFilters,
  grouping,
  onGroupingChange,
  hideDone,
  onHideDoneChange,
  showHidePersonal,
  hidePersonal,
  onHidePersonalChange,
  options,
  to,
  project,
  onTo,
  onProject,
  taskFilters,
  onResetFilters,
}: {
  showSort: boolean;
  showFilters: boolean;
  grouping: AssignedGrouping;
  onGroupingChange: (g: AssignedGrouping) => void;
  hideDone: boolean;
  onHideDoneChange?: (v: boolean) => void;
  showHidePersonal: boolean;
  hidePersonal: boolean;
  onHidePersonalChange: (v: boolean) => void;
  options: {
    to: { id: string; name: string }[];
    projects: { id: string; name: string }[];
  };
  to: string | null;
  project: string | null;
  onTo: (v: string | null) => void;
  onProject: (v: string | null) => void;
  taskFilters: readonly { label: string; active: boolean; onToggle: () => void }[];
  onResetFilters: () => void;
}): React.ReactElement {
  const activeFilterCount = showFilters ? [to, project].filter((v) => v !== null).length : 0;
  // Бейдж на кнопке = сколько «нестандартного» включено (фильтры, показанные выполненные),
  // чтобы было видно активность, не открывая поповер. Скрытые выполненные — умолчание
  // (lib/inboxDonePreference), их не считаем. Сортировка — выбор, не «активный фильтр».
  const badgeCount =
    activeFilterCount + taskFilters.filter((filter) => filter.active).length
    + (hideDone ? 0 : 1) + (showHidePersonal && hidePersonal ? 1 : 0);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Фильтры"
          className={cn(
            'inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-lg px-2 text-ui text-muted-foreground transition-colors hover:bg-hover hover:text-foreground md:h-8 md:min-w-8',
            badgeCount > 0 && 'bg-hover text-foreground',
          )}
        >
          <Filter className="size-3.5" />
          <span className="max-[399px]:sr-only">Фильтры</span>
          {badgeCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-soft px-1 text-[10px] font-semibold tabular-nums text-primary-ink">
              {badgeCount}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        <div className="max-h-[70dvh] overflow-y-auto py-1">
          <div className="px-1 pbe-1">
            {taskFilters.map((filter) => (
              <label key={filter.label} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-hover md:min-h-8">
                <Checkbox checked={filter.active} onCheckedChange={filter.onToggle} />
                {filter.label}
              </label>
            ))}
          </div>
          {/* Скрыть выполненные — всегда (действует и на доску ниже). */}
          <div className="border-bs px-1 pbs-1">
            <HideDoneRow value={hideDone} onChange={onHideDoneChange} />
            {/* Скрыть личные — только вкладка «Другим» (личные доски коллег). */}
            {showHidePersonal && (
              <HidePersonalRow value={hidePersonal} onChange={onHidePersonalChange} />
            )}
          </div>

          {/* Сортировка верхнего личного блока — когда есть задачи (иначе вкладок нет). */}
          {showSort && (
            <div className="mbs-1 border-bs px-2 pbe-1 pbs-2">
              <div className="mbe-1.5 flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
                <ListFilter className="size-3 shrink-0" />
                Сортировка
              </div>
              <div className="flex flex-wrap gap-1">
                {ASSIGNED_GROUPINGS.map((g) => (
                  <FilterChip key={g} active={grouping === g} onClick={() => onGroupingChange(g)}>
                    {ASSIGNED_GROUPING_LABELS[g]}
                  </FilterChip>
                ))}
              </div>
            </div>
          )}

          {/* Фильтры по ответственному и проекту — только вкладка «Другим». */}
          {showFilters && (
            <>
              <div className="mbs-1 flex items-center justify-between border-bs px-3 pbe-1 pbs-2">
                <span className="text-xs font-semibold text-muted-foreground">Фильтры</span>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-2xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                  >
                    <X className="size-3" />
                    Сбросить
                  </button>
                )}
              </div>
              <InboxFilterSection
                icon={Users}
                label="Ответственный"
                options={options.to}
                value={to}
                onChange={onTo}
              />
              <InboxFilterSection
                icon={FolderKanban}
                label="Проект"
                options={options.projects}
                value={project}
                onChange={onProject}
              />
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Строка-тумблер «скрыть/показать личные» — только вкладка «Другим», где к делегированным
// задачам примешиваются личные доски коллег. Зеркалит вёрстку HideDoneRow.
function HidePersonalRow({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={() => onChange(!value)}
      aria-pressed={value}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
    >
      <InboxIcon className="size-3.5 shrink-0" />
      <span className="flex-1 text-start">Скрыть личные</span>
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-2xs font-medium',
          value ? 'bg-primary-soft text-primary-ink' : 'bg-muted text-muted-foreground',
        )}
      >
        {value ? 'скрыты' : 'видны'}
      </span>
    </button>
  );
}

// Строка-тумблер «скрыть/показать выполненные» внутри поповера «Фильтры».
function HideDoneRow({
  value,
  onChange,
}: {
  value: boolean;
  onChange?: (v: boolean) => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={() => onChange?.(!value)}
      aria-pressed={value}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
    >
      {value ? (
        <EyeOff className="size-3.5 shrink-0" />
      ) : (
        <Eye className="size-3.5 shrink-0" />
      )}
      <span className="flex-1 text-start">Скрыть выполненные</span>
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-2xs font-medium',
          value ? 'bg-primary-soft text-primary-ink' : 'bg-muted text-muted-foreground',
        )}
      >
        {value ? 'скрыты' : 'видны'}
      </span>
    </button>
  );
}

// Секция поповера фильтров: заголовок + чипы значений («Все» + опции). Активный чип — акцент.
function InboxFilterSection({
  icon: Icon,
  label,
  options,
  value,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  options: { id: string; name: string }[];
  value: string | null;
  onChange: (v: string | null) => void;
}): React.ReactElement {
  return (
    <div className="px-2 py-1.5">
      <div className="mbe-1.5 flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
        <Icon className="size-3 shrink-0" />
        {label}
      </div>
      <div className="flex flex-wrap gap-1">
        <FilterChip active={value === null} onClick={() => onChange(null)}>
          Все
        </FilterChip>
        {options.map((o) => (
          <FilterChip key={o.id} active={value === o.id} onClick={() => onChange(o.id)}>
            {o.name}
          </FilterChip>
        ))}
      </div>
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'max-w-[12rem] truncate rounded-md border px-2 py-0.5 text-xs transition-colors',
        active
          ? 'border-primary bg-primary-soft font-medium text-foreground'
          : 'border-border text-muted-foreground hover:bg-hover hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}
