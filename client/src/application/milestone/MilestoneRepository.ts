import type {
  MilestoneKind,
  MilestoneStatus,
  MilestoneWithProgress,
} from '@/domain/milestone/Milestone';

export type CreateMilestoneInput = {
  readonly title: string;
  readonly description?: string | null;
  readonly kind?: MilestoneKind;
  readonly status?: MilestoneStatus;
  readonly startDate?: string | null;
  readonly dueDate?: string | null;
  readonly isPublic?: boolean;
  readonly sortOrder?: number;
};

export type UpdateMilestoneInput = {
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
  list(projectId: string): Promise<MilestoneWithProgress[]>;
  create(projectId: string, input: CreateMilestoneInput): Promise<MilestoneWithProgress>;
  update(
    projectId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ): Promise<MilestoneWithProgress>;
  remove(projectId: string, milestoneId: string): Promise<void>;
}
