import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// Состояние выделения одной колонки блока: сколько её задач в выборе и как выбрать/снять
// всю колонку. Колонки блока разные (временной бакет / группа сортировки), а шапка у них
// в режиме выделения одинаковая — см. ColumnSelectionControls.
export type ColumnSelection = {
  // Сколько задач ЭТОЙ колонки сейчас в выборе.
  readonly count: number;
  // Выделяемые задачи колонки (без прав — не в счёт): их и получают «Все»/«Очистить».
  readonly ids: readonly string[];
};

// «Выбрано N» + «Все» / «Очистить» в шапке колонки блока (зеркало шапки KanbanColumn на
// доске проекта). Кнопки действуют только по своей колонке.
export function ColumnSelectionControls({
  selection,
  onAll,
  onNone,
}: {
  selection: ColumnSelection;
  onAll: (ids: readonly string[]) => void;
  onNone: (ids: readonly string[]) => void;
}): React.ReactElement {
  return (
    <span className="ms-auto flex shrink-0 items-center gap-0.5">
      <span className="tabular-nums text-2xs text-muted-foreground">
        Выбрано {selection.count}
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-2xs max-sm:h-9"
        disabled={selection.ids.length === 0}
        onClick={() => onAll(selection.ids)}
      >
        Все
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-2xs max-sm:h-9"
        disabled={selection.count === 0}
        onClick={() => onNone(selection.ids)}
      >
        Очистить
      </Button>
    </span>
  );
}

// Шапка колонки: метка, счётчик (или «Выбрано N · Все · Очистить» в режиме выделения) и
// действия колонки справа.
export function ColumnHead({
  tag,
  count,
  selection = null,
  onSelectAll,
  onSelectNone,
  children,
}: {
  tag: React.ReactNode;
  count: number;
  selection?: ColumnSelection | null;
  onSelectAll?: (ids: readonly string[]) => void;
  onSelectNone?: (ids: readonly string[]) => void;
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex h-7 shrink-0 items-center gap-1.5 px-[3px] text-ui">
      <span className="flex min-w-0 items-center">{tag}</span>
      {selection && onSelectAll && onSelectNone ? (
        <ColumnSelectionControls selection={selection} onAll={onSelectAll} onNone={onSelectNone} />
      ) : (
        <>
          <span className="shrink-0 tabular-nums text-muted-foreground">{count}</span>
          <span className="ms-auto flex shrink-0 items-center gap-0.5">{children}</span>
        </>
      )}
    </div>
  );
}

// Свёрнутая колонка: вертикальное имя и число; клик разворачивает. Бросать карточку можно и
// на свёрнутую — droppable живёт на обёртке (GroupDropColumn).
export function CollapsedColumnButton({
  label,
  count,
  toneClass,
  onExpand,
}: {
  label: string;
  count: number;
  toneClass: string;
  onExpand: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label={`Развернуть «${label}»`}
      title={label}
      className="flex w-full flex-1 flex-col items-center gap-2 rounded-xl py-2.5 text-meta font-semibold transition-colors hover:bg-hover"
    >
      <span aria-hidden className={cn('size-2 shrink-0 rounded-[3px] bg-tone', toneClass)} />
      <span className="max-h-48 overflow-hidden [writing-mode:vertical-rl]">{label}</span>
      <span className="tabular-nums text-muted-foreground">{count}</span>
    </button>
  );
}
