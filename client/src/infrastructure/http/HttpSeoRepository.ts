import type { SeoRepository } from '@/application/admin/SeoRepository';
import type { Article, Connection, Edit, Editorial, Health, Kind, Observation, Provider, Records, SearchEngine } from '@/domain/seo';
import type { HttpClient } from './httpClient';

export class HttpSeoRepository implements SeoRepository {
  constructor(private readonly client: HttpClient) {}
  check() { return this.client.post<{started:boolean}>('/admin/seo/check', {}); }
  indexNow(version: string) { return this.client.post<{status:200|202; count:number}>('/admin/seo/indexnow', { version }); }
  health() { return this.client.get<Health>('/admin/seo/health'); }
  connections() { return this.client.post<{ sources: Connection[] }>('/admin/seo/connections', {}); }
  importReport(report: unknown) { return this.client.post<{ count: number }>('/admin/seo/report-file', report); }
  submitSitemap(engine: SearchEngine) { return this.client.post<{ added: boolean }>('/admin/seo/sitemap', { engine }); }
  articles() { return this.client.get<Editorial>('/admin/seo/articles'); }
  save(edit: Edit) { return this.client.post<Article>('/admin/seo/articles', edit); }
  list(kind: Kind) { return this.client.get<Records>('/admin/seo/records/' + kind); }
  record(rows: Observation[]) { return this.client.post<{ count: number }>('/admin/seo/records', rows); }
  sync(provider: Provider, from: string, to: string) {
    return this.client.post<{ count: number }>('/admin/seo/sync', { provider, from, to });
  }
}
