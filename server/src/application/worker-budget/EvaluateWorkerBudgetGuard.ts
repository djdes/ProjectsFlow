import { ProjectNotFoundError } from '../../domain/project/errors.js';
import { TaskNotFoundError } from '../../domain/task/errors.js';
import {
  evaluateTaskBudgetGuard,
  resolveRecommendedModelRoute,
  type RecommendedModelRoute,
  type TaskBudgetBlockReason,
} from '../../domain/worker-budget/WorkerBudget.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { WorkerBudgetRepository } from './WorkerBudgetRepository.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly comments: TaskCommentRepository;
  readonly budgets: WorkerBudgetRepository;
  readonly idGen: () => string;
  readonly now?: () => Date;
  readonly notifyTaskChanged?: (projectId: string) => void;
  readonly notifyStatusChanged?: (
    projectId: string,
    taskId: string,
    oldStatus: string,
    newStatus: string,
    actorUserId: string,
  ) => void;
  readonly notifyCommentAdded?: (
    projectId: string,
    taskId: string,
    commentId: string,
    ownerUserId: string,
    actorKind?: 'user' | 'agent' | 'system',
    agentName?: string | null,
  ) => void;
};

export type BudgetCheckOutcome =
  | {
      readonly allowed: true;
      readonly recommendedRoute: RecommendedModelRoute;
    }
  | {
      readonly allowed: false;
      readonly reason: TaskBudgetBlockReason;
      readonly message: string;
      readonly recommendedRoute: RecommendedModelRoute;
      readonly autoStopped: boolean;
    };

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
}

export class EvaluateWorkerBudgetGuard {
  constructor(private readonly deps: Deps) {}

  async execute(
    projectId: string,
    userId: string,
    taskId: string,
  ): Promise<BudgetCheckOutcome> {
    const project = await this.deps.projects.getById(projectId);
    if (!project) throw new ProjectNotFoundError();
    if (project.dispatcherUserId !== userId) {
      await requireProjectAccess(this.deps, projectId, userId, 'delegate_task_to_agent');
    }

    const task = await this.deps.tasks.getById(taskId);
    if (!task || task.projectId !== projectId) {
      throw new TaskNotFoundError(taskId);
    }

    const policy = await this.deps.budgets.getByProject(projectId);
    const recommendedRoute = resolveRecommendedModelRoute(policy, task);

    if (!policy) {
      return { allowed: true, recommendedRoute };
    }

    const now = this.deps.now ? this.deps.now() : new Date();
    const [taskUsage, projectTodayCostUsd] = await Promise.all([
      this.deps.budgets.getTaskUsage(taskId),
      this.deps.budgets.getProjectSpendSince(projectId, startOfUtcDay(now)),
    ]);

    const verdict = evaluateTaskBudgetGuard(policy, {
      taskCostUsd: taskUsage.totalCostUsd,
      taskAttempts: taskUsage.attemptsCount,
      projectTodayCostUsd,
    });

    if (verdict.allowed) {
      return { allowed: true, recommendedRoute };
    }

    let autoStopped = false;
    if (
      policy.autoStopAction === 'awaiting_clarification' &&
      task.status !== 'awaiting_clarification'
    ) {
      const oldStatus = task.status;
      await this.deps.tasks.update(
        taskId,
        { status: 'awaiting_clarification' },
        userId,
      );
      this.deps.notifyStatusChanged?.(projectId, taskId, oldStatus, 'awaiting_clarification', userId);
      this.deps.notifyTaskChanged?.(projectId);

      const commentBody = [
        `Авто-стоп воркера: ${verdict.message}`,
        'Задача переведена в «На уточнении». Повысить лимит в настройках бюджета воркера проекта или продолжить выполнение?',
      ].join('\n\n');

      const comment = await this.deps.comments.create({
        id: this.deps.idGen(),
        taskId,
        ownerUserId: userId,
        body: commentBody,
        actorKind: 'system',
        agentName: null,
        notifyMode: 'all',
      });
      this.deps.notifyCommentAdded?.(projectId, taskId, comment.id, userId, 'system', null);
      autoStopped = true;
    }

    return {
      allowed: false,
      reason: verdict.reason,
      message: verdict.message,
      recommendedRoute,
      autoStopped,
    };
  }
}
