export type SemanticEntityKind = 'task' | 'comment' | 'kb' | 'commit';

export const SEMANTIC_ENTITY_KINDS: readonly SemanticEntityKind[] = [
  'task',
  'comment',
  'kb',
  'commit',
];

export type SemanticTokenVector = Readonly<Record<string, number>>;

export type SemanticDocument = {
  readonly id: string;
  readonly projectId: string;
  readonly entityKind: SemanticEntityKind;
  readonly entityId: string;
  readonly title: string;
  readonly bodyText: string;
  readonly tokensJson: string;
  readonly contentHash: string;
  readonly updatedAt: Date;
};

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
  readonly status: string;
  readonly snippet: string;
  readonly score: number;
};

export function extractTaskIdFromEntity(
  entityKind: SemanticEntityKind,
  entityId: string,
): string | undefined {
  if (entityKind === 'task') return entityId;
  if (entityKind === 'comment' || entityKind === 'commit') {
    const colonIdx = entityId.indexOf(':');
    return colonIdx > 0 ? entityId.slice(0, colonIdx) : undefined;
  }
  return undefined;
}
