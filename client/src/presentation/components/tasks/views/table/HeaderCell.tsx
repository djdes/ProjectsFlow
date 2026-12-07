import { useState } from 'react';
import { ArrowDown, ArrowUp, EyeOff, FileText, ListFilter } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { type ViewSort, type ViewSortKey } from '../viewShared';
import { DropdownEntries, type MenuEntry } from '../menuEntries';

// Заголовок колонки: клик — меню (сортировка ↑↓, скрыть свойство). Стрелка в заголовке
// показывает активную сортировку по этой колонке.
export function HeaderCell({
  label,
  iconNode,
  ariaColIndex,
  sortKey,
  sort,
  onSortChange,
  onHide,
  filterEntries,
  extraEntries,
  onResizeStart,
  onResizeBy,
  first = false,
  frozen = false,
  colKey,
  dropSide = null,
  onColDragStart,
  consumeColDragged,
}: {
  label: string;
  iconNode: React.ReactNode;
  ariaColIndex: number;
  sortKey: ViewSortKey | null;
  sort: ViewSort | null;
  onSortChange: (s: ViewSort | null) => void;
  onHide?: () => void;
  filterEntries?: MenuEntry[];
  extraEntries?: MenuEntry[];
  onResizeStart?: (e: React.MouseEvent) => void;
  onResizeBy?: (delta: number) => void;
  first?: boolean;
  frozen?: boolean;
  // Drag-перестановка колонки (Notion): pointerdown стартует трекинг у родителя,
  // клик без движения открывает меню (consumeColDragged гасит клик после drag'а).
  colKey?: string;
  dropSide?: 'left' | 'right' | null;
  onColDragStart?: (e: React.PointerEvent) => void;
  consumeColDragged?: () => boolean;
}): React.ReactElement {
  const sorted = sortKey !== null && sort?.key === sortKey ? sort.dir : null;
  const entries: MenuEntry[] = [
    ...(filterEntries
      ? ([
          { kind: 'sub', label: 'Фильтр', icon: ListFilter, items: filterEntries },
          { kind: 'separator' },
        ] as MenuEntry[])
      : []),
    ...(sortKey !== null
      ? ([
          {
            kind: 'item',
            label: 'По возрастанию',
            icon: ArrowUp,
            checked: sorted === 'asc',
            onSelect: () => onSortChange({ key: sortKey, dir: 'asc' }),
          },
          {
            kind: 'item',
            label: 'По убыванию',
            icon: ArrowDown,
            checked: sorted === 'desc',
            onSelect: () => onSortChange({ key: sortKey, dir: 'desc' }),
          },
          ...(sorted !== null
            ? ([
                {
                  kind: 'item',
                  label: 'Убрать сортировку',
                  muted: true,
                  onSelect: () => onSortChange(null),
                },
              ] as MenuEntry[])
            : []),
        ] as MenuEntry[])
      : []),
    ...(extraEntries ?? []),
    ...(onHide
      ? ([
          ...(sortKey !== null ? ([{ kind: 'separator' }] as MenuEntry[]) : []),
          { kind: 'item', label: 'Скрыть в отображении', icon: EyeOff, onSelect: onHide },
        ] as MenuEntry[])
      : []),
  ];
  // ПКМ по заголовку открывает то же меню колонки, что и клик (Notion).
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div
      role="columnheader"
      aria-colindex={ariaColIndex}
      aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : sortKey ? 'none' : undefined}
      data-colkey={colKey}
      className={cn(
        'relative flex h-9 min-w-0 border-be bg-background',
        !first && 'border-s',
        // «Закрепить колонку» (Notion Freeze): липнет при горизонтальном скролле.
        frozen && 'sticky start-[var(--pf-table-gutter)] z-20 border-e bg-background',
        // Индикатор вставки при drag-переносе колонки.
        dropSide === 'left' && 'shadow-[inset_2px_0_0_oklch(var(--primary))]',
        dropSide === 'right' && 'shadow-[inset_-2px_0_0_oklch(var(--primary))]',
      )}
    >
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuOpen(true);
            }}
            // Drag колонки: pointerdown гасит Radix-открытие на pointerdown,
            // меню открывает click (если drag'а не было).
            onPointerDown={
              onColDragStart
                ? (e) => {
                    if (e.button !== 0) return;
                    onColDragStart(e);
                    e.preventDefault();
                  }
                : undefined
            }
            onClick={
              onColDragStart
                ? () => {
                    if (consumeColDragged?.()) return;
                    setMenuOpen(true);
                  }
                : undefined
            }
            className="flex h-9 min-w-0 flex-1 items-center gap-2 px-2 text-start transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {iconNode}
            <span className="truncate">{label}</span>
            {sorted === 'asc' && <ArrowUp className="size-3 shrink-0" />}
            {sorted === 'desc' && <ArrowDown className="size-3 shrink-0" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-[11rem]">
          <DropdownEntries entries={entries} />
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Ручка resize на правой кромке (Notion): drag меняет ширину колонки. */}
      {onResizeStart && (
        // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- ручка ширины колонки — фокусируемый window-splitter (ARIA 1.2, интерактивный)
        <div
          role="separator"
          // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- ручка ширины колонки — фокусируемый window-splitter (ARIA 1.2, интерактивный)
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={`Изменить ширину колонки ${label}`}
          onMouseDown={onResizeStart}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            onResizeBy?.(e.key === 'ArrowLeft' ? -16 : 16);
          }}
          className="absolute -end-1 inset-bs-0 z-10 h-full w-2 cursor-col-resize rounded transition-colors hover:bg-primary/40 focus-visible:bg-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        />
      )}
    </div>
  );
}

// Inline-строка вставки новой задачи над/под конкретной строкой (Notion «+»):
// Enter — создать, Esc/пустой blur — убрать.
export function InsertRow({
  gridStyle,
  indent = 0,
  onSubmit,
  onCancel,
}: {
  gridStyle: React.CSSProperties;
  indent?: number;
  onSubmit: (title: string) => void;
  onCancel: () => void;
}): React.ReactElement {
  const [value, setValue] = useState('');
  return (
    <div role="row" style={gridStyle} className="grid min-h-9 border-be bg-accent/30">
      {/* Gutter без фона строки вставки. */}
      <div className="bg-background" aria-hidden />
      <div
        role="gridcell"
        className="flex min-h-9 items-center gap-2 px-2 py-1"
        style={indent > 0 ? { paddingLeft: 16 + indent } : undefined}
      >
        <FileText className="size-4 shrink-0 text-muted-foreground/40" />
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onSubmit(value);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
          onBlur={() => (value.trim() ? onSubmit(value) : onCancel())}
          placeholder="Название задачи…"
          aria-label="Название новой задачи"
          className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-muted-foreground/50"
        />
      </div>
    </div>
  );
}
