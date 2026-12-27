import type {
  Milestone,
  MilestoneKind,
  MilestoneStatus,
} from '../../domain/milestone/Milestone.js';

export type CreateMilestoneRecord = {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: MilestoneKind;
  readonly status: MilestoneStatus;
  readonly startDate: string | null;
  readonly dueDate: string | null;
  readonly isPublic: boolean;
  readonly sortOrder?: number;
};

export type UpdateMilestoneRecord = {
  readonly title?: string;
  readonly description?: string | null;
  readonly kind?: MilestoneKind;
  readonly status?: MilestoneStatus;
  readonly startDate?: string | null;
  readonly dueDate?: string | null;
  readonly isPublic?: boolean;
  readonly sortOrder?: number;
};

export interface MilestoneRepository {
  listByProject(projectId: string): Promise<Milestone[]>;
  listPublicByProject(projectId: string): Promise<Milestone[]>;
  getById(id: string): Promise<Milestone | null>;
  create(input: CreateMilestoneRecord): Promise<Milestone>;
  update(id: string, patch: UpdateMilestoneRecord): Promise<Milestone | null>;
  delete(id: string): Promise<boolean>;
  clearTaskMilestone(projectId: string, milestoneId: string): Promise<void>;
}
