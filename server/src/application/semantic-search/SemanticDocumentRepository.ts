import type {
  SemanticDocument,
  SemanticEntityKind,
} from '../../domain/semantic-search/SemanticDocument.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';

export type UpsertSemanticDocumentInput = {
  readonly id: string;
  readonly projectId: string;
  readonly entityKind: SemanticEntityKind;
  readonly entityId: string;
  readonly title: string;
  readonly bodyText: string;
  readonly tokensJson: string;
  readonly contentHash: string;
};

export type SemanticDocumentHashEntry = {
  readonly entityKind: SemanticEntityKind;
  readonly entityId: string;
  readonly contentHash: string;
  readonly updatedAt: Date;
};

export interface SemanticDocumentRepository {
  listByProjects(
    projectIds: readonly string[],
    kinds?: readonly SemanticEntityKind[],
  ): Promise<SemanticDocument[]>;
  listHashesByProject(projectId: string): Promise<SemanticDocumentHashEntry[]>;
  upsertBatch(docs: readonly UpsertSemanticDocumentInput[]): Promise<void>;
  deleteMissingForProject(
    projectId: string,
    kind: SemanticEntityKind,
    keepEntityIds: readonly string[],
  ): Promise<void>;
}

// Batch reader for task comments across all tasks of a project (avoids N+1 queries on index refresh).
export interface SemanticCommentSource {
  listByTaskIds(taskIds: readonly string[]): Promise<TaskComment[]>;
}
