import { useCallback, useEffect, useRef, useState } from 'react';
import { useContainer } from '@/infrastructure/di/container';
import type { TaskLiveRun } from '@/domain/live/TaskLiveTimeline';
import type { LiveEvent } from '@/domain/live/LiveEvent';
import type { LiveSessionStatus } from '@/domain/live/LiveSession';
import { onTabReturn } from '@/lib/tabReturn';
import { LIVE_CHANGED_EVENT, REALTIME_CONNECTED_EVENT } from './useNotificationStream';

function mergeEvents(previous: LiveEvent[], incoming: LiveEvent[]): LiveEvent[] {
  const bySeq = new Map(previous.map(event => [event.seq, event]));
  for (const event of incoming) bySeq.set(event.seq, event);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

function appendEvent(previous: LiveEvent[], incoming: LiveEvent): LiveEvent[] {
  const lastSeq = previous.at(-1)?.seq ?? -Infinity;
  if (incoming.seq > lastSeq) return [...previous, incoming];
  return mergeEvents(previous, [incoming]);
}

export function useTaskLiveTimeline(projectId: string, taskId: string): {
  runs: TaskLiveRun[]; loading: boolean; error: string | null;
} {
  const { liveRepository } = useContainer();
  const cache = useRef(new Map<string, TaskLiveRun>());
  const [runs, setRuns] = useState<TaskLiveRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refreshRef = useRef<() => void>(() => {});
  const runningIdRef = useRef<string | null>(null);
  const sseHealthyRef = useRef(false);
  // Runs whose stream announced the end. A refresh that read the session list before
  // the end must not show them running again (spinner flicker, stream reopened).
  const ended = useRef(new Map<string, LiveSessionStatus>());
  const snapshot = useCallback((): TaskLiveRun[] => [...cache.current.values()]
    .map(run => {
      const status = run.session.status === 'running' ? ended.current.get(run.session.id) : undefined;
      return status ? { ...run, session: { ...run.session, status } } : run;
    })
    .sort((a, b) => a.session.startedAt.getTime() - b.session.startedAt.getTime()), []);

  useEffect(() => {
    let disposed = false;
    let fetching = false;
    let refreshAgain = false;
    let hasPublished = false;
    cache.current = new Map();
    setRuns([]);
    setLoading(true);
    ended.current = new Map();
    const publish = (): void => {
      hasPublished = true;
      if (!disposed) setRuns(snapshot());
    };
    const refresh = async (): Promise<void> => {
      if (disposed) return;
      if (fetching) { refreshAgain = true; return; }
      fetching = true;
      try {
        const sessions = await liveRepository.listSessions(projectId, taskId);
        if (disposed) return;
        let changed = !hasPublished;
        // Preserve already rendered history while the next run is starting.
        for (const session of sessions) {
          const previous = cache.current.get(session.id);
          if (previous && previous.session.lastSeq >= session.lastSeq && previous.session.status === session.status) continue;
          let events: LiveEvent[] = [];
          let afterSeq = previous?.events.at(-1)?.seq ?? 0;
          for (;;) {
            const page = await liveRepository.listEvents(projectId, taskId, session.id, afterSeq, 1000);
            if (disposed) return;
            if (page.length === 0) break;
            const next = Math.max(...page.map(event => event.seq));
            if (next <= afterSeq) break;
            events = events.concat(page);
            afterSeq = next;
            if (page.length < 1000 || afterSeq >= session.lastSeq) break;
          }
          let fileDiffs = previous?.fileDiffs ?? [];
          if (session.status !== 'running' && (!previous || previous.session.status === 'running')) {
            try { fileDiffs = await liveRepository.listFileDiffs(projectId, taskId, session.id); } catch { /* Optional details. */ }
          }
          if (disposed) return;
          // SSE may have appended while the REST page was in flight.
          const currentEvents = cache.current.get(session.id)?.events ?? [];
          cache.current.set(session.id, {
            session,
            events: events.length > 0 ? mergeEvents(currentEvents, events) : currentEvents,
            fileDiffs,
          });
          changed = true;
        }
        const ids = new Set(sessions.map(session => session.id));
        for (const id of cache.current.keys()) {
          if (!ids.has(id)) {
            cache.current.delete(id);
            changed = true;
          }
        }
        if (changed) publish();
        setError(null);
      } catch {
        if (!disposed) setError('Не удалось обновить ленту. Повторяем подключение…');
      } finally {
        fetching = false;
        if (!disposed) {
          setLoading(false);
          if (refreshAgain) { refreshAgain = false; void refresh(); }
        }
      }
    };
    refreshRef.current = () => void refresh();
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ projectId?: string; taskId?: string }>).detail;
      if (event.type === LIVE_CHANGED_EVENT && (detail?.projectId !== projectId || detail.taskId !== taskId)) return;
      void refresh();
    };
    void refresh();
    // Страховочный опрос только на видимой вкладке и только когда активный запуск идёт без здорового SSE.
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (runningIdRef.current === null || sseHealthyRef.current) return;
      void refresh();
    }, 5000);
    window.addEventListener(LIVE_CHANGED_EVENT, onChanged);
    window.addEventListener(REALTIME_CONNECTED_EVENT, onChanged);
    const stopTabReturn = onTabReturn(() => void refresh());
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener(LIVE_CHANGED_EVENT, onChanged);
      window.removeEventListener(REALTIME_CONNECTED_EVENT, onChanged);
      stopTabReturn();
    };
  }, [projectId, taskId, liveRepository, snapshot]);

  const latestRun = runs.at(-1);
  const runningId = latestRun?.session.status === 'running' ? latestRun.session.id : null;
  useEffect(() => {
    runningIdRef.current = runningId;
  }, [runningId]);
  useEffect(() => {
    if (!runningId) {
      sseHealthyRef.current = false;
      return;
    }
    let disposed = false;
    let source: EventSource | null = null;
    let retry: number | undefined;
    let flushFrame: number | null = null;
    const scheduleFlush = (): void => {
      if (flushFrame !== null) return;
      flushFrame = requestAnimationFrame(() => {
        flushFrame = null;
        if (!disposed) setRuns(snapshot());
      });
    };
    const open = (): void => {
      if (disposed) return;
      const afterSeq = cache.current.get(runningId)?.events.at(-1)?.seq ?? 0;
      source = new EventSource(`/api/projects/${projectId}/tasks/${taskId}/live/sessions/${runningId}/stream?afterSeq=${afterSeq}`, { withCredentials: true });
      source.onopen = () => {
        sseHealthyRef.current = true;
      };
      source.addEventListener('live', event => {
        if (disposed) return;
        sseHealthyRef.current = true;
        try {
          const dto = JSON.parse((event as MessageEvent).data) as Omit<LiveEvent, 'createdAt'> & { createdAt: string };
          const run = cache.current.get(runningId);
          if (!run) return;
          cache.current.set(runningId, {
            ...run,
            events: appendEvent(run.events, { ...dto, createdAt: new Date(dto.createdAt) }),
          });
          scheduleFlush();
        } catch { /* Malformed event: the next REST refresh recovers the tail. */ }
      });
      source.addEventListener('live_end', event => {
        if (disposed) return;
        sseHealthyRef.current = false;
        if (flushFrame !== null) {
          cancelAnimationFrame(flushFrame);
          flushFrame = null;
        }
        let status: LiveSessionStatus = 'completed';
        try { status = JSON.parse((event as MessageEvent).data).status ?? status; } catch { /* Refresh below. */ }
        ended.current.set(runningId, status === 'running' ? 'completed' : status);
        setRuns(snapshot());
        source?.close();
        refreshRef.current();
      });
      source.onerror = () => {
        sseHealthyRef.current = false;
        source?.close();
        if (!disposed) retry = window.setTimeout(open, 1500);
      };
    };
    open();
    return () => {
      disposed = true;
      sseHealthyRef.current = false;
      if (flushFrame !== null) cancelAnimationFrame(flushFrame);
      source?.close();
      window.clearTimeout(retry);
    };
  }, [projectId, taskId, runningId, snapshot]);
  return { runs, loading, error };
}
