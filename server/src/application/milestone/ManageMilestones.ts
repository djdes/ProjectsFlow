import {
  computeMilestoneProgress,
  isMilestoneKind,
  isMilestoneStatus,
  isValidYmdDate,
  MilestoneNotFoundError,
  MilestoneValidationError,
  type MilestoneKind,
  type MilestoneStatus,
  type MilestoneWithProgress,
} from '../../domain/milestone/Milestone.js';
import { requireProjectAccess, type ProjectAccessDeps } from '../project/projectAccess.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { MilestoneRepository, UpdateMilestoneRecord } from './MilestoneRepository.js';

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

type Deps = ProjectAccessDeps & {
  readonly milestones: MilestoneRepository;
  readonly tasks: Pick<TaskRepository, 'listByProject'>;
  readonly idGen: () => string;
};

const MAX_TITLE_LENGTH = 160;
const MAX_DESCRIPTION_LENGTH = 4000;

function normalizeTitle(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new MilestoneValidationError('Введите название релиза или спринта');
  if (trimmed.length > MAX_TITLE_LENGTH) {
    throw new MilestoneValidationError(`Название не должно превышать ${MAX_TITLE_LENGTH} символов`);
  }
  return trimmed;
}

function normalizeDescription(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    throw new MilestoneValidationError(
      `Описание не должно превышать ${MAX_DESCRIPTION_LENGTH} символов`,
    );
  }
  return trimmed;
}

function validateDate(raw: string | null | undefined, label: string): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (!isValidYmdDate(raw)) {
    throw new MilestoneValidationError(`Некорректная дата (${label})`);
  }
  return raw;
}

function assertDateOrder(startDate: string | null, dueDate: string | null): void {
  if (startDate && dueDate && startDate > dueDate) {
    throw new MilestoneValidationError('Дата начала не может быть позже даты завершения');
  }
}

export class ManageMilestones {
  constructor(private readonly deps: Deps) {}

  async list(projectId: string, userId: string): Promise<MilestoneWithProgress[]> {
    await requireProjectAccess(this.deps, projectId, userId, 'read_project');
    const [milestones, tasks] = await Promise.all([
      this.deps.milestones.listByProject(projectId),
      this.deps.tasks.listByProject(projectId),
    ]);
    return milestones.map((milestone) => ({
      ...milestone,
      progress: computeMilestoneProgress(milestone, tasks),
    }));
  }

  async create(
    projectId: string,
    userId: string,
    input: CreateMilestoneInput,
  ): Promise<MilestoneWithProgress> {
    await requireProjectAccess(this.deps, projectId, userId, 'update_project');
    const title = normalizeTitle(input.title);
    const description = normalizeDescription(input.description);
    const kind: MilestoneKind = input.kind ?? 'milestone';
    if (!isMilestoneKind(kind)) {
      throw new MilestoneValidationError('Некорректный тип релиза');
    }
    const status: MilestoneStatus = input.status ?? 'active';
    if (!isMilestoneStatus(status)) {
      throw new MilestoneValidationError('Некорректный статус релиза');
    }
    const startDate = validateDate(input.startDate, 'начала');
    const dueDate = validateDate(input.dueDate, 'завершения');
    assertDateOrder(startDate, dueDate);

    const created = await this.deps.milestones.create({
      id: this.deps.idGen(),
      projectId,
      title,
      description,
      kind,
      status,
      startDate,
      dueDate,
      isPublic: Boolean(input.isPublic),
      sortOrder: input.sortOrder,
    });
    return {
      ...created,
      progress: computeMilestoneProgress(created, []),
    };
  }

  async update(
    projectId: string,
    userId: string,
    milestoneId: string,
    input: UpdateMilestoneInput,
  ): Promise<MilestoneWithProgress> {
    await requireProjectAccess(this.deps, projectId, userId, 'update_project');
    const existing = await this.deps.milestones.getById(milestoneId);
    if (!existing || existing.projectId !== projectId) {
      throw new MilestoneNotFoundError(milestoneId);
    }

    const patch: { -readonly [K in keyof UpdateMilestoneRecord]: UpdateMilestoneRecord[K] } = {};
    if (input.title !== undefined) patch.title = normalizeTitle(input.title);
    if (input.description !== undefined) patch.description = normalizeDescription(input.description);
    if (input.kind !== undefined) {
      if (!isMilestoneKind(input.kind)) {
        throw new MilestoneValidationError('Некорректный тип релиза');
      }
      patch.kind = input.kind;
    }
    if (input.status !== undefined) {
      if (!isMilestoneStatus(input.status)) {
        throw new MilestoneValidationError('Некорректный статус релиза');
      }
      patch.status = input.status;
    }
    if (input.startDate !== undefined) patch.startDate = validateDate(input.startDate, 'начала');
    if (input.dueDate !== undefined) patch.dueDate = validateDate(input.dueDate, 'завершения');
    if (input.isPublic !== undefined) patch.isPublic = Boolean(input.isPublic);
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

    const nextStart = patch.startDate !== undefined ? patch.startDate : existing.startDate;
    const nextDue = patch.dueDate !== undefined ? patch.dueDate : existing.dueDate;
    assertDateOrder(nextStart, nextDue);

    const updated = await this.deps.milestones.update(milestoneId, patch);
    if (!updated) throw new MilestoneNotFoundError(milestoneId);
    const tasks = await this.deps.tasks.listByProject(projectId);
    return {
      ...updated,
      progress: computeMilestoneProgress(updated, tasks),
    };
  }

  async delete(projectId: string, userId: string, milestoneId: string): Promise<void> {
    await requireProjectAccess(this.deps, projectId, userId, 'update_project');
    const existing = await this.deps.milestones.getById(milestoneId);
    if (!existing || existing.projectId !== projectId) {
      throw new MilestoneNotFoundError(milestoneId);
    }
    await this.deps.milestones.clearTaskMilestone(projectId, milestoneId);
    await this.deps.milestones.delete(milestoneId);
  }
}
