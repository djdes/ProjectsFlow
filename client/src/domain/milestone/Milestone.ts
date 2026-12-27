import type { PublicTask } from '@/domain/public/PublicBoard';

export const MILESTONE_KINDS = ['sprint', 'milestone'] as const;
export type MilestoneKind = (typeof MILESTONE_KINDS)[number];

export const MILESTONE_STATUSES = ['planned', 'active', 'completed'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const MILESTONE_KIND_LABELS: Record<MilestoneKind, string> = {
  milestone: 'Релиз',
  sprint: 'Спринт',
};

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = {
  planned: 'Запланирован',
  active: 'Активный',
  completed: 'Завершён',
};

export type MilestoneProgress = {
  readonly total: number;
  readonly done: number;
  readonly inProgress: number;
  readonly progressPercent: number;
  readonly aiCompletedCount: number;
  readonly humanCompletedCount: number;
};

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

export type MilestoneWithProgress = Milestone & {
  readonly progress: MilestoneProgress;
};

export type PublicRoadmapMilestone = {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: MilestoneKind;
  readonly status: MilestoneStatus;
  readonly startDate: string | null;
  readonly dueDate: string | null;
  readonly sortOrder: number;
  readonly progress: MilestoneProgress;
  readonly tasks: PublicTask[];
};

export type PublicRoadmap = {
  readonly slug: string;
  readonly milestones: PublicRoadmapMilestone[];
};
