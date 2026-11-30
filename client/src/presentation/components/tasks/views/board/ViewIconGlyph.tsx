import { cn } from '@/lib/utils';
import type { ViewIconLike } from './boardShared';

export function ViewIconGlyph({
  icon,
  className,
}: {
  icon: ViewIconLike;
  className?: string;
}): React.ReactElement {
  if (typeof icon === 'string') {
    return (
      <span className={cn('grid place-items-center text-[0.95em] leading-none', className)}>
        {icon}
      </span>
    );
  }
  const Icon = icon;
  return <Icon className={className} />;
}
