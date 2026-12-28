import { Calendar, CheckCircle2, Clock, Flag, Milestone as MilestoneIcon } from 'lucide-react';
import { plural } from '@/lib/i18n/runtime';
import { splitTitleBody } from '@/lib/taskTitleBody';
import { cn } from '@/lib/utils';
import {
  MILESTONE_KIND_LABELS,
  MILESTONE_STATUS_LABELS,
  type MilestoneStatus,
  type PublicRoadmap,
} from '@/domain/milestone/Milestone';
import { STATUS_LABEL } from '@/presentation/components/tasks/statusLabels';
import { STATUS_DOT, STATUS_PILL } from '@/presentation/components/tasks/views/viewShared';
import { ProjectIconView } from '@/presentation/components/project/projectIconView';

type Props = {
  roadmap: PublicRoadmap;
  onOpenTask: (taskId: string) => void;
  showTaskMeta?: boolean;
};

const STATUS_BADGE_CLASS: Record<MilestoneStatus, string> = {
  planned: 'bg-muted text-muted-foreground',
  active: 'bg-primary-soft text-primary-ink',
  completed: 'bg-done-soft text-done-ink',
};

function formatShortDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: y !== new Date().getFullYear() ? 'numeric' : undefined,
  }).format(new Date(y, m - 1, d));
}

function formatDateRange(startDate: string | null, dueDate: string | null): string | null {
  if (startDate && dueDate) return `${formatShortDate(startDate)} — ${formatShortDate(dueDate)}`;
  if (dueDate) return `До ${formatShortDate(dueDate)}`;
  if (startDate) return `С ${formatShortDate(startDate)}`;
  return null;
}

export function PublicRoadmapView({
  roadmap,
  onOpenTask,
  showTaskMeta = true,
}: Props): React.ReactElement {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 sm:px-8">
      <div className="mbe-4 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {roadmap.milestones.length}{' '}
          {plural(roadmap.milestones.length, 'этап', 'этапа', 'этапов')} в дорожной карте
        </span>
      </div>

      <div className="space-y-4">
        {roadmap.milestones.map((milestone) => {
          const rangeLabel = formatDateRange(milestone.startDate, milestone.dueDate);
          const { total, done, progressPercent } = milestone.progress;

          return (
            <section
              key={milestone.id}
              className="overflow-clip rounded-xl bg-card p-5 shadow-card"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="mbe-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-2xs font-medium text-muted-foreground">
                      {milestone.kind === 'sprint' ? (
                        <Clock className="size-3" />
                      ) : (
                        <Flag className="size-3" />
                      )}
                      {MILESTONE_KIND_LABELS[milestone.kind]}
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium',
                        STATUS_BADGE_CLASS[milestone.status],
                      )}
                    >
                      {milestone.status === 'completed' && <CheckCircle2 className="size-3" />}
                      {MILESTONE_STATUS_LABELS[milestone.status]}
                    </span>
                    {rangeLabel && (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Calendar className="size-3" />
                        {rangeLabel}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-foreground">{milestone.title}</h2>
                  {milestone.description && (
                    <p className="mbs-1 whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                      {milestone.description}
                    </p>
                  )}
                </div>

                <div className="w-full shrink-0 sm:w-44">
                  <div className="mbe-1 flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-semibold tabular-nums text-foreground">
                      {progressPercent}%
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {done} из {total} {plural(total, 'задачи', 'задач', 'задач')}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`Прогресс этапа «${milestone.title}»`}
                    className="h-2 w-full overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-[width]',
                        progressPercent === 100 ? 'bg-done' : 'bg-primary',
                      )}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              {milestone.tasks.length > 0 ? (
                <div className="mbs-4 divide-y divide-border rounded-lg border border-border">
                  {milestone.tasks.map((task) => {
                    const { title } = splitTitleBody(task.description ?? '');
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => onOpenTask(task.id)}
                        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-start text-sm transition-colors hover:bg-hover"
                      >
                        <span
                          className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[task.status])}
                          aria-hidden
                        />
                        {task.icon && (
                          <span className="grid size-4 shrink-0 place-items-center text-sm leading-none">
                            <ProjectIconView icon={task.icon} pixelSize={14} />
                          </span>
                        )}
                        <span
                          className={cn(
                            'min-w-0 flex-1 truncate',
                            task.status === 'done' && 'text-muted-foreground line-through',
                          )}
                        >
                          {title || 'Без названия'}
                        </span>
                        {showTaskMeta && task.deadline && (
                          <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground sm:inline">
                            {formatShortDate(task.deadline)}
                          </span>
                        )}
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium',
                            STATUS_PILL[task.status],
                          )}
                        >
                          {STATUS_LABEL[task.status]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mbs-4 flex items-center gap-2 rounded-lg bg-panel px-3 py-2.5 text-xs text-muted-foreground">
                  <MilestoneIcon className="size-3.5 shrink-0" />
                  В этом этапе пока нет опубликованных задач
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
