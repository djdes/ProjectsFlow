import type { Article, Edit, Editorial, Health, Kind, Observation, Provider, Records } from '@/domain/seo';

export interface SeoRepository {
  indexNow(version: string): Promise<{status:200|202; count:number}>;
  health(): Promise<Health>;
  check(): Promise<{started:boolean}>;
  articles(): Promise<Editorial>;
  save(edit: Edit): Promise<Article>;
  list(kind: Kind): Promise<Records>;
  record(rows: Observation[]): Promise<{ count: number }>;
  sync(provider: Provider, from: string, to: string): Promise<{ count: number }>;
}
