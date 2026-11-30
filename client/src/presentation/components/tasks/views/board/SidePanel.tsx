import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { useMobileSheet } from '@/components/ui/mobile-sheet';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { type BoardViewType } from '@/domain/project/BoardView';
import { type ViewLayoutState } from '../viewShared';

// Панель настроек (Notion View settings): отдельный правый rail со своим скроллом.
// Она сужает только тело активного view и не блокирует main/table scroll.
export function BoardSidePanel({
  onClose,
  children,
}: {
  onClose: () => void;
  children: React.ReactNode;
}): React.ReactElement | null {
  const mobile = useMobileSheet();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panelScrolled, setPanelScrolled] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null),
  );
  // Desktop-позиция: под строкой вкладок; на tablet/mobile CSS разворачивает панель на весь экран.
  const [pos, setPos] = useState<{ top: number } | null>(null);
  useEffect(() => {
    const tabs = document.getElementById('pf-views-tabs-row');
    const r = tabs?.getBoundingClientRect();
    if (r) setPos({ top: Math.round(r.bottom + 6) });
    else setPos({ top: 100 });
    return undefined;
  }, []);
  // Escape закрывает верхний слой; на tablet/mobile Tab остаётся внутри полноэкранной панели.
  useEffect(() => {
    const trigger = triggerRef.current;
    if (mobile) return;
    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      const firstControl =
        panel?.querySelector<HTMLElement>('[autofocus]') ??
        panel?.querySelector<HTMLElement>(
          'input[required]:not([disabled]), textarea[required]:not([disabled]), select[required]:not([disabled])',
        ) ??
        panel?.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])',
        );
      firstControl?.focus({ preventScroll: true });
    }, 240);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || window.innerWidth >= 1024) return;
      const focusable = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((node) => node.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      requestAnimationFrame(() => trigger?.isConnected && trigger.focus());
    };
  }, [onClose, mobile]);
  if (mobile) return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent showClose={false} className="flex h-[88dvh] flex-col overflow-hidden p-0" onCloseAutoFocus={(event) => { event.preventDefault(); triggerRef.current?.focus(); }}>
        <SheetTitle className="sr-only">Настройки отображения</SheetTitle>
        <SheetDescription className="sr-only">Вид, группировка и фильтры задач</SheetDescription>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </SheetContent>
    </Sheet>
  );
  if (typeof document === 'undefined' || !pos) return null;
  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Настройки отображения"
      data-pf-panel-scrolled={panelScrolled ? 'true' : 'false'}
      onScroll={(event) => setPanelScrolled(event.currentTarget.scrollTop > 8)}
      style={{
        top: pos.top,
        maxHeight: `calc(100dvh - ${pos.top + 12}px)`,
        transitionDuration: '240ms',
        transitionTimingFunction: 'cubic-bezier(.2,.8,.2,1)',
      }}
      className={cn(
        'fixed inset-x-3 inset-be-3 z-[60] flex flex-col overflow-y-auto overscroll-contain rounded-xl border bg-popover pbe-[env(safe-area-inset-bottom,0px)] shadow-menu',
        'max-lg:!inset-0 max-lg:!inset-bs-0 max-lg:!max-h-none max-lg:rounded-none',
        'animate-in fade-in motion-safe:slide-in-from-right-3 motion-reduce:animate-none',
        'lg:sticky lg:inset-auto lg:z-30 lg:w-[386px] lg:shrink-0 lg:rounded-none lg:border-y-0 lg:border-e-0 lg:shadow-none',
        'motion-reduce:transition-none',
      )}
    >
      {children}
    </div>
  );
}

export function PanelCloseButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}): React.ReactElement {
  return (
    <TooltipProvider delayDuration={550}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            onClick={onClick}
            className="grid size-10 place-items-center rounded-[10px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// Строка-настройка с тумблером (Notion Show page icon / Wrap all content и т.п.).
export function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}): React.ReactElement {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-md px-1.5 py-1.5 text-sm transition-colors hover:bg-hover">
      {label}
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function SelectRow<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}): React.ReactElement {
  return (
    <label className="flex items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-sm transition-colors hover:bg-hover">
      <span>{label}</span>
      <select
        value={String(value)}
        onChange={(event) => {
          const option = options.find((item) => String(item.value) === event.target.value);
          if (option) onChange(option.value);
        }}
        className="max-w-[11rem] rounded-md bg-transparent px-1.5 py-1 text-end text-sm text-muted-foreground outline-none focus:bg-hover"
      >
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function LayoutOptions({
  type,
  layout,
  onChange,
}: {
  type: BoardViewType;
  layout: ViewLayoutState;
  onChange: (patch: Partial<ViewLayoutState>) => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col border-bs px-1.5 py-1.5">
      <ToggleRow
        label="Показывать иконку страницы"
        checked={layout.showPageIcon}
        onChange={(showPageIcon) => onChange({ showPageIcon })}
      />
      {type === 'table' && (
        <>
          <ToggleRow
            label="Вертикальные линии"
            checked={layout.showVerticalLines}
            onChange={(showVerticalLines) => onChange({ showVerticalLines })}
          />
          <ToggleRow
            label="Переносить всё содержимое"
            checked={layout.wrapAll}
            onChange={(wrapAll) => onChange({ wrapAll })}
          />
        </>
      )}
      {type === 'kanban' && (
        <>
          <ToggleRow
            label="Раскрашивать колонки"
            checked={layout.colorColumns}
            onChange={(colorColumns) => onChange({ colorColumns })}
          />
          <ToggleRow
            label="Переносить всё содержимое"
            checked={layout.wrapAll}
            onChange={(wrapAll) => onChange({ wrapAll })}
          />
        </>
      )}
      {type === 'calendar' && (
        <>
          <ToggleRow
            label="Переносить названия"
            checked={layout.wrapPageTitles}
            onChange={(wrapPageTitles) => onChange({ wrapPageTitles })}
          />
          <ToggleRow
            label="Показывать выходные"
            checked={layout.showWeekends}
            onChange={(showWeekends) => onChange({ showWeekends })}
          />
        </>
      )}
      {type === 'kanban' && (
        <>
          <SelectRow
            label="Размер карточки"
            value={layout.cardSize}
            options={[
              { value: 'small', label: 'Маленький' },
              { value: 'medium', label: 'Средний' },
              { value: 'large', label: 'Большой' },
            ]}
            onChange={(cardSize) => onChange({ cardSize })}
          />
          <SelectRow
            label="Макет карточки"
            value={layout.cardLayout}
            options={[
              { value: 'compact', label: 'Компактный' },
              { value: 'list', label: 'Список' },
            ]}
            onChange={(cardLayout) => onChange({ cardLayout })}
          />
        </>
      )}
      <SelectRow
        label="Открывать страницы"
        value={layout.openPagesIn}
        options={[
          { value: 'side', label: 'Сбоку' },
          { value: 'center', label: 'По центру' },
          { value: 'full', label: 'На всю страницу' },
        ]}
        onChange={(openPagesIn) => onChange({ openPagesIn })}
      />
    </div>
  );
}
