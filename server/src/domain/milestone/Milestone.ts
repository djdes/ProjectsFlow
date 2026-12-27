import type { TaskStatus } from '../task/Task.js';

export const MILESTONE_KINDS = ['sprint', 'milestone'] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export const MILESTONE_STATUSES = ['planned', 'active', 'completed'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export type Milestone = {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: MilestoneKind;
  readonly status: MilestoneStatus;
  readonly startDate: string | null;
  readonly dueDate: string | null;
  readonly isPublic: boolean;
  readonly sortOrder: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
};

export type MilestoneProgress = {
  readonly total: number;
  readonly done: number;
  readonly inProgress: number;
  readonly progressPercent: number;
  readonly aiCompletedCount: number;
  readonly humanCompletedCount: number;
};

export type MilestoneWithProgress = Milestone & {
  readonly progress: MilestoneProgress;
};

export type MilestoneTaskLike = {
  readonly milestoneId?: string | null;
  readonly status: TaskStatus;
  readonly statusBeforeDone?: TaskStatus | null;
};

// Statuses belonging to the autonomous AI worker pipeline (todo -> in_progress ->
// awaiting_clarification / pending_approval -> done). Tasks completed from these
// stages count toward AI velocity; manual/backlog/custom completions count as human.
const AI_PIPELINE_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'todo',
  'in_progress',
  'awaiting_clarification',
  'pending_approval',
]);

const IN_PROGRESS_STATUSES: ReadonlySet<TaskStatus> = new Set<TaskStatus>([
  'in_progress',
  'awaiting_clarification',
  'pending_approval',
]);

export function isMilestoneKind(value: unknown): value is MilestoneKind {
  return value === 'sprint' || value === 'milestone';
}

export function isMilestoneStatus(value: unknown): value is MilestoneStatus {
  return value === 'planned' || value === 'active' || value === 'completed';
}

export function isValidYmdDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m! - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Pure progress & velocity aggregator for a single sprint/milestone.
 * Filters `tasks` to those assigned to `milestone.id` so callers can pass
 * either the full project task list or a pre-filtered slice.
 */
export function computeMilestoneProgress(
  milestone: Pick<Milestone, 'id'>,
  tasks: readonly MilestoneTaskLike[],
): MilestoneProgress {
  let total = 0;
  let done = 0;
  let inProgress = 0;
  let aiCompletedCount = 0;
  let humanCompletedCount = 0;

  for (const task of tasks) {
    if (task.milestoneId !== milestone.id) continue;
    total += 1;
    if (task.status === 'done') {
      done += 1;
      if (task.statusBeforeDone && AI_PIPELINE_STATUSES.has(task.statusBeforeDone)) {
        aiCompletedCount += 1;
      } else {
        humanCompletedCount += 1;
      }
    } else if (IN_PROGRESS_STATUSES.has(task.status)) {
      inProgress += 1;
    }
  }

  const progressPercent = total === 0 ? 0 : Math.round((done / total) * 100);
  return {
    total,
    done,
    inProgress,
    progressPercent,
    aiCompletedCount,
    humanCompletedCount,
  };
}

export class MilestoneNotFoundError extends Error {
  readonly code = 'milestone_not_found';
  constructor(id?: string) {
    super(id ? `Релиз не найден: ${id}` : 'Релиз не найден');
    this.name = 'MilestoneNotFoundError';
  }
}

export class MilestoneValidationError extends Error {
  readonly code = 'milestone_validation_error';
  constructor(message: string) {
    super(message);
    this.name = 'MilestoneValidationError';
  }
}
