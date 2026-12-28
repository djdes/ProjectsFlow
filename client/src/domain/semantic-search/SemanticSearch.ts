import type { TaskStatus } from '@/domain/task/Task';

export type SemanticEntityKind = 'task' | 'comment' | 'kb' | 'commit';

export type SemanticSearchHit = {
  readonly entityKind: SemanticEntityKind;
  readonly entityId: string;
  readonly projectId: string;
  readonly projectName: string;
  readonly taskId?: string;
  readonly title: string;
  readonly snippet: string;
  readonly score: number;
  readonly updatedAt: string;
};

export type SemanticCitation = {
  readonly index: number;
  readonly entityKind: SemanticEntityKind;
  readonly entityId: string;
  readonly projectId: string;
  readonly projectName?: string;
  readonly taskId?: string;
  readonly title: string;
  readonly snippet: string;
};

export type SemanticAskResult = {
  readonly answer: string;
  readonly citations: readonly SemanticCitation[];
  readonly usedFallback: boolean;
};

export type DuplicateTaskCandidate = {
  readonly taskId: string;
  readonly projectId: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly snippet: string;
  readonly score: number;
};

export function semanticTargetUrl(
  item: Pick<SemanticCitation, 'entityKind' | 'entityId' | 'projectId' | 'taskId'>,
): string {
  if (item.entityKind === 'task') {
    return `/projects/${item.projectId}?task=${item.entityId}`;
  }
  if (item.entityKind === 'comment') {
    const colon = item.entityId.indexOf(':');
    const taskId = item.taskId ?? (colon > 0 ? item.entityId.slice(0, colon) : '');
    const commentId = colon > 0 ? item.entityId.slice(colon + 1) : item.entityId;
    if (taskId && commentId) {
      return `/projects/${item.projectId}?task=${taskId}#comment-${commentId}`;
    }
    if (taskId) return `/projects/${item.projectId}?task=${taskId}`;
  }
  if (item.entityKind === 'commit') {
    const colon = item.entityId.indexOf(':');
    const taskId = item.taskId ?? (colon > 0 ? item.entityId.slice(0, colon) : '');
    if (taskId) return `/projects/${item.projectId}?task=${taskId}`;
  }
  if (item.entityKind === 'kb') {
    return `/projects/${item.projectId}/kb`;
  }
  return `/projects/${item.projectId}`;
}
