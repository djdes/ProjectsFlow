import { getTableColumns, inArray, sql } from 'drizzle-orm';
import { activeTasks } from './taskSoftDelete.js';
import type { DispatchChangeReader } from '../../application/agent/GetDispatchChanges.js';
import type { Database } from '../db/index.js';
import { kbDocuments, taskComments, tasks } from '../db/schema.js';

function checked<T extends { fingerprint: string }>(rows: T[]): T[] {
  // SHA2 may return NULL for unsupported server settings or an oversized JSON value.
  if (rows.some(row => typeof row.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(row.fingerprint))) {
    throw new Error('incomplete dispatcher revision');
  }
  return rows;
}

// Keep large card descriptions and discussion bodies in MariaDB. Timestamps alone
// are insufficient for same-second updates and writes that preserve updated_at.
export class DrizzleDispatchChangeReader implements DispatchChangeReader {
  constructor(private readonly db: Database) {}

  async tasks(projectIds: string[]) {
    if (!projectIds.length) return [];
    const fields = sql.join(Object.values(getTableColumns(tasks)), sql`, `);
    const rows = await this.db.select({
      id: tasks.id,
      projectId: tasks.projectId,
      createdBy: tasks.createdBy,
      assigneeUserId: tasks.assigneeUserId,
      originWorkspaceId: tasks.originWorkspaceId,
      updatedAt: tasks.updatedAt,
      status: tasks.status,
      hasDescription: sql<number>`COALESCE(OCTET_LENGTH(${tasks.description}), 0) > 0`,
      fingerprint: sql<string>`SHA2(JSON_ARRAY(
        ${fields},
        (SELECT COUNT(*) FROM task_attachments a WHERE a.task_id = tasks.id AND a.comment_id IS NULL),
        (SELECT COUNT(*) FROM task_commits tc WHERE tc.task_id = tasks.id),
        (SELECT COUNT(*) FROM task_comments c WHERE c.task_id = tasks.id)
      ), 256)`,
    }).from(tasks).where(activeTasks(inArray(tasks.projectId, projectIds)));
    return checked(rows).map(({ assigneeUserId, hasDescription, ...row }) => ({
      ...row, assignee: { userId: assigneeUserId }, hasDescription: Number(hasDescription) > 0,
    }));
  }

  async comments(taskIds: string[]) {
    if (!taskIds.length) return [];
    const fields = sql.join(Object.values(getTableColumns(taskComments)), sql`, `);
    const rows = await this.db.select({
      taskId: taskComments.taskId,
      id: taskComments.id,
      updatedAt: taskComments.updatedAt,
      fingerprint: sql<string>`SHA2(JSON_ARRAY(${fields}), 256)`,
    }).from(taskComments).where(inArray(taskComments.taskId, taskIds));
    return checked(rows);
  }

  async localKb(projectIds: string[]) {
    if (!projectIds.length) return [];
    const rows = await this.db.select({
      projectId: kbDocuments.projectId, path: kbDocuments.path, sha: kbDocuments.sha,
      updatedAt: kbDocuments.updatedAt,
    }).from(kbDocuments).where(inArray(kbDocuments.projectId, projectIds));
    return rows.map(({ projectId, path, sha, updatedAt }) => ({
      projectId, file: { path, sha, updatedAt: updatedAt.toISOString() },
    }));
  }
}
