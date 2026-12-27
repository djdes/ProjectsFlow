import { useCallback, useEffect, useState } from 'react';
import type { ProjectDependencies, TaskBlockedState } from '@/domain/task/TaskDependency';
import { useContainer } from '@/infrastructure/di/container';
import {
  REALTIME_CONNECTED_EVENT,
  TASK_CHANGED_EVENT,
} from './useNotificationStream';

export const TASK_DEPENDENCIES_CHANGED_EVENT = 'pf:task-dependencies-changed';

export function emitTaskDependenciesChanged(projectId: string): void {
  try {
    window.dispatchEvent(
      new CustomEvent(TASK_DEPENDENCIES_CHANGED_EVENT, { detail: { projectId } }),
    );
  } catch {
    /* среда без window — no-op */
  }
}

const EMPTY_BLOCKED: Readonly<Record<string, TaskBlockedState>> = {};

export function useProjectDependencies(projectId: string | null | undefined): {
  readonly blockedByTaskId: Readonly<Record<string, TaskBlockedState>>;
  readonly edges: ProjectDependencies['edges'];
  readonly refetch: () => void;
} {
  const { taskDependencyRepository } = useContainer();
  const [data, setData] = useState<ProjectDependencies>({
    edges: [],
    blockedByTaskId: EMPTY_BLOCKED,
  });

  const load = useCallback(() => {
    if (!projectId) {
      setData({ edges: [], blockedByTaskId: EMPTY_BLOCKED });
      return;
    }
    let cancelled = false;
    void taskDependencyRepository
      .getForProject(projectId)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        /* best-effort: не ломаем доску при временной ошибке */
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, taskDependencyRepository]);

  useEffect(() => {
    const cancel = load();
    return () => cancel?.();
  }, [load]);

  useEffect(() => {
    if (!projectId) return;
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== projectId) return;
      void taskDependencyRepository
        .getForProject(projectId)
        .then((res) => setData(res))
        .catch(() => {});
    };
    window.addEventListener(TASK_CHANGED_EVENT, onChanged);
    window.addEventListener(TASK_DEPENDENCIES_CHANGED_EVENT, onChanged);
    window.addEventListener(REALTIME_CONNECTED_EVENT, onChanged);
    return () => {
      window.removeEventListener(TASK_CHANGED_EVENT, onChanged);
      window.removeEventListener(TASK_DEPENDENCIES_CHANGED_EVENT, onChanged);
      window.removeEventListener(REALTIME_CONNECTED_EVENT, onChanged);
    };
  }, [projectId, taskDependencyRepository]);

  return {
    blockedByTaskId: data.blockedByTaskId,
    edges: data.edges,
    refetch: load,
  };
}
