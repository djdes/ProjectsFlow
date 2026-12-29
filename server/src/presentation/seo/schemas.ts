import { z } from 'zod';
import { languages } from '../../domain/seo/Article.js';

const line = (length: number) => z.string().trim().max(length).regex(/^[^\r\n\u0000-\u001f]*$/);
const date = z.string().date();
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const query = line(512).min(1);
const url = z.string().trim().max(2048).url().refine(value => {
  if (!URL.canParse(value)) return false;
  const u = new URL(value);
  return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
});

export const articleEdit = z.object({
  slug: z.string().max(96).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  locale: z.enum(languages), revision: count, sourceRevision: count,
  title: line(160).min(1), description: line(360), body: z.string().trim().max(50000),
  action: z.enum(['draft','publish','cancel','withdraw']),
  publishAt: z.number().int().positive().max(4102444800000).optional(),
}).strict();

const base = { date, provider: z.literal('manual') };
const observation = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('positions'), query, position: count.max(10000), region: line(100).min(1), page: line(2048) }),
  z.object({ ...base, kind: z.literal('queries'), query, from: date, clicks: count, impressions: count, position: z.number().min(0).max(10000) }),
  z.object({ ...base, kind: z.literal('competitors'),
    domain: z.string().trim().toLowerCase().max(253).regex(/^(?:[a-z0-9а-яё](?:[a-z0-9а-яё-]{0,61}[a-z0-9а-яё])?\.)+[a-zа-яё-]{2,63}$/),
    visits: count, organic: z.number().min(0).max(100), topics: line(1000) }),
  z.object({ date, provider: z.enum(['manual','gogetlinks']), kind: z.literal('links'),
    source: url, target: url, anchor: line(512).min(1), cost: z.number().min(0).max(1e9),
    status: z.enum(['planned', 'pending', 'placed', 'replace', 'removed']) }),
]).refine(row => row.kind !== 'queries' || (row.from <= row.date && row.clicks <= row.impressions));
export const manualRows = z.array(observation).min(1).max(500);
export const syncParams = z.object({ provider: z.enum(['topvisor','google','webmaster','metrika']), from: date, to: date }).strict()
  .refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 30 * 86400000);

// A local export contains only normalized data. No OAuth, server settings, HTML or raw provider replies.
const searchQuery = { date, from: date, kind: z.literal('queries'), query: line(1024).min(1) };
const reportRow = z.union([
  z.object({ ...searchQuery, provider:z.literal('metrika'), visits: count }).strict(),
  z.object({ ...searchQuery, provider:z.enum(['google','webmaster']), clicks:count.optional(), impressions:count.optional(),
    position:z.number().min(0).max(10000).optional() }).strict(),
  z.object({ date, kind:z.literal('positions'), provider:z.literal('topvisor'), query:line(1024).min(1), position:count.max(10000),
    region:line(9).regex(/^\d+$/), regionTitle:line(150).optional(), page:line(2048) }).strict(),
]);
const source = z.object({
  provider:z.enum(['google','webmaster','topvisor','metrika']), detail:line(1024),
  metrics:z.array(z.object({label:line(80),value:count}).strict()).max(4).optional(),
  targets:z.array(z.object({query:line(1024).min(1),group:line(250),path:line(2048).regex(/^(?:\/(?:[a-z0-9-]+\/)*)?$/)}).strict()).max(500).optional(),
}).strict().refine(s => (!s.targets || s.provider === 'topvisor') && (!s.metrics || s.provider === 'metrika' || s.provider === 'webmaster'));

export const reportFile = z.object({
  format:z.literal('projectsflow-seo-1'), host:z.literal('projectsflow.ru'),
  capturedAt:z.string().datetime(), from:date, to:date, sources:z.array(source).min(1).max(4), rows:z.array(reportRow).max(15000),
}).strict().refine(({capturedAt,from,to,sources,rows}) => {
  const ids = new Set(sources.map(s => s.provider));
  return ids.size === sources.length && Date.parse(capturedAt) <= Date.now() + 300000 &&
    from <= to && Date.parse(to) - Date.parse(from) <= 30 * 86400000 && to <= capturedAt.slice(0,10) &&
    rows.every(r => ids.has(r.provider) && r.date >= from && r.date <= to &&
      (r.kind !== 'queries' || (r.from >= from && r.from <= r.date)));
});
