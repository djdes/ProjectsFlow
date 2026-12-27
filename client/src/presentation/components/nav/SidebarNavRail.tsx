import { cloneElement, isValidElement, useState } from 'react';
import { cn } from '@/lib/utils';
import { useMotion } from '@/presentation/components/motion/MotionProvider';

// Тип кнопки рейла:
// - 'tab' — вкладка-переключатель (Главная / Чат): активная остаётся «нажатой» и ОДНА
//   показывает подпись. Клик выбирает вкладку.
// - 'action' — кнопка действия (Задача / Входящие / Поиск): без persistent-active,
//   клик выполняет onAction, подписи нет никогда.
export type RailItem = {
  readonly key: string;
  readonly label: string;
  // Keep the workspace name compact while preserving its full accessible label.
  readonly shortLabel?: boolean;
  readonly icon: React.ReactNode;
  readonly badge?: number | React.ReactNode;
  readonly variant?: 'tab' | 'action';
  readonly active?: boolean;
  // Только для variant: 'action' — обработчик клика-действия.
  readonly onAction?: () => void;
  // Иконка — «живая» AnimatedXxx (принимает active). false — обычная lucide-иконка: ей
  // active не передаём, иначе React пишет его атрибутом в <svg> и ругается в консоли.
  readonly animatedIcon?: boolean;
};

// Навигационный рейл 1:1 с Notion (замер через CDP, см. reference/notion-project-page/
// MEASURED.md §5): слева вкладки-переключатели, справа кнопки-действия. Подпись есть
// ТОЛЬКО у активной вкладки — она раскрывается в пилюлю (h=32, radius 9999px, фон --active),
// остальные остаются кругами 32×32. Иконки (AnimatedXxx) оживают на hover/active.
export function SidebarNavRail({
  items,
  activeIndex,
  onSelect,
  compact = false,
}: {
  readonly items: readonly RailItem[];
  readonly activeIndex: number;
  // Вызывается при клике по вкладке (variant: 'tab'); index — позиция в исходном массиве.
  readonly onSelect: (index: number) => void;
  // Узкая панель: подписи не показываем даже активной вкладке — только круглые иконки.
  readonly compact?: boolean;
}): React.ReactElement {
  const { animations } = useMotion();
  const [hovered, setHovered] = useState<number | null>(null);

  const renderIcon = (item: RailItem, idx: number, forceActive: boolean): React.ReactNode => {
    const live = forceActive || idx === hovered;
    return item.animatedIcon !== false && isValidElement(item.icon)
      ? cloneElement(item.icon as React.ReactElement<{ active?: boolean }>, { active: live })
      : item.icon;
  };

  const renderBadge = (item: RailItem): React.ReactNode => {
    if (typeof item.badge === 'number') {
      return item.badge > 0 ? (
        <span
          data-pf-rail-badge
          className="absolute -end-1.5 -inset-bs-1 inline-flex tabular-nums min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-medium leading-[14px] text-primary-foreground"
        >
          {item.badge > 99 ? '99+' : item.badge}
        </span>
      ) : null;
    }
    return item.badge ?? null;
  };

  // Кнопки разведены по двум группам, но индекс остаётся ИСХОДНЫМ: вызывающий мапит
  // onSelect(index) на свой RAIL_ORDER, поэтому позиция в массиве — часть контракта.
  const entries = items.map((item, index) => ({ item, index }));

  const renderButton = ({ item, index }: { item: RailItem; index: number }): React.ReactElement => {
    const isTab = item.variant !== 'action';
    const active = item.active ?? (isTab && index === activeIndex);
    const showLabel = isTab && active && !compact;
    const hasNumericBadge = typeof item.badge === 'number' && item.badge > 0;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => (isTab ? onSelect(index) : item.onAction?.())}
        onMouseEnter={() => setHovered(index)}
        onMouseLeave={() => setHovered((h) => (h === index ? null : h))}
        onFocus={() => setHovered(index)}
        onBlur={() => setHovered((h) => (h === index ? null : h))}
        aria-label={item.label}
        // Подписи на кнопке может не быть вовсе — нативная подсказка оставляет её мыши.
        title={showLabel && !item.shortLabel ? undefined : item.label}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'group/nav relative flex items-center rounded-full text-sm font-medium',
          compact ? 'h-7 px-1' : 'h-8 px-1.5',
          'max-md:h-11 max-md:px-2.5',
          showLabel ? 'min-w-8 max-md:min-w-10' : 'shrink-0',
          animations && 'transition-colors duration-200 ease-out',
          active
            ? 'bg-active text-foreground'
            : 'text-muted-foreground hover:bg-hover hover:text-foreground',
        )}
      >
        <span className="peer relative grid size-5 shrink-0 place-items-center">
          {renderIcon(item, index, active)}
          {renderBadge(item)}
        </span>
        {/* CSS grid 0fr -> 1fr transition replaces Framer Motion width:'auto' + marginLeft layout measurements. */}
        <span
          className={cn(
            'grid min-w-0',
            animations && 'motion-safe:transition-[grid-template-columns,opacity,margin-inline-start] duration-200 ease-out',
            showLabel
              ? cn(
                  'grid-cols-[1fr] opacity-100',
                  hasNumericBadge ? 'ms-2.5' : 'ms-1.5 peer-has-[[data-pf-rail-badge]]:ms-2.5',
                )
              : 'grid-cols-[0fr] opacity-0 ms-0',
          )}
        >
          <span className="min-w-0 overflow-clip whitespace-nowrap">
            {item.shortLabel ? (
              <span className="block max-w-20 truncate">{item.label}</span>
            ) : (
              item.label
            )}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className="flex items-center justify-between gap-1">
      {/* Слева — вкладки (Главная/Чат), справа — действия (Задача/Входящие/Поиск). */}
      <div className="flex min-w-0 items-center gap-1">
        {entries.filter((e) => e.item.variant !== 'action').map(renderButton)}
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {entries.filter((e) => e.item.variant === 'action').map(renderButton)}
      </div>
    </div>
  );
}
