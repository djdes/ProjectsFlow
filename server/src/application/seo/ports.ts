import type { Article, Language } from '../../domain/seo/Article.js';
import type { Audit, AuditPage, Kind, Observation, ProbeResult, Provider } from '../../domain/seo/Reports.js';

export interface SeoRepository {
  articles(): Promise<Article[]>;
  save(article: Article, editorId: string): Promise<void>;
  list(kind: Kind): Promise<Observation[]>;
  record(rows: Observation[], editorId: string): Promise<void>;
}

export interface SeoReports {
  configured(): Provider[];
  load(provider: Provider, from: string, to: string): Promise<Observation[]>;
}

export interface SeoFiles {
  audit(): Promise<Audit>;
  html(key: string, render: () => string): Promise<string>;
}

export type ArticleKey = { slug: string; locale: Language };
export interface PageProbe {
  inspect(page: AuditPage): Promise<ProbeResult>;
}
