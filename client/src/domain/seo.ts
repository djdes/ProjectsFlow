export const languages = ['ru', 'en', 'uz'] as const;
export type Language = typeof languages[number];

export type Copy = { title: string; description: string; body: string };
export type Published = Copy & { at: number; firstPublishedAt: number; revision: number; sourceRevision: number };
export type Article = {
  slug: string; locale: Language; revision: number; updatedMs: number;
  draft: Copy; live: Published | null; scheduled: Published | null;
};
export type Edit = Copy & {
  slug: string; locale: Language; revision: number; sourceRevision: number;
  action: 'draft' | 'publish' | 'withdraw' | 'cancel'; publishAt?: number;
};

export const kinds = ['positions', 'queries', 'competitors', 'links'] as const;
export type Kind = typeof kinds[number];
export type Provider = 'manual' | 'topvisor' | 'google' | 'webmaster' | 'metrika' | 'gogetlinks';
export type SearchEngine = 'google' | 'webmaster';
export type RemoteProvider = SearchEngine | 'metrika' | 'topvisor';
export type Connection = { provider: RemoteProvider; ready: boolean; detail: string;
  sitemap?: boolean; metrics?: { label: string; value: number }[];
  targets?: { query: string; path: string; group: string }[] };
export type SavedSummary = Pick<Connection, 'provider'|'detail'|'metrics'|'targets'> & { capturedAt: string };
export type Observation = { date: string; provider: Provider; imported?: true } & (
  | { kind: 'positions'; query: string; position: number; page: string; region: string; regionTitle?: string }
  | { kind: 'queries'; query: string; clicks?: number; impressions?: number; visits?: number; position?: number; from: string }
  | { kind: 'competitors'; domain: string; visits: number; organic: number; topics: string }
  | { kind: 'links'; source: string; target: string; anchor: string; status: 'planned' | 'pending' | 'placed' | 'replace' | 'removed'; cost: number }
);

export type AuditPage = {
  path: string; title: string; description: string; h1: string; bytes: number;
  links: string[]; schemas: string[]; probe?: { status:number; ms:number };
};

export type IndexPreview = { changes: string[]; removed: string[]; version: string; lastAt?: number; lastStatus?: 200 | 202 };
export type Health = { index?: IndexPreview; check?: { running:boolean; total:number; completed:number; started:number };
  summaries?: SavedSummary[];
  analytics?: { ym: string; ga: string; googleTag: boolean; yandexTag: boolean };
  builtAt: string; pages: (AuditPage & {warnings: string[]})[]; providers: Provider[] };
export type Editorial = { articles: Article[]; visible: string[] };
export type Records = { rows: Observation[]; providers: Provider[] };
