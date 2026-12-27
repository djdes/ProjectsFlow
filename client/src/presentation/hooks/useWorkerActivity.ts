import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { LiveRepository } from '@/application/live/LiveRepository';
import type { TaskWorkerActivity } from '@/domain/live/TaskWorkerActivity';
import { useContainer } from '@/infrastructure/di/container';
import { useCurrentUser } from './useCurrentUser';
import { onTabReturn } from '@/lib/tabReturn';
import { LIVE_CHANGED_EVENT, REALTIME_CONNECTED_EVENT, TASK_CHANGED_EVENT } from './useNotificationStream';

// Activity follows realtime events (start, finish, reconnect); the poll is only a safety net.
const SAFETY_POLL_MS = 60_000;
// Cards unmount on a section switch and mount again a moment later: the store stays live (and
// keeps following events) for a while, so coming back reads nothing from the network.
const KEEP_ALIVE_MS = 30_000;
const REALTIME_DEBOUNCE_MS = 250;

function sameActivity(a: TaskWorkerActivity | undefined, b: TaskWorkerActivity): boolean {
  return (
    a !== undefined &&
    a.taskId === b.taskId &&
    a.state === b.state &&
    a.sessionId === b.sessionId &&
    a.questionCommentId === b.questionCommentId
  );
}

function activityStore(repository: LiveRepository, projectId: string) {
  let snapshot: ReadonlyMap<string, TaskWorkerActivity> | undefined;
  const listeners = new Set<() => void>();
  let revision = 0;
  let active = false;
  let inFlight = false;
  let queued = false;
  let timer: number | undefined;
  let debounceTimer: number | undefined;
  let teardown: number | undefined;
  let stopTabReturn: (() => void) | null = null;

  const publish = (rows: ReadonlyMap<string, TaskWorkerActivity>): void => {
    // Reuse previous TaskWorkerActivity object references for unchanged tasks so per-task
    // useSyncExternalStore selectors stay referentially equal and unaffected cards skip re-render.
    const prev = snapshot;
    const stabilized = new Map<string, TaskWorkerActivity>();
    let changed = prev === undefined || prev.size !== rows.size;
    for (const [taskId, next] of rows) {
      const existing = prev?.get(taskId);
      if (sameActivity(existing, next)) {
        stabilized.set(taskId, existing!);
      } else {
        stabilized.set(taskId, next);
        changed = true;
      }
    }
    if (!changed) return;
    snapshot = stabilized;
    for (const listener of listeners) listener();
  };

  const refresh = (): void => {
    if (inFlight) {
      queued = true;
      return;
    }
    inFlight = true;
    queued = false;
    const request = ++revision;
    void repository.listTaskActivity(projectId).then((rows) => {
      if (active && request === revision) publish(new Map(rows.map((row) => [row.taskId, row])));
    }).catch(() => { /* Keep the last confirmed activity until reconnect. */ }).finally(() => {
      inFlight = false;
      if (active && queued) {
        queued = false;
        refresh();
      }
    });
  };

  const scheduleRefresh = (): void => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = undefined;
      refresh();
    }, REALTIME_DEBOUNCE_MS);
  };

  const onLive = (event: Event): void => {
    const detail = (event as CustomEvent<{ projectId?: string; taskId?: string; status?: string }>).detail;
    if (detail?.projectId !== projectId || !detail.taskId) return;
    ++revision;
    const next = new Map(snapshot);
    if (detail.status === 'running') next.set(detail.taskId, { taskId: detail.taskId, state: 'running', sessionId: null, questionCommentId: null });
    else if (detail.status === 'failed' || detail.status === 'timeout') next.set(detail.taskId, { taskId: detail.taskId, state: 'error', sessionId: null, questionCommentId: null });
    else next.delete(detail.taskId);
    publish(next);
    scheduleRefresh();
  };

  const onTaskChanged = (event: Event): void => {
    if ((event as CustomEvent<{ projectId?: string }>).detail?.projectId === projectId) refresh();
  };

  const onPoll = (): void => {
    if (!document.hidden) refresh();
  };

  return {
    getTaskSnapshot: (taskId: string): TaskWorkerActivity | null | undefined =>
      snapshot === undefined ? undefined : snapshot.get(taskId) ?? null,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        if (teardown !== undefined) {
          window.clearTimeout(teardown);
          teardown = undefined;
        } else {
          active = true;
          refresh();
          timer = window.setInterval(onPoll, SAFETY_POLL_MS);
          window.addEventListener(LIVE_CHANGED_EVENT, onLive);
          window.addEventListener(TASK_CHANGED_EVENT, onTaskChanged);
          window.addEventListener(REALTIME_CONNECTED_EVENT, refresh);
          stopTabReturn = onTabReturn(refresh);
        }
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        teardown = window.setTimeout(() => {
          teardown = undefined;
          if (listeners.size > 0) return;
          active = false;
          ++revision;
          snapshot = undefined;
          window.clearInterval(timer);
          window.clearTimeout(debounceTimer);
          debounceTimer = undefined;
          window.removeEventListener(LIVE_CHANGED_EVENT, onLive);
          window.removeEventListener(TASK_CHANGED_EVENT, onTaskChanged);
          window.removeEventListener(REALTIME_CONNECTED_EVENT, refresh);
          stopTabReturn?.();
          stopTabReturn = null;
        }, KEEP_ALIVE_MS);
      };
    },
  };
}

// One snapshot/request per project and account, shared by every visible card.
const stores = new WeakMap<LiveRepository, Map<string, ReturnType<typeof activityStore>>>();
export function useTaskWorkerActivity(projectId: string, taskId: string): TaskWorkerActivity | null | undefined {
  const { liveRepository } = useContainer();
  const { user } = useCurrentUser();
  const store = useMemo(() => {
    let byProject = stores.get(liveRepository);
    if (!byProject) { byProject = new Map(); stores.set(liveRepository, byProject); }
    const key = `${user?.id ?? ''}:${projectId}`;
    let entry = byProject.get(key);
    if (!entry) { entry = activityStore(liveRepository, projectId); byProject.set(key, entry); }
    return entry;
  }, [liveRepository, projectId, user?.id]);
  const getSnapshot = useCallback(() => store.getTaskSnapshot(taskId), [store, taskId]);
  return useSyncExternalStore(store.subscribe, getSnapshot);
}

export function useWorkerActivity(projectId: string, taskId: string): boolean | undefined {
  const activity = useTaskWorkerActivity(projectId, taskId);
  return activity === undefined ? undefined : activity?.state === 'running';
}
