import {
  defaultProjectWorkerBudget,
  WorkerBudgetValidationError,
  type ModelRoutingConfig,
  type ProjectWorkerBudget,
  type WorkerBudgetAutoStopAction,
} from '../../domain/worker-budget/WorkerBudget.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { WorkerBudgetRepository } from './WorkerBudgetRepository.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly budgets: WorkerBudgetRepository;
};

export type SaveWorkerBudgetInput = {
  readonly maxCostPerTaskUsd: number | null;
  readonly maxAttemptsPerTask: number | null;
  readonly dailyBudgetUsd: number | null;
  readonly autoStopAction: WorkerBudgetAutoStopAction;
  readonly modelRouting: ModelRoutingConfig | null;
};

function validateNullableMoney(value: number | null, label: string): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value) || value < 0 || value > 100_000) {
    throw new WorkerBudgetValidationError(`${label} должен быть числом от 0 до 100000`);
  }
  return Math.round(value * 10_000) / 10_000;
}

function validateNullableAttempts(value: number | null): number | null {
  if (value === null) return null;
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new WorkerBudgetValidationError('Максимум попыток на задачу должен быть целым числом от 1 до 100');
  }
  return value;
}

function normalizeModelRouting(routing: ModelRoutingConfig | null): ModelRoutingConfig | null {
  if (!routing) return null;
  const quickMaxChars =
    routing.quickMaxChars !== undefined
      ? (() => {
          if (!Number.isInteger(routing.quickMaxChars) || routing.quickMaxChars < 10 || routing.quickMaxChars > 50_000) {
            throw new WorkerBudgetValidationError(
              'Порог короткой задачи (quickMaxChars) должен быть целым числом от 10 до 50000',
            );
          }
          return routing.quickMaxChars;
        })()
      : undefined;

  const normalized: ModelRoutingConfig = {
    ...(routing.bug ? { bug: { tier: routing.bug.tier, runMode: routing.bug.runMode } } : {}),
    ...(routing.feature ? { feature: { tier: routing.feature.tier, runMode: routing.feature.runMode } } : {}),
    ...(quickMaxChars !== undefined ? { quickMaxChars } : {}),
  };

  return Object.keys(normalized).length > 0 ? normalized : null;
}

export class ManageWorkerBudget {
  constructor(private readonly deps: Deps) {}

  async get(projectId: string, userId: string): Promise<ProjectWorkerBudget> {
    await requireProjectAccess(this.deps, projectId, userId, 'read_project_data');
    const existing = await this.deps.budgets.getByProject(projectId);
    return existing ?? defaultProjectWorkerBudget(projectId);
  }

  async save(
    projectId: string,
    userId: string,
    input: SaveWorkerBudgetInput,
  ): Promise<ProjectWorkerBudget> {
    // manage_worker_budget requires 'owner' level — permits both owner and lead (ROLE_LEVEL = 2).
    await requireProjectAccess(this.deps, projectId, userId, 'manage_worker_budget');

    const maxCostPerTaskUsd = validateNullableMoney(input.maxCostPerTaskUsd, 'Лимит стоимости задачи');
    const dailyBudgetUsd = validateNullableMoney(input.dailyBudgetUsd, 'Дневной бюджет проекта');
    const maxAttemptsPerTask = validateNullableAttempts(input.maxAttemptsPerTask);
    const modelRouting = normalizeModelRouting(input.modelRouting);

    return this.deps.budgets.upsert({
      projectId,
      maxCostPerTaskUsd,
      maxAttemptsPerTask,
      dailyBudgetUsd,
      autoStopAction: input.autoStopAction,
      modelRouting,
    });
  }
}
