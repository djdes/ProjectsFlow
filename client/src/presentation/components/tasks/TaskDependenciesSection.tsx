import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, GitBranch, Loader2, Lock, Plus, Search, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { plural } from '@/lib/i18n/runtime';
import { plainTaskTitle } from '@/lib/taskTitleBody';
import type { Task, TaskStatus } from '@/domain/task/Task';
import type { TaskDependencies, TaskDependencySummary } from '@/domain/task/TaskDependency';
import { useContainer } from '@/infrastructure/di/container';
import { emitTaskDependenciesChanged } from '@/presentation/hooks/useProjectDependencies';
import {
  REALTIME_CONNECTED_EVENT,
  TASK_CHANGED_EVENT,
} from '@/presentation/hooks/useNotificationStream';
import { STATUS_LABEL } from './statusLabels';

type Props = {
  projectId: string;
  taskId: string;
  taskStatus: TaskStatus;
  canEdit: boolean;
  onChanged?: () => void;
};

const STATUS_DOT_CLASS: Record<TaskStatus, string> = {
  backlog: 'bg-muted-foreground/50',
  todo: 'bg-primary',
  in_progress: 'bg-primary',
  awaiting_clarification: 'bg-warning',
  pending_approval: 'bg-approval',
  done: 'bg-done',
  manual: 'bg-manual',
  custom_1: 'bg-muted-foreground/50',
  custom_2: 'bg-muted-foreground/50',
  custom_3: 'bg-muted-foreground/50',
  custom_4: 'bg-muted-foreground/50',
  custom_5: 'bg-muted-foreground/50',
};

function summaryTitle(item: Pick<TaskDependencySummary, 'description'>): string {
  return plainTaskTitle(item.description ?? '') || 'Без названия';
}

export function TaskDependenciesSection({
  projectId,
  taskId,
  taskStatus,
  canEdit,
  onChanged,
}: Props): React.ReactElement {
  const { taskDependencyRepository, taskRepository } = useContainer();
  const navigate = useNavigate();

  const [data, setData] = useState<TaskDependencies | null>(null);
  const [loading, setLoading] = useState(true);
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [togglingAutoStart, setTogglingAutoStart] = useState(false);

  // Пикер добавления блокера
  const [pickerOpen, setPickerOpen] = useState(false);
  const [projectTasks, setProjectTasks] = useState<readonly Task[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await taskDependencyRepository.getForTask(projectId, taskId);
      setData(res);
    } catch {
      /* тихо: не роняем окно задачи */
    } finally {
      setLoading(false);
    }
  }, [projectId, taskId, taskDependencyRepository]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    const onRealtime = (event: Event): void => {
      const detail = (event as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== projectId) return;
      void load();
    };
    window.addEventListener(TASK_CHANGED_EVENT, onRealtime);
    window.addEventListener(REALTIME_CONNECTED_EVENT, onRealtime);
    return () => {
      window.removeEventListener(TASK_CHANGED_EVENT, onRealtime);
      window.removeEventListener(REALTIME_CONNECTED_EVENT, onRealtime);
    };
  }, [projectId, load]);

  useEffect(() => {
    if (!pickerOpen) return;
    let cancelled = false;
    setLoadingTasks(true);
    setQuery('');
    void taskRepository
      .list(projectId)
      .then((list) => {
        if (!cancelled) setProjectTasks(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) toast.error(`Не удалось загрузить задачи: ${(err as Error).message}`);
      })
      .finally(() => {
        if (!cancelled) setLoadingTasks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pickerOpen, projectId, taskRepository]);

  const existingBlockerIds = useMemo(
    () => new Set((data?.dependencies ?? []).map((d) => d.id)),
    [data?.dependencies],
  );

  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return projectTasks.filter((t) => {
      if (t.id === taskId || existingBlockerIds.has(t.id)) return false;
      if (!needle) return true;
      return summaryTitle(t).toLowerCase().includes(needle);
    });
  }, [projectTasks, taskId, existingBlockerIds, query]);

  const handleAdd = async (dependsOnTaskId: string): Promise<void> => {
    if (!canEdit || mutatingId) return;
    setMutatingId(dependsOnTaskId);
    try {
      const updated = await taskDependencyRepository.add(projectId, taskId, dependsOnTaskId);
      setData(updated);
      setPickerOpen(false);
      emitTaskDependenciesChanged(projectId);
      onChanged?.();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Не удалось добавить зависимость');
    } finally {
      setMutatingId(null);
    }
  };

  const handleRemove = async (dependsOnTaskId: string): Promise<void> => {
    if (!canEdit || mutatingId) return;
    setMutatingId(dependsOnTaskId);
    try {
      const updated = await taskDependencyRepository.remove(projectId, taskId, dependsOnTaskId);
      setData(updated);
      emitTaskDependenciesChanged(projectId);
      onChanged?.();
    } catch (err: unknown) {
      toast.error((err as Error).message || 'Не удалось удалить зависимость');
    } finally {
      setMutatingId(null);
    }
  };

  const handleToggleAutoStart = async (next: boolean): Promise<void> => {
    if (!canEdit || togglingAutoStart || !data) return;
    const prev = data.autoStartOnUnblock;
    setData({ ...data, autoStartOnUnblock: next });
    setTogglingAutoStart(true);
    try {
      const res = await taskDependencyRepository.setAutoStart(projectId, taskId, next);
      setData((current) =>
        current ? { ...current, autoStartOnUnblock: res.autoStartOnUnblock } : current,
      );
      emitTaskDependenciesChanged(projectId);
      onChanged?.();
    } catch (err: unknown) {
      setData((current) => (current ? { ...current, autoStartOnUnblock: prev } : current));
      toast.error((err as Error).message || 'Не удалось обновить автозапуск');
    } finally {
      setTogglingAutoStart(false);
    }
  };

  const openLinkedTask = (targetTaskId: string): void => {
    navigate(`/projects/${projectId}/tasks/${targetTaskId}`);
  };

  const dependencies = data?.dependencies ?? [];
  const dependents = data?.dependents ?? [];
  const blocked = data?.blocked;
  const isBlocked = Boolean(blocked?.isBlocked && taskStatus !== 'done');
  const unresolvedCount = blocked?.unresolvedCount ?? 0;

  return (
    <section
      aria-label="Зависимости"
      className="border-bs border-border px-[var(--pf-drawer-px)] pbs-3 pbe-3"
    >
      <div className="mbe-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <GitBranch className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h3 className="text-ui font-semibold text-foreground">Зависимости</h3>
          {isBlocked && (
            <span className="inline-flex items-center gap-1 rounded bg-warning-soft px-1.5 py-px text-2xs font-medium text-warning-ink">
              <Lock className="size-3 shrink-0" aria-hidden="true" />
              Заблокирована · {unresolvedCount}{' '}
              {plural(unresolvedCount, 'блокер', 'блокера', 'блокеров')}
            </span>
          )}
        </div>

        {canEdit && (
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <Plus className="size-3.5" />
                Добавить блокер
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-2">
              <div className="relative mbe-2">
                <Search
                  className="pointer-events-none absolute start-2.5 inset-bs-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Найти задачу проекта…"
                  aria-label="Поиск задачи-блокера"
                  className="h-8 ps-8 text-xs"
                />
              </div>
              <div className="max-h-56 overflow-y-auto">
                {loadingTasks ? (
                  <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
                    <Loader2 className="me-1.5 size-3.5 motion-safe:animate-spin" />
                    Загрузка…
                  </div>
                ) : candidates.length === 0 ? (
                  <p className="px-2 py-3 text-center text-xs text-muted-foreground">
                    Подходящих задач нет
                  </p>
                ) : (
                  <ul className="space-y-0.5">
                    {candidates.map((candidate) => (
                      <li key={candidate.id}>
                        <button
                          type="button"
                          disabled={mutatingId === candidate.id}
                          onClick={() => void handleAdd(candidate.id)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors hover:bg-hover disabled:opacity-50"
                        >
                          <span
                            className={cn(
                              'size-2 shrink-0 rounded-full',
                              STATUS_DOT_CLASS[candidate.status],
                            )}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate text-foreground">
                            {summaryTitle(candidate)}
                          </span>
                          <span className="shrink-0 text-2xs text-muted-foreground">
                            {STATUS_LABEL[candidate.status]}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {loading ? (
        <div className="h-8 pf-skeleton rounded-md bg-muted" />
      ) : (
        <div className="space-y-2.5">
          {/* Upstream blockers: «Ждёт задачи» */}
          <div>
            <p className="mbe-1 text-2xs font-medium text-muted-foreground">
              Ждёт задачи{dependencies.length > 0 ? ` (${dependencies.length})` : ''}
            </p>
            {dependencies.length === 0 ? (
              <p className="text-xs text-muted-foreground">Нет блокирующих задач</p>
            ) : (
              <ul className="space-y-1">
                {dependencies.map((dep) => {
                  const isDone = dep.status === 'done';
                  return (
                    <li
                      key={dep.id}
                      className="flex items-center gap-2 rounded-md bg-panel px-2 py-1.5 text-xs"
                    >
                      <span
                        title={STATUS_LABEL[dep.status]}
                        className={cn(
                          'grid size-3.5 shrink-0 place-items-center rounded-full',
                          isDone ? 'bg-done text-background' : STATUS_DOT_CLASS[dep.status],
                        )}
                      >
                        {isDone && <Check className="size-2.5" aria-hidden="true" />}
                      </span>
                      <button
                        type="button"
                        onClick={() => openLinkedTask(dep.id)}
                        className={cn(
                          'min-w-0 flex-1 truncate text-start transition-colors hover:text-primary-ink',
                          isDone ? 'text-muted-foreground line-through' : 'text-foreground',
                        )}
                      >
                        {summaryTitle(dep)}
                      </button>
                      <span className="shrink-0 text-2xs text-muted-foreground">
                        {STATUS_LABEL[dep.status]}
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          disabled={mutatingId === dep.id}
                          onClick={() => void handleRemove(dep.id)}
                          aria-label={`Убрать зависимость от «${summaryTitle(dep)}»`}
                          title="Убрать зависимость"
                          className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground transition-colors hover:bg-hover hover:text-destructive disabled:opacity-50"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Downstream dependents: «Блокирует» */}
          {dependents.length > 0 && (
            <div>
              <p className="mbe-1 text-2xs font-medium text-muted-foreground">
                Блокирует ({dependents.length})
              </p>
              <ul className="space-y-1">
                {dependents.map((dep) => (
                  <li
                    key={dep.id}
                    className="flex items-center gap-2 rounded-md bg-panel px-2 py-1.5 text-xs"
                  >
                    <span
                      title={STATUS_LABEL[dep.status]}
                      className={cn('size-2 shrink-0 rounded-full', STATUS_DOT_CLASS[dep.status])}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      onClick={() => openLinkedTask(dep.id)}
                      className="min-w-0 flex-1 truncate text-start text-foreground transition-colors hover:text-primary-ink"
                    >
                      {summaryTitle(dep)}
                    </button>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {STATUS_LABEL[dep.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Auto-start toggle */}
          <label className="flex cursor-pointer items-start justify-between gap-3 rounded-md border border-border px-2.5 py-2">
            <span className="min-w-0 flex-1 text-xs text-foreground">
              <span className="block font-medium">
                Автозапуск воркера после снятия всех блокеров
              </span>
              <span className="mbs-0.5 block text-2xs text-muted-foreground">
                Когда все зависимости перейдут в «Готово», задача автоматически попадёт в очередь
                воркера с итогами выполненных задач.
              </span>
            </span>
            <span className="shrink-0 pbs-0.5">
              <Switch
                checked={Boolean(data?.autoStartOnUnblock)}
                onCheckedChange={(checked) => void handleToggleAutoStart(checked)}
                disabled={!canEdit || togglingAutoStart}
                aria-label="Автозапуск воркера после снятия всех блокеров"
              />
            </span>
          </label>
        </div>
      )}
    </section>
  );
}
