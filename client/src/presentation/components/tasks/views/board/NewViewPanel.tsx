import { useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  BOARD_VIEW_LAYOUT_TYPES,
  BOARD_VIEW_TYPE_LABELS,
  type BoardView,
  type BoardViewType,
} from '@/domain/project/BoardView';
import {
  VIEW_GROUPING_LABELS,
  groupingLabel,
  type StandardGrouping,
  type PerViewState,
  type TableViewState,
  type ViewGrouping,
  type ViewLayoutState,
} from '../viewShared';
import { VIEW_TYPE_ICONS } from './boardShared';
import { LayoutOptions, PanelCloseButton, ToggleRow } from './SidePanel';
import { ViewIconGlyph } from './ViewIconGlyph';

// Панель «Новое отображение» (Notion New view): сразу после создания вью — иконка типа + имя
// (autoFocus), сетка типов (клик меняет тип на лету), настройки ПОД ВЫБРАННЫЙ ТИП
// (Notion: у Table/Board/Calendar разные), «Источник», «Готово» → полные настройки.
// Набор эмодзи для пикера иконки вью (Notion Icon → Filter/Remove + сетка).
const VIEW_EMOJIS =
  '📋 📌 📊 📈 📅 🗓️ ✅ 📝 🗂️ 📁 🎯 🚀 🔥 ⚡ ⭐ 💡 🧩 🛠️ 🔧 🐛 🧪 🧭 🏷️ 📦 💼 🗃️ 🧱 🖥️ 📱 🌐 🔒 🔑 💬 👥 🕒 ⏳ 🏁 🎨 📣 💰'.split(' ');

export function NewViewPanel({
  view,
  projectName,
  state,
  onTableState,
  onGrouping,
  onCalendarMode,
  onLayout,
  onIcon,
  onClose,
  onRename,
  onType,
  onDone,
}: {
  view: BoardView;
  projectName?: string;
  state: PerViewState;
  onTableState: (patch: Partial<TableViewState>) => void;
  onGrouping: (g: ViewGrouping | null) => void;
  onCalendarMode: (m: 'month' | 'week') => void;
  onLayout: (patch: Partial<ViewLayoutState>) => void;
  onIcon: (icon: string | null) => void;
  onClose: () => void;
  onRename: (name: string) => void;
  onType: (type: BoardViewType) => void;
  onDone: () => void;
}): React.ReactElement {
  const [name, setName] = useState(view.name);
  useEffect(() => {
    setName(view.name);
    // Имя сбрасываем только при переходе на другую вью.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.id]);
  const commitName = (): void => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== view.name) onRename(trimmed);
  };
  return (
    <div className="flex flex-col">
      <div className="pf-panel-sticky-header sticky inset-bs-0 z-10 flex shrink-0 items-center justify-between border-be bg-card px-3 py-2.5">
        <p className="text-sm font-semibold">Новое отображение</p>
        <PanelCloseButton label="Закрыть" onClick={onClose} />
      </div>
      {/* Имя с иконкой слева — как в Notion; клик по квадратику открывает пикер
          эмодзи-иконки вью (Icon → Remove). */}
      <div className="flex items-center gap-1.5 px-3 pbe-1">
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Иконка отображения"
              title="Иконка отображения"
              className="grid size-8 shrink-0 place-items-center rounded-md border text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
            >
              <ViewIconGlyph
                icon={state.icon ?? VIEW_TYPE_ICONS[view.type]}
                className="size-4 text-base"
              />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-2">
            <div className="flex items-center justify-between pbe-1.5">
              <p className="text-xs font-medium text-muted-foreground">Иконка</p>
              {state.icon && (
                <button
                  type="button"
                  onClick={() => onIcon(null)}
                  className="rounded px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                >
                  Убрать
                </button>
              )}
            </div>
            <div className="grid grid-cols-8 gap-0.5">
              {VIEW_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => onIcon(e)}
                  className={cn(
                    'grid size-7 place-items-center rounded text-base transition-colors hover:bg-hover',
                    state.icon === e && 'bg-primary-soft ring-1 ring-primary/50',
                  )}
                >
                  {e}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitName();
          }}
          placeholder="Имя вью"
          aria-label="Имя вью"
          className="h-8 w-full rounded-md border bg-background px-2 text-sm outline-none ring-primary/30 focus:ring-2"
        />
      </div>
      <div className="grid grid-cols-3 gap-1.5 p-3 pbs-2">
        {BOARD_VIEW_LAYOUT_TYPES.map((t) => {
          const Icon = VIEW_TYPE_ICONS[t];
          const selected = view.type === t;
          return (
            <button
              key={t}
              type="button"
              onClick={() => {
                if (!selected) onType(t);
              }}
              className={cn(
                'flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-xs transition-colors',
                selected
                  ? 'border-primary bg-primary-soft text-primary-ink'
                  : 'text-muted-foreground hover:bg-hover hover:text-foreground',
              )}
            >
              <Icon className="size-5" />
              {BOARD_VIEW_TYPE_LABELS[t]}
            </button>
          );
        })}
      </div>
      <LayoutOptions type={view.type} layout={state.layout} onChange={onLayout} />
      {/* Настройки выбранного типа (Notion: per-layout options). */}
      <div className="border-bs px-1.5 py-1.5">
        {view.type === 'table' && (
          <>
            <ToggleRow
              label="Переносить текст"
              checked={state.table.wrapTitle}
              onChange={(v) => onTableState({ wrapTitle: v })}
            />
            <ToggleRow
              label="Закрепить название"
              checked={state.table.freezeTitle}
              onChange={(v) => onTableState({ freezeTitle: v })}
            />
          </>
        )}
        {(view.type === 'table' || view.type === 'list') && (
          <div className="flex items-center justify-between rounded-md px-1.5 py-1.5 text-sm">
            Группировка
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-sm text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                >
                  {state.grouping ? groupingLabel(state.grouping) : 'Нет'}
                  <ChevronRight className="size-3.5 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[10rem]">
                <DropdownMenuItem onClick={() => onGrouping(null)}>Нет</DropdownMenuItem>
                {(Object.keys(VIEW_GROUPING_LABELS) as StandardGrouping[]).map((g) => (
                  <DropdownMenuItem key={g} className="gap-2" onClick={() => onGrouping(g)}>
                    {VIEW_GROUPING_LABELS[g]}
                    {state.grouping === g && <Check className="ms-auto size-3.5 text-primary" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        {(view.type === 'calendar' || view.type === 'timeline') && (
          <div className="flex items-center justify-between rounded-md px-1.5 py-1.5 text-sm">
            Режим
            <div className="inline-flex overflow-clip rounded-md border">
              {(
                [
                  ['month', 'Месяц'],
                  ['week', 'Неделя'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onCalendarMode(m)}
                  className={cn(
                    'px-2 py-0.5 text-xs transition-colors',
                    state.calendarMode === m
                      ? 'bg-active font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-hover',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {view.type === 'kanban' && (
          <p className="px-1.5 py-1.5 text-xs text-muted-foreground">
            Канбан группируется по статусам доски.
          </p>
        )}
      </div>
      {/* Источник данных (Notion Source) — задачи этого проекта. */}
      <div className="border-bs px-1.5 py-1.5">
        <div className="flex items-center justify-between rounded-md px-1.5 py-1.5 text-sm">
          <span className="text-muted-foreground">Источник</span>
          <span className="max-w-[10rem] truncate">{projectName ?? 'Проект'}</span>
        </div>
      </div>
      <div className="px-3 pbe-3 pbs-1">
        <Button className="w-full" onClick={onDone}>
          Готово
        </Button>
      </div>
    </div>
  );
}
