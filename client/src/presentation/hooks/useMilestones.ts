import { useCallback, useEffect, useState } from 'react';
import { useContainer } from '@/infrastructure/di/container';
import type { MilestoneWithProgress } from '@/domain/milestone/Milestone';
import type {
  CreateMilestoneInput,
  UpdateMilestoneInput,
} from '@/application/milestone/MilestoneRepository';
import {
  PROJECT_CHANGED_EVENT,
  TASK_CHANGED_EVENT,
} from '@/presentation/hooks/useNotificationStream';

export type UseMilestones = {
  readonly milestones: MilestoneWithProgress[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly refetch: () => Promise<void>;
  readonly create: (input: CreateMilestoneInput) => Promise<MilestoneWithProgress>;
  readonly update: (
    milestoneId: string,
    input: UpdateMilestoneInput,
  ) => Promise<MilestoneWithProgress>;
  readonly remove: (milestoneId: string) => Promise<void>;
};

export function useMilestones(projectId: string): UseMilestones {
  const { milestoneRepository } = useContainer();
  const [milestones, setMilestones] = useState<MilestoneWithProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async (): Promise<void> => {
    try {
      const list = await milestoneRepository.list(projectId);
      setMilestones(list);
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'Не удалось загрузить релизы');
    } finally {
      setLoading(false);
    }
  }, [milestoneRepository, projectId]);

  useEffect(() => {
    setLoading(true);
    void refetch();
  }, [refetch]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onChanged = (e: Event): void => {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== projectId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refetch(), 300);
    };
    window.addEventListener(PROJECT_CHANGED_EVENT, onChanged);
    window.addEventListener(TASK_CHANGED_EVENT, onChanged);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener(PROJECT_CHANGED_EVENT, onChanged);
      window.removeEventListener(TASK_CHANGED_EVENT, onChanged);
    };
  }, [projectId, refetch]);

  const create = useCallback(
    async (input: CreateMilestoneInput): Promise<MilestoneWithProgress> => {
      const created = await milestoneRepository.create(projectId, input);
      setMilestones((prev) => [...prev, created]);
      return created;
    },
    [milestoneRepository, projectId],
  );

  const update = useCallback(
    async (
      milestoneId: string,
      input: UpdateMilestoneInput,
    ): Promise<MilestoneWithProgress> => {
      const updated = await milestoneRepository.update(projectId, milestoneId, input);
      setMilestones((prev) => prev.map((m) => (m.id === milestoneId ? updated : m)));
      return updated;
    },
    [milestoneRepository, projectId],
  );

  const remove = useCallback(
    async (milestoneId: string): Promise<void> => {
      await milestoneRepository.remove(projectId, milestoneId);
      setMilestones((prev) => prev.filter((m) => m.id !== milestoneId));
    },
    [milestoneRepository, projectId],
  );

  return { milestones, loading, error, refetch, create, update, remove };
}
