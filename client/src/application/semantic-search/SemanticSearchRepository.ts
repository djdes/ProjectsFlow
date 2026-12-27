import type {
  DuplicateTaskCandidate,
  SemanticAskResult,
  SemanticEntityKind,
  SemanticSearchHit,
} from '@/domain/semantic-search/SemanticSearch';

export type SemanticSearchOptions = {
  readonly projectId?: string;
  readonly limit?: number;
  readonly kinds?: readonly SemanticEntityKind[];
};

export type SemanticAskOptions = {
  readonly projectId?: string;
};

export interface SemanticSearchRepository {
  search(query: string, opts?: SemanticSearchOptions): Promise<SemanticSearchHit[]>;
  ask(question: string, opts?: SemanticAskOptions): Promise<SemanticAskResult>;
  checkDuplicates(
    projectId: string,
    text: string,
    limit?: number,
  ): Promise<DuplicateTaskCandidate[]>;
}
