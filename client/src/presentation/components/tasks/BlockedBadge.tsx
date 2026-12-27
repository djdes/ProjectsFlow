import { Lock } from 'lucide-react';
import { plural } from '@/lib/i18n/runtime';
import { cn } from '@/lib/utils';
import type { TaskStatus } from '@/domain/task/Task';
import type { TaskBlockedState } from '@/domain/task/TaskDependency';

type Props = {
  blocked?: TaskBlockedState | null;
  taskStatus: TaskStatus;
  className?: string;
};

/**
 * Компактный бейдж «Заблокирована» для карточек канбана и строк списка.
 * Показывается только когда у незавершённой задачи есть невыполненные блокеры.
 */
export function BlockedBadge({ blocked, taskStatus, className }: Props): React.ReactElement | null {
  if (!blocked?.isBlocked || taskStatus === 'done') return null;

  const count = blocked.unresolvedCount;
  const title = `Ждёт завершения: ${count} ${plural(count, 'задача', 'задачи', 'задач')}`;

  return (
    <span
      title={title}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-warning-soft px-1.5 py-px text-2xs font-medium text-warning-ink',
        className,
      )}
    >
      <Lock className="size-3 shrink-0" aria-hidden="true" />
      <span>Заблокирована</span>
    </span>
  );
}
