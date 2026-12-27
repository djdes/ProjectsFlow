import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { projectMilestones, tasks, type ProjectMilestoneRow } from '../db/schema.js';
import {
  isMilestoneKind,
  isMilestoneStatus,
  type Milestone,
} from '../../domain/milestone/Milestone.js';
import type {
  CreateMilestoneRecord,
  MilestoneRepository,
  UpdateMilestoneRecord,
} from '../../application/milestone/MilestoneRepository.js';

function toDomain(row: ProjectMilestoneRow): Milestone {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    description: row.description ?? null,
    kind: isMilestoneKind(row.kind) ? row.kind : 'milestone',
    status: isMilestoneStatus(row.status) ? row.status : 'active',
    startDate: row.startDate ?? null,
    dueDate: row.dueDate ?? null,
    isPublic: Boolean(row.isPublic),
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleMilestoneRepository implements MilestoneRepository {
  constructor(private readonly db: Database) {}

  async listByProject(projectId: string): Promise<Milestone[]> {
    const rows = await this.db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, projectId))
      .orderBy(asc(projectMilestones.sortOrder), asc(projectMilestones.createdAt));
    return rows.map(toDomain);
  }

  async listPublicByProject(projectId: string): Promise<Milestone[]> {
    const rows = await this.db
      .select()
      .from(projectMilestones)
      .where(and(eq(projectMilestones.projectId, projectId), eq(projectMilestones.isPublic, true)))
      .orderBy(asc(projectMilestones.sortOrder), asc(projectMilestones.createdAt));
    return rows.map(toDomain);
  }

  async getById(id: string): Promise<Milestone | null> {
    const rows = await this.db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.id, id))
      .limit(1);
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async create(input: CreateMilestoneRecord): Promise<Milestone> {
    let sortOrder = input.sortOrder;
    if (sortOrder === undefined) {
      const maxRows = await this.db
        .select({ max: sql<number | null>`MAX(${projectMilestones.sortOrder})` })
        .from(projectMilestones)
        .where(eq(projectMilestones.projectId, input.projectId));
      sortOrder = (maxRows[0]?.max ?? 0) + 1;
    }

    await this.db.insert(projectMilestones).values({
      id: input.id,
      projectId: input.projectId,
      title: input.title,
      description: input.description,
      kind: input.kind,
      status: input.status,
      startDate: input.startDate,
      dueDate: input.dueDate,
      isPublic: input.isPublic,
      sortOrder,
    });
    const created = await this.getById(input.id);
    if (!created) throw new Error('Failed to read back milestone after insert');
    return created;
  }

  async update(id: string, patch: UpdateMilestoneRecord): Promise<Milestone | null> {
    const set: Partial<
      Pick<
        ProjectMilestoneRow,
        | 'title'
        | 'description'
        | 'kind'
        | 'status'
        | 'startDate'
        | 'dueDate'
        | 'isPublic'
        | 'sortOrder'
      >
    > = {};
    if (patch.title !== undefined) set.title = patch.title;
    if (patch.description !== undefined) set.description = patch.description;
    if (patch.kind !== undefined) set.kind = patch.kind;
    if (patch.status !== undefined) set.status = patch.status;
    if (patch.startDate !== undefined) set.startDate = patch.startDate;
    if (patch.dueDate !== undefined) set.dueDate = patch.dueDate;
    if (patch.isPublic !== undefined) set.isPublic = patch.isPublic;
    if (patch.sortOrder !== undefined) set.sortOrder = patch.sortOrder;

    if (Object.keys(set).length > 0) {
      await this.db.update(projectMilestones).set(set).where(eq(projectMilestones.id, id));
    }
    return this.getById(id);
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db
      .delete(projectMilestones)
      .where(eq(projectMilestones.id, id));
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async clearTaskMilestone(projectId: string, milestoneId: string): Promise<void> {
    await this.db
      .update(tasks)
      .set({ milestoneId: null })
      .where(and(eq(tasks.projectId, projectId), eq(tasks.milestoneId, milestoneId)));
  }
}
