import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import {
  semanticDocuments,
  taskComments,
  type SemanticDocumentRow,
  type TaskCommentRow,
} from '../db/schema.js';
import type {
  SemanticDocument,
  SemanticEntityKind,
} from '../../domain/semantic-search/SemanticDocument.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import type {
  SemanticCommentSource,
  SemanticDocumentHashEntry,
  SemanticDocumentRepository,
  UpsertSemanticDocumentInput,
} from '../../application/semantic-search/SemanticDocumentRepository.js';

const UPSERT_CHUNK_SIZE = 100;

function toDocument(row: SemanticDocumentRow): SemanticDocument {
  return {
    id: row.id,
    projectId: row.projectId,
    entityKind: row.entityKind as SemanticEntityKind,
    entityId: row.entityId,
    title: row.title,
    bodyText: row.bodyText,
    tokensJson: row.tokensJson,
    contentHash: row.contentHash,
    updatedAt: row.updatedAt,
  };
}

function toComment(row: TaskCommentRow): TaskComment {
  return {
    id: row.id,
    taskId: row.taskId,
    ownerUserId: row.ownerUserId,
    body: row.body,
    actorKind: (row.actorKind as TaskComment['actorKind']) ?? 'user',
    agentName: row.agentName ?? null,
    notifyMode: (row.notifyMode as TaskComment['notifyMode']) ?? 'all',
    replyToCommentId: row.replyToCommentId ?? null,
    quotedText: row.quotedText ?? null,
    mergedFromTaskId: row.mergedFromTaskId ?? null,
    mergedFromLabel: row.mergedFromLabel ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleSemanticDocumentRepository
  implements SemanticDocumentRepository, SemanticCommentSource
{
  constructor(private readonly db: Database) {}

  async listByProjects(
    projectIds: readonly string[],
    kinds?: readonly SemanticEntityKind[],
  ): Promise<SemanticDocument[]> {
    if (projectIds.length === 0) return [];
    const conditions = [inArray(semanticDocuments.projectId, [...projectIds])];
    if (kinds && kinds.length > 0) {
      conditions.push(inArray(semanticDocuments.entityKind, [...kinds]));
    }
    const rows = await this.db
      .select()
      .from(semanticDocuments)
      .where(and(...conditions));
    return rows.map(toDocument);
  }

  async listHashesByProject(projectId: string): Promise<SemanticDocumentHashEntry[]> {
    const rows = await this.db
      .select({
        entityKind: semanticDocuments.entityKind,
        entityId: semanticDocuments.entityId,
        contentHash: semanticDocuments.contentHash,
        updatedAt: semanticDocuments.updatedAt,
      })
      .from(semanticDocuments)
      .where(eq(semanticDocuments.projectId, projectId));
    return rows.map((r) => ({
      entityKind: r.entityKind as SemanticEntityKind,
      entityId: r.entityId,
      contentHash: r.contentHash,
      updatedAt: r.updatedAt,
    }));
  }

  async upsertBatch(docs: readonly UpsertSemanticDocumentInput[]): Promise<void> {
    if (docs.length === 0) return;
    for (let i = 0; i < docs.length; i += UPSERT_CHUNK_SIZE) {
      const chunk = docs.slice(i, i + UPSERT_CHUNK_SIZE);
      await this.db
        .insert(semanticDocuments)
        .values(
          chunk.map((doc) => ({
            id: doc.id,
            projectId: doc.projectId,
            entityKind: doc.entityKind,
            entityId: doc.entityId,
            title: doc.title,
            bodyText: doc.bodyText,
            tokensJson: doc.tokensJson,
            contentHash: doc.contentHash,
          })),
        )
        .onDuplicateKeyUpdate({
          // MariaDB requires VALUES(col) syntax (not MySQL 8 AS new).
          set: {
            title: sql`values(${semanticDocuments.title})`,
            bodyText: sql`values(${semanticDocuments.bodyText})`,
            tokensJson: sql`values(${semanticDocuments.tokensJson})`,
            contentHash: sql`values(${semanticDocuments.contentHash})`,
          },
        });
    }
  }

  async deleteMissingForProject(
    projectId: string,
    kind: SemanticEntityKind,
    keepEntityIds: readonly string[],
  ): Promise<void> {
    if (keepEntityIds.length === 0) {
      await this.db
        .delete(semanticDocuments)
        .where(
          and(
            eq(semanticDocuments.projectId, projectId),
            eq(semanticDocuments.entityKind, kind),
          ),
        );
      return;
    }
    await this.db
      .delete(semanticDocuments)
      .where(
        and(
          eq(semanticDocuments.projectId, projectId),
          eq(semanticDocuments.entityKind, kind),
          notInArray(semanticDocuments.entityId, [...keepEntityIds]),
        ),
      );
  }

  async listByTaskIds(taskIds: readonly string[]): Promise<TaskComment[]> {
    if (taskIds.length === 0) return [];
    const rows = await this.db
      .select()
      .from(taskComments)
      .where(inArray(taskComments.taskId, [...taskIds]))
      .orderBy(asc(taskComments.createdAt));
    return rows.map(toComment);
  }
}
