import type { Article, Connection, Edit, Editorial, Health, Kind, Observation, Provider, Records, SearchEngine } from '@/domain/seo';

export interface SeoRepository {
  indexNow(version: string): Promise<{status:200|202; count:number}>;
  health(): Promise<Health>;
  connections(): Promise<{ sources: Connection[] }>;
  importReport(report: unknown): Promise<{ count: number }>;
  submitSitemap(engine: SearchEngine): Promise<{ added: boolean }>;
  check(): Promise<{started:boolean}>;
  articles(): Promise<Editorial>;
  save(edit: Edit): Promise<Article>;
  list(kind: Kind): Promise<Records>;
  record(rows: Observation[]): Promise<{ count: number }>;
  sync(provider: Provider, from: string, to: string): Promise<{ count: number }>;
}
