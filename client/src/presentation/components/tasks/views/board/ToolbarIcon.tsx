import { cn } from '@/lib/utils';

// Иконка тулбара вью (Notion-style «тихая» кнопка; active — синяя подсветка).
export function ToolbarIcon({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick?: () => void;
  active?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        // Desktop 28px — размер иконочных кнопок Notion (MEASURED.md §3) и уже
        // действующий размер соседних Фильтра/Сортировки. Мобильные 40px не трогаем:
        // это тач-цель, там правит не эталон, а палец.
        // Порог именно md: десктопная раскладка ряда включается на md (тулбар — `hidden
        // md:flex`, компактный переключатель — `md:hidden`). На sm ряд ещё мобильный, и
        // 28px там дают и разнобой с соседним переключателем (36px), и мелкую тач-цель
        // на планшете — глобальный min-height:44px действует только до 639px.
        'inline-flex size-10 items-center justify-center rounded-md transition-colors hover:bg-hover sm:size-9 md:size-7',
        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}
