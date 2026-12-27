import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useContainer } from '@/infrastructure/di/container';
import { toast } from '@/components/ui/sonner';
import { actionErrorMessage } from '@/lib/actionFeedback';
import { createMergeHoverTracker, findCardUnderPointer, trackPointer } from '@/lib/mergeHover';
import type { MergeStage } from '@/application/task/MergeTasks';
import type { Task, TaskStatus } from '@/domain/task/Task';

// Слияние задач-дублей перетаскиванием (spec 2026-11-30-task-merge-design.md): удержание над
// серединой карточки → окно подтверждения → «вливание» и этапы на цели → результат или
// красная подсветка + toast «Повторить». Один контроллер на доску, карточки читают его
// через TaskMergeContext.

export type MergeTaskInfo = {
  readonly id: string;
  readonly projectId: string;
  readonly description: string | null;
  readonly status: TaskStatus;
  readonly commentCount?: number;
  readonly projectName?: string | null;
};

export type MergeCardState =
  | { readonly kind: 'merging'; readonly stage: MergeStage }
  | { readonly kind: 'failed' }
  | { readonly kind: 'absorbing' }
  | { readonly kind: 'gone' }
  | null;

export type TaskMergeController = {
  readonly armedId: string | null;
  readonly pending: { readonly source: MergeTaskInfo; readonly target: MergeTaskInfo } | null;
  stateOf(taskId: string): MergeCardState;
  // Карточка, над которой держат перетаскиваемую (вызывать из onDragMove).
  trackDrag(activeTaskId: string, x: number, y: number): void;
  // Конец/отмена перетаскивания: вернуть «раскрытую» цель (или null) и сбросить трекер.
  finishDrag(): string | null;
  // Бросок на раскрытую цель: окно подтверждения или сразу ошибка «в работе у воркера».
  request(source: MergeTaskInfo, target: MergeTaskInfo): void;
  confirm(): void;
  cancel(): void;
  clearFailed(taskId: string): void;
};

const FAILED_MS = 6000;
const ABSORB_MS = 240;
const WORKER_STATUSES: readonly TaskStatus[] = ['in_progress', 'awaiting_clarification'];

export function toMergeInfo(task: Task, projectName?: string | null): MergeTaskInfo {
  return {
    id: task.id,
    projectId: task.projectId,
    description: task.description,
    status: task.status,
    commentCount: task.commentCount,
    projectName: projectName ?? null,
  };
}

export function useTaskMerge(
  opts: { onMerged?: (task: Task, sourceId: string) => void | Promise<void> } = {},
): TaskMergeController {
  const { mergeTasks } = useContainer();
  const [armedId, setArmedId] = useState<string | null>(null);
  const [pending, setPending] = useState<TaskMergeController['pending']>(null);
  const [states, setStates] = useState<ReadonlyMap<string, MergeCardState>>(new Map());
  const tracker = useRef(createMergeHoverTracker());
  const armedRef = useRef<string | null>(null);
  // Однократный таймер до MERGE_HOLD_MS на текущем кандидате (без 100мс polling-интервала).
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdCandidateRef = useRef<string | null>(null);
  const evalFrameRef = useRef<number | null>(null);
  const activeTaskIdRef = useRef<string | null>(null);
  // Настоящее положение указателя (trackPointer): «старт + delta» dnd-kit уезжает при автопрокрутке.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const stopPointer = useRef<(() => void) | null>(null);
  const statesRef = useRef(states);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const onMergedRef = useRef(opts.onMerged);
  // Свежие значения для колбэков таймеров и промисов (без пересоздания контроллера).
  useEffect(() => {
    statesRef.current = states;
    onMergedRef.current = opts.onMerged;
  });

  useEffect(() => {
    const pendingTimers = timers.current;
    return () => {
      pendingTimers.forEach(clearTimeout);
      if (holdTimer.current) clearTimeout(holdTimer.current);
      if (evalFrameRef.current !== null) cancelAnimationFrame(evalFrameRef.current);
      stopPointer.current?.();
    };
  }, []);

  const setState = useCallback((taskId: string, state: MergeCardState) => {
    setStates((prev) => {
      const next = new Map(prev);
      if (state === null) next.delete(taskId);
      else next.set(taskId, state);
      return next;
    });
  }, []);

  const later = useCallback((key: string, ms: number, fn: () => void) => {
    const prev = timers.current.get(key);
    if (prev) clearTimeout(prev);
    timers.current.set(
      key,
      setTimeout(() => {
        timers.current.delete(key);
        fn();
      }, ms),
    );
  }, []);

  const fail = useCallback(
    (target: MergeTaskInfo, reason: string, retry?: () => void) => {
      setState(target.id, { kind: 'failed' });
      later(`failed:${target.id}`, FAILED_MS, () => {
        if (statesRef.current.get(target.id)?.kind === 'failed') setState(target.id, null);
      });
      toast.error(
        `Не удалось объединить задачи: ${reason}`,
        retry ? { action: { label: 'Повторить', onClick: retry } } : undefined,
      );
    },
    [later, setState],
  );

  const run = useCallback(
    (source: MergeTaskInfo, target: MergeTaskInfo): void => {
      setState(source.id, { kind: 'absorbing' });
      later(`absorb:${source.id}`, ABSORB_MS, () => {
        if (statesRef.current.get(source.id)?.kind === 'absorbing') setState(source.id, { kind: 'gone' });
      });
      setState(target.id, { kind: 'merging', stage: 'queued' });
      const retry = (): void => run(source, target);
      void mergeTasks
        .execute(
          {
            target: { projectId: target.projectId, taskId: target.id },
            source: { projectId: source.projectId, taskId: source.id },
          },
          (stage) => setState(target.id, { kind: 'merging', stage }),
        )
        .then(async (task) => {
          await onMergedRef.current?.(task, source.id);
          setState(target.id, null);
          setState(source.id, null);
          toast.success('Задачи объединены');
        })
        .catch((e: unknown) => {
          // Источник возвращается на место, цель — красная рамка и toast с «Повторить».
          setState(source.id, null);
          fail(target, actionErrorMessage(e, 'ошибка сервера'), retry);
        });
    },
    [fail, later, mergeTasks, setState],
  );

  return useMemo<TaskMergeController>(
    () => ({
      armedId,
      pending,
      stateOf: (taskId) => states.get(taskId) ?? null,
      trackDrag(activeTaskId, x, y) {
        activeTaskIdRef.current = activeTaskId;
        // Первое движение: начинаем слушать настоящий указатель; до первого события — то,
        // что прислал dnd-kit (в начале перетаскивания прокрутки ещё не было).
        if (!stopPointer.current) {
          pointer.current = { x, y };
          stopPointer.current = trackPointer(window, (px, py) => {
            pointer.current = { x: px, y: py };
          });
        }
        const evaluate = (): void => {
          const p = pointer.current;
          const activeId = activeTaskIdRef.current;
          if (!p || !activeId) return;
          const hit = findCardUnderPointer(p.x, p.y, activeId);
          // Карточку, которая уже сливается, не раскрываем.
          const blocked = hit ? statesRef.current.has(hit.taskId) : false;
          const now = performance.now();
          const next = tracker.current.update(blocked ? null : hit, p.y, now);
          if (next !== armedRef.current) {
            armedRef.current = next;
            setArmedId(next);
          }
          const pendingHold = next === null ? tracker.current.pendingHold(now) : null;
          if (!pendingHold) {
            if (holdTimer.current) {
              clearTimeout(holdTimer.current);
              holdTimer.current = null;
            }
            holdCandidateRef.current = null;
          } else if (holdCandidateRef.current !== pendingHold.taskId || holdTimer.current === null) {
            if (holdTimer.current) clearTimeout(holdTimer.current);
            holdCandidateRef.current = pendingHold.taskId;
            // Однократный таймер вместо polling-интервала каждые 100 мс: когда указатель
            // стоит над центром карточки, сработает один раз ровно по истечении удержания.
            holdTimer.current = setTimeout(() => {
              holdTimer.current = null;
              evaluate();
            }, Math.ceil(pendingHold.remainingMs));
          }
        };
        // Троттлинг до 1 кадра rAF: не вызываем elementsFromPoint + getBoundingClientRect
        // синхронно на каждом pointermove/onDragMove.
        if (evalFrameRef.current === null) {
          evalFrameRef.current = requestAnimationFrame(() => {
            evalFrameRef.current = null;
            evaluate();
          });
        }
      },
      finishDrag() {
        if (evalFrameRef.current !== null) {
          cancelAnimationFrame(evalFrameRef.current);
          evalFrameRef.current = null;
        }
        if (holdTimer.current) {
          clearTimeout(holdTimer.current);
          holdTimer.current = null;
        }
        holdCandidateRef.current = null;
        activeTaskIdRef.current = null;
        stopPointer.current?.();
        stopPointer.current = null;
        pointer.current = null;
        const armed = armedRef.current;
        armedRef.current = null;
        tracker.current.reset();
        setArmedId(null);
        return armed;
      },
      request(source, target) {
        if (source.id === target.id) return;
        if (WORKER_STATUSES.includes(source.status) || WORKER_STATUSES.includes(target.status)) {
          fail(target, 'Задача сейчас в работе у воркера');
          return;
        }
        setPending({ source, target });
      },
      confirm() {
        if (!pending) return;
        setPending(null);
        run(pending.source, pending.target);
      },
      cancel() {
        setPending(null);
      },
      clearFailed(taskId) {
        if (statesRef.current.get(taskId)?.kind === 'failed') setState(taskId, null);
      },
    }),
    [armedId, fail, pending, run, setState, states],
  );
}
