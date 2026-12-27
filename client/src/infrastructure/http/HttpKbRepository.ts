import type { Frontmatter, KbDocument, KbDocumentSummary } from '@/domain/kb/KbDocument';
import type {
  BulkCreateInput,
  BulkCreateResult,
  KbRepository,
  ParsedBulkPreview,
} from '@/application/kb/KbRepository';
import { httpClient, type HttpClient } from './httpClient';

export class HttpKbRepository implements KbRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async initRepo(projectId: string): Promise<{ fullName: string }> {
    return this.client.post<{ fullName: string }>(`/projects/${projectId}/kb/init`);
  }
  async initLocal(projectId: string): Promise<void> {
    await this.client.post<void>(`/projects/${projectId}/kb/init-local`);
  }
  async connectRepo(projectId: string, fullName: string): Promise<void> {
    await this.client.post<void>(`/projects/${projectId}/kb/connect`, { fullName });
  }
  async disconnect(projectId: string): Promise<void> {
    await this.client.delete<void>(`/projects/${projectId}/kb`);
  }
  async list(projectId: string): Promise<KbDocumentSummary[]> {
    const { documents } = await this.client.get<{ documents: KbDocumentSummary[] }>(
      `/projects/${projectId}/kb/tree`,
    );
    return documents;
  }
  async get(projectId: string, path: string): Promise<KbDocument> {
    const { document } = await this.client.get<{ document: KbDocument }>(
      `/projects/${projectId}/kb/documents/${path}`,
    );
    return document;
  }
  async write(
    projectId: string,
    path: string,
    frontmatter: Frontmatter,
    body: string,
    sha: string | null,
  ): Promise<{ sha: string }> {
    return this.client.put<{ sha: string }>(`/projects/${projectId}/kb/documents/${path}`, {
      frontmatter,
      body,
      sha,
    });
  }
  async delete(projectId: string, path: string): Promise<void> {
    await this.client.delete<void>(`/projects/${projectId}/kb/documents/${path}`);
  }
  async parseBulkCredential(projectId: string, rawText: string): Promise<ParsedBulkPreview> {
    return this.client.post<ParsedBulkPreview>(
      `/projects/${projectId}/kb/credentials/parse`,
      { rawText },
    );
  }
  async bulkCreateCredential(projectId: string, input: BulkCreateInput): Promise<BulkCreateResult> {
    return this.client.post<BulkCreateResult>(
      `/projects/${projectId}/kb/credentials/bulk`,
      input,
    );
  }
}
