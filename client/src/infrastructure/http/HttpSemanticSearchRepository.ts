import type {
  DuplicateTaskCandidate,
  SemanticAskResult,
  SemanticSearchHit,
} from '@/domain/semantic-search/SemanticSearch';
import type {
  SemanticAskOptions,
  SemanticSearchOptions,
  SemanticSearchRepository,
} from '@/application/semantic-search/SemanticSearchRepository';
import { httpClient, type HttpClient } from './httpClient';

export class HttpSemanticSearchRepository implements SemanticSearchRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async search(query: string, opts?: SemanticSearchOptions): Promise<SemanticSearchHit[]> {
    const params = new URLSearchParams({ q: query });
    if (opts?.projectId) params.set('projectId', opts.projectId);
    if (opts?.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts?.kinds && opts.kinds.length > 0) params.set('kinds', opts.kinds.join(','));
    const { results } = await this.client.get<{ results: SemanticSearchHit[] }>(
      `/semantic/search?${params.toString()}`,
    );
    return Array.isArray(results) ? results : [];
  }

  async ask(question: string, opts?: SemanticAskOptions): Promise<SemanticAskResult> {
    return this.client.post<SemanticAskResult>('/semantic/ask', {
      question,
      ...(opts?.projectId ? { projectId: opts.projectId } : {}),
    });
  }

  async checkDuplicates(
    projectId: string,
    text: string,
    limit = 5,
  ): Promise<DuplicateTaskCandidate[]> {
    const { duplicates } = await this.client.post<{ duplicates: DuplicateTaskCandidate[] }>(
      `/projects/${encodeURIComponent(projectId)}/tasks/check-duplicates`,
      { text, limit },
    );
    return Array.isArray(duplicates) ? duplicates : [];
  }
}
