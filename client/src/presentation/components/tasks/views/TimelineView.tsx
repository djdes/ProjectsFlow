import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Globe,
  Milestone as MilestoneIcon,
  Pencil,
  Plus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { plural } from '@/lib/i18n/runtime';
import { cn } from '@/lib/utils';
import type { Task, TaskStatus } from '@/domain/task/Task';
import {
  MILESTONE_KIND_LABELS,
  MILESTONE_STATUS_LABELS,
  type MilestoneStatus,
  type MilestoneWithProgress,
} from '@/domain/milestone/Milestone';
import type {
  CreateMilestoneInput,
  UpdateMilestoneInput,
} from '@/application/milestone/MilestoneRepository';
import { useContainer } from '@/infrastructure/di/container';
import { useTasks } from '@/presentation/hooks/useTasks';
import { useMilestones } from '@/presentation/hooks/useMilestones';
import { TableSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { type TaskDrawerState } from '../TaskDrawer';
import { addDays, startOfDay, ymd } from '../assignedGrouping';
import type { ViewCreateRequest } from './board/boardShared';
import {
  NewTaskRow,
  STATUS_DOT,
  ViewTaskDrawer,
  matchesFilters,
  taskTitle,
  type ViewFilters,
} from './viewShared';
import { ViewLoadFeedback } from './ViewLoadFeedback';
import { MilestoneFormDialog } from './MilestoneFormDialog';

type Props = {
  projectId: string;
  projectName?: string;
  memberCount?: number;
  filters: ViewFilters;
  mode: 'month' | 'week';
  onModeChange: (m: 'month' | 'week') => void;
  createRequest: ViewCreateRequest | null;
  canEdit?: boolean;
};

const SHORT_WEEKDAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

const MILESTONE_STATUS_PILL: Record<MilestoneStatus, string> = {
  planned: 'bg-muted text-muted-foreground',
  active: 'bg-primary-soft text-primary-ink',
  completed: 'bg-done-soft text-done-ink',
};

const TASK_BAR_CLASS: Record<TaskStatus, string> = {
  backlog: 'border-border bg-muted text-foreground',
  manual: 'border-manual bg-manual-soft text-manual-ink',
  todo: 'border-primary bg-primary-soft text-primary-ink',
  in_progress: 'border-primary bg-primary-soft text-primary-ink',
  awaiting_clarification: 'border-manual bg-manual-soft text-manual-ink',
  pending_approval: 'border-approval bg-approval-soft text-approval-ink',
  done: 'border-done bg-done-soft text-done-ink',
  custom_1: 'border-border bg-muted text-foreground',
  custom_2: 'border-border bg-muted text-foreground',
  custom_3: 'border-border bg-muted text-foreground',
  custom_4: 'border-border bg-muted text-foreground',
  custom_5: 'border-border bg-muted text-foreground',
};

function parseYmd(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

function diffDays(a: Date, b: Date): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);
}

function capitalizeFirst(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase('ru-RU') + text.slice(1) : text;
}

function formatShortDate(s: string): string {
  const d = parseYmd(s);
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(d);
}

function buildMonthSpans(days: readonly Date[]): Array<{ key: string; label: string; count: number }> {
  const spans: Array<{ key: string; label: string; count: number }> = [];
  const fmt = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
  for (const d of days) {
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    const last = spans[spans.length - 1];
    if (last && last.key === key) {
      last.count += 1;
    } else {
      spans.push({ key, label: capitalizeFirst(fmt.format(d)), count: 1 });
    }
  }
  return spans;
}

type BarPlacement = {
  readonly leftPx: number;
  readonly widthPx: number;
  readonly clippedStart: boolean;
  readonly clippedEnd: boolean;
};

function computeBarPlacement(
  startYmd: string | null | undefined,
  endYmd: string | null | undefined,
  gridStart: Date,
  totalDays: number,
  dayWidth: number,
): BarPlacement | null {
  const rawStart = startYmd ?? endYmd;
  const rawEnd = endYmd ?? startYmd;
  if (!rawStart || !rawEnd) return null;

  const s = rawStart <= rawEnd ? rawStart : rawEnd;
  const e = rawStart <= rawEnd ? rawEnd : rawStart;

  const startOffset = diffDays(gridStart, parseYmd(s));
  const endOffset = diffDays(gridStart, parseYmd(e));

  if (endOffset < 0 || startOffset >= totalDays) return null;

  const clippedStart = startOffset < 0;
  const clippedEnd = endOffset >= totalDays;
  const clampedStart = Math.max(0, startOffset);
  const clampedEnd = Math.min(totalDays - 1, endOffset);
  const spanDays = Math.max(1, clampedEnd - clampedStart + 1);

  return {
    leftPx: clampedStart * dayWidth + 2,
    widthPx: Math.max(dayWidth - 4, spanDays * dayWidth - 4),
    clippedStart,
    clippedEnd,
  };
}

// === Таймлайн / Гант (db/204) ===
// Горизонтальная шкала дат (зум Неделя / Месяц), группировка задач по спринтам и релизам
// (плюс «Без релиза»), полосы задач startDate -> deadline, маркер «Сегодня», прогресс-бары
// релизов и модалка создания/редактирования релиза.
export function TimelineView({
  projectId,
  projectName,
  memberCount,
  filters,
  mode,
  onModeChange,
  createRequest,
  canEdit = true,
}: Props): React.ReactElement {
  const tasksApi = useTasks(projectId);
  const { tasks: allTasks, loading: tasksLoading, error: tasksError, create, refetch: refetchTasks } = tasksApi;
  const milestonesApi = useMilestones(projectId);
  const {
    milestones,
    loading: milestonesLoading,
    error: milestonesError,
    refetch: refetchMilestones,
  } = milestonesApi;
  const { taskTemplateRepository } = useContainer();
  const isShared = (memberCount ?? 0) > 1;

  const tasks = useMemo(
    () => allTasks.filter((t) => matchesFilters(t, filters)),
    [allTasks, filters],
  );

  const [anchor, setAnchor] = useState<Date>(() => startOfDay(new Date()));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [drawer, setDrawer] = useState<TaskDrawerState | null>(null);
  const [milestoneModal, setMilestoneModal] = useState<{
    open: boolean;
    target: MilestoneWithProgress | null;
  }>({ open: false, target: null });
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // «Создать» из тулбара вью
  useEffect(() => {
    if (!createRequest || !canEdit) return;
    const tpl = createRequest.template;
    if (tpl) {
      void create({
        description: tpl.description || tpl.name,
        status: tpl.status,
        priority: tpl.priority,
        icon: tpl.icon,
      })
        .then(() => {
          toast.success(`Создано из шаблона «${tpl.name}»`);
          void refetchMilestones();
        })
        .catch((e: unknown) => toast.error(`Не удалось: ${(e as Error).message}`));
    } else {
      setDrawer({ mode: 'create', status: createRequest.status });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest, canEdit]);

  // Параметры горизонтальной сетки по зуму
  const dayWidth = mode === 'week' ? 44 : 26;
  const totalDays = mode === 'week' ? 42 : 90;
  const leadDays = mode === 'week' ? 7 : 15;
  const gridStart = useMemo(() => addDays(anchor, -leadDays), [anchor, leadDays]);

  const days = useMemo(
    () => Array.from({ length: totalDays }, (_, i) => addDays(gridStart, i)),
    [gridStart, totalDays],
  );
  const monthSpans = useMemo(() => buildMonthSpans(days), [days]);

  const today = useMemo(() => startOfDay(new Date()), []);
  const todayYmd = ymd(today);
  const todayIndex = diffDays(gridStart, today);
  const todayInView = todayIndex >= 0 && todayIndex < totalDays;
  const todayMarkerLeft = todayIndex * dayWidth + Math.floor(dayWidth / 2);

  // Автоскролл к «Сегодня» при переключении зума / нажатии «Сегодня»
  const scrollToToday = (): void => {
    const el = scrollRef.current;
    if (!el || !todayInView) return;
    const targetLeft = Math.max(0, todayMarkerLeft - el.clientWidth / 3);
    el.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  // Группировка задач по релизам + финальная группа «Без релиза»
  const { grouped, unscheduledCount } = useMemo(() => {
    const byMilestone = new Map<string, Task[]>();
    const ungrouped: Task[] = [];
    const knownIds = new Set(milestones.map((m) => m.id));
    let noDates = 0;

    for (const t of tasks) {
      if (!t.startDate && !t.deadline) noDates += 1;
      if (t.milestoneId && knownIds.has(t.milestoneId)) {
        const list = byMilestone.get(t.milestoneId);
        if (list) list.push(t);
        else byMilestone.set(t.milestoneId, [t]);
      } else {
        ungrouped.push(t);
      }
    }

    const groups: Array<{
      readonly id: string;
      readonly milestone: MilestoneWithProgress | null;
      readonly tasks: Task[];
    }> = milestones.map((m) => ({
      id: m.id,
      milestone: m,
      tasks: byMilestone.get(m.id) ?? [],
    }));

    if (ungrouped.length > 0 || groups.length === 0) {
      groups.push({ id: '__unassigned__', milestone: null, tasks: ungrouped });
    }

    return { grouped: groups, unscheduledCount: noDates };
  }, [milestones, tasks]);

  const periodLabel = useMemo(() => {
    const first = days[0];
    const last = days[days.length - 1];
    if (!first || !last) return '';
    const fmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
    return `${fmt.format(first)} — ${fmt.format(last)} ${last.getFullYear()}`;
  }, [days]);

  const handleSaveMilestone = async (
    data: CreateMilestoneInput & UpdateMilestoneInput,
    milestoneId: string | null,
  ): Promise<void> => {
    if (milestoneId) {
      await milestonesApi.update(milestoneId, data);
      toast.success('Релиз обновлён');
    } else {
      await milestonesApi.create(data);
      toast.success('Релиз создан');
    }
  };

  const handleDeleteMilestone = async (milestoneId: string): Promise<void> => {
    await milestonesApi.remove(milestoneId);
    await refetchTasks();
    toast.success('Релиз удалён');
  };

  const toggleGroup = (id: string): void => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Чтобы шаблоны из меню оставались рабочими (ссылка на контейнер не пустует)
  void taskTemplateRepository;

  const loading = tasksLoading && milestonesLoading;
  const error = tasksError ?? milestonesError;

  if (loading) return <TableSkeleton rows={6} />;
  if (error && allTasks.length === 0 && milestones.length === 0) {
    return (
      <ViewLoadFeedback
        error={error}
        hasData={false}
        onRetry={async () => {
          await Promise.all([refetchTasks(), refetchMilestones()]);
        }}
        label="таймлайн"
      />
    );
  }

  const timelineWidthPx = days.length * dayWidth;

  return (
    <div className="pf-content-reveal flex min-h-0 flex-1 flex-col">
      <ViewLoadFeedback
        error={error}
        hasData={allTasks.length > 0 || milestones.length > 0}
        onRetry={async () => {
          await Promise.all([refetchTasks(), refetchMilestones()]);
        }}
        label="таймлайн"
      />

      {/* Тулбар таймлайна: период, зум Месяц/Неделя, навигация ‹ Сегодня ›, «Новый релиз» */}
      <div className="flex flex-wrap items-center justify-between gap-2 pbe-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold">{periodLabel}</p>
          {unscheduledCount > 0 && (
            <span className="text-xs text-muted-foreground">
              Без дат: {unscheduledCount}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <div className="me-1 inline-flex overflow-clip rounded-md border border-border">
            {(
              [
                ['week', 'Неделя'],
                ['month', 'Месяц'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => onModeChange(m)}
                className={cn(
                  'px-2 py-0.5 text-xs transition-colors',
                  mode === m
                    ? 'bg-active font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-hover hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Сдвинуть назад"
            onClick={() => setAnchor((d) => addDays(d, mode === 'week' ? -14 : -30))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setAnchor(startOfDay(new Date()));
              window.requestAnimationFrame(scrollToToday);
            }}
          >
            Сегодня
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Сдвинуть вперёд"
            onClick={() => setAnchor((d) => addDays(d, mode === 'week' ? 14 : 30))}
          >
            <ChevronRight className="size-4" />
          </Button>
          {canEdit && (
            <Button
              variant="outline"
              size="sm"
              className="ms-1 h-7 gap-1 px-2.5 text-xs"
              onClick={() => setMilestoneModal({ open: true, target: null })}
            >
              <Plus className="size-3.5" />
              Новый релиз
            </Button>
          )}
        </div>
      </div>

      {/* Горизонтальная Гант-сетка */}
      <div
        ref={scrollRef}
        className="relative overflow-x-auto rounded-lg border border-border bg-card"
      >
        <div className="min-w-max">
          {/* Шапка календаря (2 строки: месяцы + числа дней) */}
          <div className="sticky inset-bs-0 z-20 flex border-be border-border bg-card">
            <div className="sticky start-0 z-30 flex w-56 shrink-0 items-end border-e border-border bg-card px-3 py-2 sm:w-72">
              <span className="text-xs font-medium text-muted-foreground">
                Релизы и задачи
              </span>
            </div>
            <div style={{ width: timelineWidthPx }} className="shrink-0">
              {/* Строка месяцев */}
              <div className="flex border-be border-border">
                {monthSpans.map((span) => (
                  <div
                    key={span.key}
                    style={{ width: span.count * dayWidth }}
                    className="shrink-0 truncate border-e border-border px-2 py-1 text-2xs font-medium text-muted-foreground last:border-e-0"
                  >
                    {span.label}
                  </div>
                ))}
              </div>
              {/* Строка дней */}
              <div className="flex">
                {days.map((d) => {
                  const key = ymd(d);
                  const isToday = key === todayYmd;
                  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                  return (
                    <div
                      key={key}
                      style={{ width: dayWidth }}
                      className={cn(
                        'flex shrink-0 flex-col items-center justify-center border-e border-border py-1 text-2xs last:border-e-0',
                        isWeekend && 'bg-muted/30',
                      )}
                    >
                      {mode === 'week' && (
                        <span className="text-[10px] text-muted-foreground">
                          {SHORT_WEEKDAYS[d.getDay()]}
                        </span>
                      )}
                      <span
                        className={cn(
                          'inline-flex size-5 items-center justify-center rounded-full tabular-nums',
                          isToday
                            ? 'bg-today font-semibold text-background'
                            : 'text-muted-foreground',
                        )}
                      >
                        {d.getDate()}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Тело Ганта: группы релизов + полосы задач + вертикальный маркер «Сегодня» */}
          <div className="relative">
            {grouped.map((group) => {
              const isCollapsed = Boolean(collapsed[group.id]);
              const m = group.milestone;
              const milestoneBar = m
                ? computeBarPlacement(m.startDate, m.dueDate, gridStart, totalDays, dayWidth)
                : null;

              return (
                <div key={group.id} className="border-be border-border last:border-be-0">
                  {/* Заголовок группы (релиз / спринт или «Без релиза») */}
                  <div className="flex bg-panel">
                    <div className="sticky start-0 z-20 flex w-56 shrink-0 flex-col gap-1 border-e border-border bg-panel px-2.5 py-2 sm:w-72">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.id)}
                          aria-expanded={!isCollapsed}
                          aria-label={isCollapsed ? 'Развернуть группу' : 'Свернуть группу'}
                          className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                        >
                          <ChevronDown
                            className={cn(
                              'size-3.5 motion-safe:transition-transform',
                              isCollapsed && '-rotate-90',
                            )}
                          />
                        </button>
                        {m ? (
                          m.kind === 'sprint' ? (
                            <Clock className="size-3.5 shrink-0 text-primary" />
                          ) : (
                            <Flag className="size-3.5 shrink-0 text-primary" />
                          )
                        ) : (
                          <MilestoneIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                          {m ? m.title : 'Без релиза'}
                        </span>
                        {m?.isPublic && (
                          <span
                            title="Опубликован в дорожной карте"
                            aria-label="Опубликован в дорожной карте"
                            className="shrink-0 text-muted-foreground"
                          >
                            <Globe className="size-3" />
                          </span>
                        )}
                        {m && canEdit && (
                          <button
                            type="button"
                            onClick={() => setMilestoneModal({ open: true, target: m })}
                            aria-label={`Редактировать «${m.title}»`}
                            title="Редактировать"
                            className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                          >
                            <Pencil className="size-3" />
                          </button>
                        )}
                      </div>

                      {m ? (
                        <div className="flex flex-col gap-1 ps-6">
                          <div className="flex flex-wrap items-center gap-1.5 text-2xs">
                            <span className="rounded bg-card px-1.5 py-0.5 text-muted-foreground">
                              {MILESTONE_KIND_LABELS[m.kind]}
                            </span>
                            <span
                              className={cn(
                                'rounded px-1.5 py-0.5 font-medium',
                                MILESTONE_STATUS_PILL[m.status],
                              )}
                            >
                              {MILESTONE_STATUS_LABELS[m.status]}
                            </span>
                            <span className="ms-auto font-medium tabular-nums text-foreground">
                              {m.progress.progressPercent}%
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <div
                              role="progressbar"
                              aria-valuenow={m.progress.progressPercent}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-label={`Прогресс «${m.title}»`}
                              className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                            >
                              <div
                                className={cn(
                                  'h-full rounded-full transition-[width]',
                                  m.progress.progressPercent === 100 ? 'bg-done' : 'bg-primary',
                                )}
                                style={{ width: `${m.progress.progressPercent}%` }}
                              />
                            </div>
                            <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                              {m.progress.done}/{m.progress.total}
                            </span>
                          </div>
                          {m.progress.done > 0 && (
                            <div className="text-[10px] text-muted-foreground">
                              ИИ: {m.progress.aiCompletedCount} · Команда: {m.progress.humanCompletedCount}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="ps-6 text-2xs text-muted-foreground">
                          {group.tasks.length}{' '}
                          {plural(group.tasks.length, 'задача', 'задачи', 'задач')}
                        </div>
                      )}
                    </div>

                    {/* Полоса диапазона самого релиза на шкале времени */}
                    <div
                      style={{ width: timelineWidthPx }}
                      className="relative shrink-0"
                    >
                      {todayInView && (
                        <div
                          aria-hidden
                          style={{ insetInlineStart: todayMarkerLeft }}
                          className="pointer-events-none absolute inset-bs-0 inset-be-0 z-10 w-0.5 bg-today"
                        />
                      )}
                      {milestoneBar && m && (
                        <button
                          type="button"
                          onClick={() => canEdit && setMilestoneModal({ open: true, target: m })}
                          style={{
                            insetInlineStart: milestoneBar.leftPx,
                            width: milestoneBar.widthPx,
                          }}
                          title={`${m.title} (${m.progress.progressPercent}%)`}
                          className={cn(
                            'absolute inset-bs-1/2 flex h-6 -translate-y-1/2 items-center overflow-hidden rounded-md border border-primary bg-primary-soft px-2 text-2xs font-medium text-primary-ink',
                            canEdit && 'cursor-pointer hover:opacity-90',
                            milestoneBar.clippedStart && 'rounded-s-none',
                            milestoneBar.clippedEnd && 'rounded-e-none',
                          )}
                        >
                          <span
                            aria-hidden
                            style={{ width: `${m.progress.progressPercent}%` }}
                            className="pointer-events-none absolute inset-bs-0 inset-be-0 start-0 bg-primary/20"
                          />
                          <span className="relative truncate">
                            {m.title} · {m.progress.progressPercent}%
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Строки задач группы */}
                  {!isCollapsed &&
                    (group.tasks.length === 0 ? (
                      <div className="flex border-bs border-border">
                        <div className="sticky start-0 z-10 w-56 shrink-0 border-e border-border bg-card px-8 py-2 text-xs text-muted-foreground sm:w-72">
                          Нет задач в этом релизе
                        </div>
                        <div style={{ width: timelineWidthPx }} className="relative h-8 shrink-0">
                          {todayInView && (
                            <div
                              aria-hidden
                              style={{ insetInlineStart: todayMarkerLeft }}
                              className="pointer-events-none absolute inset-bs-0 inset-be-0 z-10 w-0.5 bg-today"
                            />
                          )}
                        </div>
                      </div>
                    ) : (
                      group.tasks.map((task) => {
                        const bar = computeBarPlacement(
                          task.startDate,
                          task.deadline,
                          gridStart,
                          totalDays,
                          dayWidth,
                        );
                        const title = taskTitle(task);
                        const dateHint =
                          task.startDate && task.deadline && task.startDate !== task.deadline
                            ? `${formatShortDate(task.startDate)} – ${formatShortDate(task.deadline)}`
                            : task.deadline
                              ? formatShortDate(task.deadline)
                              : task.startDate
                                ? formatShortDate(task.startDate)
                                : null;

                        return (
                          <div
                            key={task.id}
                            data-pf-task-id={task.id}
                            className="group/row flex border-bs border-border hover:bg-hover/40"
                          >
                            {/* Левая колонка: название задачи */}
                            <button
                              type="button"
                              onClick={() => setDrawer({ mode: 'edit', task })}
                              className="sticky start-0 z-10 flex w-56 shrink-0 items-center gap-2 border-e border-border bg-card px-3 py-2 text-start text-xs transition-colors hover:bg-hover sm:w-72"
                            >
                              <span
                                className={cn(
                                  'ms-4 size-2 shrink-0 rounded-full',
                                  STATUS_DOT[task.status],
                                )}
                                aria-hidden
                              />
                              <span
                                className={cn(
                                  'min-w-0 flex-1 truncate',
                                  task.status === 'done' &&
                                    'text-muted-foreground line-through',
                                )}
                              >
                                {title}
                              </span>
                              {dateHint ? (
                                <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                                  {dateHint}
                                </span>
                              ) : (
                                <span className="shrink-0 text-[10px] text-muted-foreground/70">
                                  Без дат
                                </span>
                              )}
                            </button>

                            {/* Правая полоса времени */}
                            <div
                              style={{ width: timelineWidthPx }}
                              className="relative flex h-9 shrink-0 items-center"
                            >
                              {/* Подложка выходных дней */}
                              <div className="pointer-events-none absolute inset-0 flex">
                                {days.map((d) => {
                                  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                                  return (
                                    <div
                                      key={ymd(d)}
                                      style={{ width: dayWidth }}
                                      className={cn(
                                        'h-full shrink-0',
                                        isWeekend && 'bg-muted/20',
                                      )}
                                    />
                                  );
                                })}
                              </div>
                              {/* Маркер «Сегодня» */}
                              {todayInView && (
                                <div
                                  aria-hidden
                                  style={{ insetInlineStart: todayMarkerLeft }}
                                  className="pointer-events-none absolute inset-bs-0 inset-be-0 z-10 w-0.5 bg-today"
                                />
                              )}
                              {/* Полоса задачи */}
                              {bar && (
                                <button
                                  type="button"
                                  onClick={() => setDrawer({ mode: 'edit', task })}
                                  style={{
                                    insetInlineStart: bar.leftPx,
                                    width: bar.widthPx,
                                  }}
                                  title={`${title}${dateHint ? ` (${dateHint})` : ''}`}
                                  className={cn(
                                    'absolute inset-bs-1/2 z-[5] flex h-6 -translate-y-1/2 items-center gap-1 overflow-hidden rounded-md border px-1.5 text-start text-2xs font-medium transition-opacity hover:opacity-90',
                                    TASK_BAR_CLASS[task.status],
                                    bar.clippedStart && 'rounded-s-none border-s-0',
                                    bar.clippedEnd && 'rounded-e-none border-e-0',
                                    task.status === 'done' && 'opacity-75',
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'size-1.5 shrink-0 rounded-full',
                                      STATUS_DOT[task.status],
                                    )}
                                    aria-hidden
                                  />
                                  <span className="min-w-0 truncate">{title}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Быстрое создание задачи */}
      {canEdit && (
        <div className="max-w-xs py-2">
          <NewTaskRow create={tasksApi.create} />
        </div>
      )}

      {/* Окно задачи */}
      <ViewTaskDrawer
        state={drawer}
        onClose={() => {
          setDrawer(null);
          void refetchMilestones();
        }}
        projectId={projectId}
        projectName={projectName}
        isShared={isShared}
        tasksApi={tasksApi}
        canEdit={canEdit}
      />

      {/* Модалка создания/редактирования релиза */}
      <MilestoneFormDialog
        open={milestoneModal.open}
        onOpenChange={(open) => setMilestoneModal((prev) => ({ ...prev, open }))}
        milestone={milestoneModal.target}
        onSave={handleSaveMilestone}
        onDelete={handleDeleteMilestone}
      />
    </div>
  );
}
