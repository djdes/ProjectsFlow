import type { AuditPage, Observation } from '@/domain/seo';

// Count source pages, not occurrences of a navigation link. Only follow links to live pages.
export function siteLinks(pages: Pick<AuditPage,'path'|'links'>[]) {
  const index = new Map(pages.map(page => [page.path, {
    sources: [] as string[], outgoing: new Set<string>(), depth: null as number | null,
  }]));
  let total = 0;
  for (const page of pages) {
    const source = index.get(page.path)!;
    for (const path of page.links) {
      const target = index.get(path);
      if (!target || path === page.path || source.outgoing.has(path)) continue;
      target.sources.push(page.path);
      source.outgoing.add(path);
      total++;
    }
  }
  const root = index.get('/');
  if (root) root.depth = 0;
  const queue = root ? [root] : [];
  for (const page of queue) {
    for (const path of page.outgoing) {
      const next = index.get(path)!;
      if (next.depth != null) continue;
      next.depth = page.depth! + 1;
      queue.push(next);
    }
  }
  const weak = [...index.values()].filter(p => p.sources.length < 2 || p.depth === null).length;
  return { index, total, weak };
}

export type Rank = Extract<Observation, {kind:'positions'}>;
type Placement = Extract<Observation, {kind:'links'}>;

function movement(current: Rank, previous?: Rank) {
  if (!previous || current.position === previous.position) return { text:'—', alert:false };
  if (current.position === 0) return { text:'Выпала из выдачи', alert:true };
  if (previous.position === 0) return { text:'Вошла в выдачу', alert:false };
  const gain = previous.position - current.position;
  const lostTen = previous.position <= 10 && current.position > 10;
  return { text:(gain > 0 ? '↑ ' : '↓ ') + Math.abs(gain) + (lostTen ? ' · вне топ-10' : ''), alert:lostTen || gain <= -5 };
}

export function rankHistory(rows: Observation[]) {
  const groups = new Map<string, Map<string,Rank>>();
  const dates = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'positions') continue;
    const key = JSON.stringify([row.provider,row.region,row.query,!!row.imported]);
    const days = groups.get(key) ?? new Map<string,Rank>();
    days.set(row.date,row);
    groups.set(key,days);
    dates.add(row.date);
  }
  const lines = [...groups].map(([key, days]) => {
    const [current, previous] = [...days.values()].sort((a,b) => b.date.localeCompare(a.date));
    const change = movement(current,previous);
    const changedPage = Boolean(previous?.page && current.page && previous.page !== current.page);
    return { key, days, current, previous, change, changedPage };
  }).sort((a,b) => Number(b.change.alert) - Number(a.change.alert) ||
    b.current.date.localeCompare(a.current.date) || a.current.query.localeCompare(b.current.query,'ru'));
  return { dates:[...dates].sort().slice(-7), lines };
}

export function linkCalendar(rows: Observation[], start: string) {
  const byDay = new Map<string, Placement[]>();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !Number.isFinite(Date.parse(start))) return [];
  for (let i=0; i<30; i++) byDay.set(new Date(Date.parse(start) + i*86400000).toISOString().slice(0,10),[]);
  for (const row of rows) {
    if (row.kind === 'links' && row.status !== 'removed') byDay.get(row.date)?.push(row);
  }
  return [...byDay].map(([day, items]) => ({
    day, items, cost:items.reduce((sum,p) => sum + Math.round(p.cost*100),0)/100,
    attention:items.some(p => p.status === 'replace'),
  }));
}
