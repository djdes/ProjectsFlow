import {
  computeWorkerAnalytics,
  type WorkerAnalyticsMetrics,
} from '../../domain/worker-budget/WorkerBudget.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { WorkerBudgetRepository } from './WorkerBudgetRepository.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly budgets: WorkerBudgetRepository;
  readonly now?: () => Date;
};

export type ProjectWorkerAnalytics = WorkerAnalyticsMetrics & {
  readonly days: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function normalizeAnalyticsDays(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw)) return 30;
  const rounded = Math.round(raw);
  if (rounded <= 7) return 7;
  if (rounded <= 30) return 30;
  return 90;
}

export class GetWorkerAnalytics {
  constructor(private readonly deps: Deps) {}

  async execute(
    projectId: string,
    userId: string,
    daysRaw?: number,
  ): Promise<ProjectWorkerAnalytics> {
    await requireProjectAccess(this.deps, projectId, userId, 'read_project_data');

    const days = normalizeAnalyticsDays(daysRaw);
    const now = this.deps.now ? this.deps.now() : new Date();
    const since = new Date(now.getTime() - days * DAY_MS);

    const [sessions, allTasks] = await Promise.all([
      this.deps.budgets.listProjectSessionsSince(projectId, since),
      this.deps.tasks.listByProject(projectId),
    ]);

    const sessionTaskIds = new Set(sessions.map((s) => s.taskId));
    const windowedTasks = allTasks.filter(
      (task) => task.updatedAt >= since || sessionTaskIds.has(task.id),
    );

    const metrics = computeWorkerAnalytics(sessions, windowedTasks);
    return {
      days,
      ...metrics,
    };
  }
}
