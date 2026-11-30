import { cn } from '@/lib/utils';
import { RollingNumber } from '@/presentation/components/motion/RollingNumber';
import type { AssigneeTab } from './inboxStorage';

// Чипы ленты «кто» («Мои / Все» и люди): одна высота и одно скругление, выбранный —
// инвертированный (тёмный на светлой теме, светлый на тёмной), чтобы «чьи задачи сейчас
// на экране» читалось с первого взгляда и не путалось с чипами срока (те — про фильтр).
export const SCOPE_CHIP_CLASS =
  'inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-ui transition-colors md:h-7 md:px-2.5 md:text-meta';
export const SCOPE_CHIP_ON_CLASS = 'border-foreground bg-foreground font-semibold text-background';
// Телефон: невыбранный чип — мягкая подложка без рамки (как чипы сроков и переключатель
// разделов ниже): шапка из четырёх рядов рамок читалась как стена одинаковых коробок.
const SCOPE_CHIP_OFF_CLASS =
  'border-border font-medium text-muted-foreground hover:bg-hover hover:text-foreground active:bg-active max-md:border-transparent max-md:bg-panel';

// Чьи задачи: «Мои» / «Все» — два чипа в начале ленты «кто», в одном ряду с людьми и
// той же формы. Выбранный — инвертированный (SCOPE_CHIP_ON_CLASS).
export function AssigneeTabs({
  tab,
  onChange,
  toMeCount,
  byMeCount,
  compact = false,
  memberBoard = false,
  className,
}: {
  className?: string;
  /** null — открыт человек (доска сотрудника или фильтр «кому»): ни одна вкладка не выбрана. */
  tab: AssigneeTab | null;
  onChange: (t: AssigneeTab) => void;
  toMeCount: number;
  byMeCount: number;
  /** Телефон: плитки как аватары людей (число в квадрате, подпись под ним). */
  compact?: boolean;
  /** Открыта доска сотрудника (руководитель): «Мои» — возврат к своим входящим. */
  memberBoard?: boolean;
}): React.ReactElement {
  return (
    // Без role=tablist/tab: полный ARIA-паттерн табов требует roving tabindex и
    // стрелочной навигации — вместо ложной семантики честные toggle-кнопки (aria-pressed).
    <div
      role="group"
      aria-label="Чьи задачи"
      className={cn('flex min-w-0 gap-1.5', compact ? 'items-start gap-0.5' : 'items-center', className)}
    >
      {compact ? (
        <>
          {/* Открыта доска сотрудника — «Мои» и есть возврат к своим входящим. */}
          <ScopeTile
            active={tab === 'toMe'}
            label="Мои"
            count={toMeCount}
            onClick={() => onChange('toMe')}
            ariaLabel={memberBoard ? 'Вернуться к своим входящим' : undefined}
          />
          <ScopeTile active={tab === 'byMe'} label="Все" count={byMeCount} onClick={() => onChange('byMe')} />
        </>
      ) : (
        <>
          <TabButton active={tab === 'toMe'} label="Мои" count={toMeCount} onClick={() => onChange('toMe')} />
          <TabButton active={tab === 'byMe'} label="Все" count={byMeCount} onClick={() => onChange('byMe')} />
        </>
      )}
    </div>
  );
}

// Плитка «Мои / Все» на телефоне — вкладка-папка (.pf-folder-tab) той же геометрии, что
// аватар человека в ленте (UserCube compact): квадрат 44px со скруглением 28% и подпись под
// ним. Выбранная вкладка заливается цветом папки и перетекает в серую панель под лентой,
// квадрат на ней — белый.
const formatScopeCount = (n: number): string => (n > 999 ? '999+' : String(n));

function ScopeTile({
  active,
  label,
  count,
  onClick,
  ariaLabel,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
  ariaLabel?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={ariaLabel ?? `${label}: ${count}`}
      onClick={onClick}
      data-active={active || undefined}
      className="pf-folder-tab flex w-[3.75rem] shrink-0 flex-col items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span
        data-pf-who-tile
        className={cn(
          'grid size-11 place-items-center rounded-[28%] text-ui font-semibold tabular-nums transition-[background-color,box-shadow] duration-150',
          active
            ? 'bg-card text-foreground shadow-[0_1px_2px_oklch(16.84%_0_none/0.08)] dark:bg-raised dark:shadow-none'
            : 'bg-panel text-foreground active:bg-active',
        )}
      >
        <RollingNumber value={count} format={formatScopeCount} />
      </span>
      <span className={cn('max-w-full truncate text-2xs leading-tight', active ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
        {label}
      </span>
    </button>
  );
}

function TabButton({
  active,
  label,
  count,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(SCOPE_CHIP_CLASS, active ? SCOPE_CHIP_ON_CLASS : SCOPE_CHIP_OFF_CLASS)}
    >
      <span className="truncate">{label}</span>
      <span className={cn('shrink-0 font-medium tabular-nums', active ? 'opacity-70' : 'text-muted-foreground')}>{count}</span>
    </button>
  );
}
