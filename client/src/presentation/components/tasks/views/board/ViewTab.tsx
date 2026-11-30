import { useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { cn } from '@/lib/utils';
import { DropdownEntries, ContextEntries, type MenuEntry } from '../menuEntries';
import type { ViewIconLike, ViewTabDisplay } from './boardShared';
import { TAB_METRICS_CLASS } from './boardShared';
import { ViewIconGlyph } from './ViewIconGlyph';

// Вкладка вью (Notion-поведение):
// - клик по НЕАКТИВНОЙ — выбрать (обычная кнопка, НЕ Radix-триггер: он глушит onClick);
// - клик по АКТИВНОЙ — открыть меню (переключать её не нужно, поэтому триггер безопасен);
// - ПРАВАЯ кнопка по любой пользовательской вкладке — то же меню (ContextMenu);
// - «Переименовать» — попап с инпутом прямо у вкладки.
// У дефолтной «Доски» меню нет (она не хранится в БД).
export function ViewTab({
  icon,
  name,
  display,
  active,
  onSelect,
  menu,
  renameOpen = false,
  onRenameClose,
  onRenameSubmit,
}: {
  icon: ViewIconLike;
  name: string;
  display: ViewTabDisplay;
  active: boolean;
  onSelect: () => void;
  menu?: MenuEntry[];
  renameOpen?: boolean;
  onRenameClose?: () => void;
  onRenameSubmit?: (name: string) => void;
}): React.ReactElement {
  const tabA11y = {
    role: 'tab' as const,
    'aria-selected': active,
    tabIndex: active ? 0 : -1,
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>): void => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = Array.from(
        event.currentTarget
          .closest('[role="tablist"]')
          ?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
      );
      if (tabs.length === 0) return;
      const current = tabs.indexOf(event.currentTarget);
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      event.preventDefault();
      tabs[next]?.focus();
      tabs[next]?.click();
    },
  };
  // Геометрия — общая с линейкой переполнения (TAB_METRICS_CLASS, там же метрика
  // из MEASURED.md §5a). Здесь ТОЛЬКО состояния, и ни одно не имеет права менять ширину:
  // иначе вкладка разойдётся со своей репликой в линейке и расчёт «ещё N…» поедет.
  // Активная — овальная пилюля с лёгкой заливкой (§5a: rgba(42,28,0,0.07)). Это токен
  // --active (rgba(55,53,47,0.08) — тот же тёплый чернильный тинт), а не литерал: у него
  // уже выведен тёмный аналог (белый 8%, сопоставимая заметность на графите).
  // Подчёркивания больше нет — его дал ошибочный первый замер.
  const tabClass = cn(
    TAB_METRICS_CLASS,
    'transition-colors duration-150 motion-reduce:transition-none',
    // Ховер и открытое меню на активной — ступень плотнее заливки: у --active более
    // плотной ступени нет, а по активной вкладке кликают ради меню, и когда курсор
    // уходит в раскрытое меню, вкладка не должна «гаснуть» до обычного состояния.
    active
      ? 'bg-active text-foreground hover:bg-foreground/[0.12] data-[state=open]:bg-foreground/[0.12]'
      : 'text-muted-foreground hover:bg-hover hover:text-foreground data-[state=open]:bg-hover',
  );
  const inner = (
    <>
      {display !== 'text' && <ViewIconGlyph icon={icon} className="size-3.5 shrink-0" />}
      {display !== 'icon' && <span className="max-w-[9rem] truncate">{name}</span>}
    </>
  );

  // ВАЖНО: ContextMenuTrigger asChild должен оборачивать САМУ кнопку (DOM-узел), а не
  // DropdownMenu Root — Root не рендерит элемент, и onContextMenu-пропсы теряются.
  let tab: React.ReactElement;
  if (menu) {
    const btn = (
      <ContextMenuTrigger asChild>
        {active ? (
          <button type="button" aria-label={`Меню отображения «${name}»`} title={name} className={tabClass} {...tabA11y}>
            {inner}
          </button>
        ) : (
          <button type="button" onClick={onSelect} className={tabClass} {...tabA11y}>
            {inner}
          </button>
        )}
      </ContextMenuTrigger>
    );
    tab = (
      <ContextMenu>
        {active ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>{btn}</DropdownMenuTrigger>
            {/* onCloseAutoFocus preventDefault: возврат фокуса на вкладку закрывал бы
                rename-попап (focus-outside dismiss). */}
            <DropdownMenuContent
              align="start"
              className="min-w-[13rem]"
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <DropdownEntries entries={menu} />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          btn
        )}
        <ContextMenuContent
          className="min-w-[13rem]"
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <ContextEntries entries={menu} />
        </ContextMenuContent>
      </ContextMenu>
    );
  } else {
    tab = (
      <button type="button" onClick={onSelect} className={tabClass} {...tabA11y}>
        {inner}
      </button>
    );
  }

  if (!onRenameSubmit) return tab;
  // Rename-попап — ручной (НЕ Radix Popover): закрывающиеся Dropdown/ContextMenu своими
  // dismiss-слоями мгновенно убивали Radix-попап, открытый из их пункта меню.
  return (
    <span className="relative inline-flex shrink-0">
      {tab}
      {renameOpen && (
        <TabRenamePopup
          initial={name}
          onSubmit={onRenameSubmit}
          onClose={() => onRenameClose?.()}
        />
      )}
    </span>
  );
}

// Ручной попап переименования у вкладки: outside-click закрывает (с задержкой подписки,
// чтобы не поймать клик, открывший попап).
function TabRenamePopup({
  initial,
  onSubmit,
  onClose,
}: {
  initial: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}): React.ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: PointerEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const t = window.setTimeout(() => document.addEventListener('pointerdown', onDown), 250);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="absolute start-0 inset-bs-full z-50 mbs-1 w-64 rounded-lg bg-popover p-1.5 shadow-menu duration-150 animate-in fade-in motion-safe:zoom-in-95"
    >
      <TabRenameInput initial={initial} onSubmit={onSubmit} onClose={onClose} />
    </div>
  );
}

// Инпут переименования в попапе у вкладки (Notion Rename): Enter — сохранить, Esc — закрыть.
function TabRenameInput({
  initial,
  onSubmit,
  onClose,
}: {
  initial: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}): React.ReactElement {
  const [value, setValue] = useState(initial);
  const submit = (): void => {
    const trimmed = value.trim();
    if (trimmed && trimmed !== initial) onSubmit(trimmed);
    else onClose();
  };
  return (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
      maxLength={64}
      aria-label="Название отображения"
      className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-foreground/30"
    />
  );
}
