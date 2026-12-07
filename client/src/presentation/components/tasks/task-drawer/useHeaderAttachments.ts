import { useCallback, useEffect, useState } from 'react';
import type { TaskAttachment } from '@/domain/task/TaskAttachment';
import type { useContainer } from '@/infrastructure/di/container';
import type { TaskDrawerState } from './types';

export function useHeaderAttachments(state: TaskDrawerState | null, taskRepository: ReturnType<typeof useContainer>['taskRepository']) {
  // Cache аттачей для header-row.
  const [headerAttachments, setHeaderAttachments] = useState<TaskAttachment[]>([]);

  // Re-fetch header attachments when active task changes / commits-change tick.
  useEffect(() => {
    if (state?.mode !== 'edit') {
      setHeaderAttachments([]);
      return;
    }
    let cancelled = false;
    void taskRepository
      .listAttachments(state.task.projectId, state.task.id)
      .then((list) => {
        if (!cancelled) setHeaderAttachments(list);
      })
      .catch(() => {
        /* tolerate — header-row не критичен */
      });
    return () => {
      cancelled = true;
    };
  }, [state, taskRepository]);

  const refetchHeaderAttachments = useCallback((): void => {
    if (state?.mode !== 'edit') return;
    const { projectId, id } = state.task;
    void taskRepository.listAttachments(projectId, id).then(setHeaderAttachments).catch(() => undefined);
  }, [state, taskRepository]);
  return { headerAttachments, refetchHeaderAttachments };
}

