export const kinds = ['positions', 'queries', 'competitors', 'links'] as const;
export type Kind = typeof kinds[number];
export type Provider = 'manual' | 'topvisor' | 'google' | 'webmaster' | 'metrika' | 'gogetlinks';
export type SearchEngine = 'google' | 'webmaster';
export type RemoteProvider = SearchEngine | 'metrika' | 'topvisor';
export type Connection = { provider: RemoteProvider; ready: boolean; detail: string;
  sitemap?: boolean; metrics?: { label: string; value: number }[];
  targets?: { query: string; path: string; group: string }[] };
export type SavedSummary = Pick<Connection, 'provider'|'detail'|'metrics'|'targets'> &
  { kind: 'summary'; date: string; capturedAt: string };
export type StoredReport = Observation | SavedSummary;
export type Observation = { date: string; provider: Provider; imported?: true } & (
  | { kind: 'positions'; query: string; position: number; page: string; region: string; regionTitle?: string }
  | { kind: 'queries'; query: string; clicks?: number; impressions?: number; visits?: number; position?: number; from: string }
  | { kind: 'competitors'; domain: string; visits: number; organic: number; topics: string }
  | { kind: 'links'; source: string; target: string; anchor: string; status: 'planned' | 'pending' | 'placed' | 'replace' | 'removed'; cost: number }
);

export function identity(row: StoredReport): string {
  const key: string[] = [row.provider, row.kind];
  if (row.kind === 'summary') return JSON.stringify([...key, row.date]);
  // A file uploaded by an admin must never replace a direct API result.
  if (row.imported) key.push('file');
  switch (row.kind) {
    case 'positions': return JSON.stringify([...key, row.date, row.region, row.query]);
    case 'queries': return JSON.stringify([...key, row.from, row.date, row.query]);
    case 'competitors': return JSON.stringify([...key, row.date, row.domain]);
    case 'links': return JSON.stringify([...key, row.source, row.target, row.anchor]);
  }
}

export type AuditPage = {
  path: string; title: string; description: string; h1: string; bytes: number;
  links: string[]; schemas: string[]; fingerprint?: string;
};
export type Audit = { builtAt: string; pages: AuditPage[] };

export function diagnose(pages: AuditPage[]) {
  const paths = new Set(pages.map(page => page.path));
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  return pages.map(p => {
    const warnings: string[] = [];
    if (!p.h1) warnings.push('Нет H1');
    if (!p.title) warnings.push('Нет title');
    else if (titles.has(p.title)) warnings.push('Повтор title');
    if (p.title.length > 75) warnings.push('Длинный title');
    if (!p.description) warnings.push('Нет описания');
    else if (descriptions.has(p.description)) warnings.push('Повтор описания');
    if (p.description.length > 180) warnings.push('Длинное описание');
    if (p.bytes > 256 * 1024) warnings.push('HTML больше 256 КБ');
    if (!p.schemas.length) warnings.push('Нет JSON-LD');
    for (const link of p.links) if (!paths.has(link)) warnings.push('Нет страницы ' + link);
    titles.add(p.title);
    descriptions.add(p.description);
    return { ...p, warnings };
  });
}

export type ProbeResult = { status: number; ms: number; warnings: string[] };
