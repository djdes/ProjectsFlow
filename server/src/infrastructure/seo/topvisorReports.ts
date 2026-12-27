import { z } from 'zod';
import { SeoError } from '../../domain/seo/Article.js';
import type { Connection, Observation } from '../../domain/seo/Reports.js';
import { matchesDomain, origin, type ProviderClient } from './providerClient.js';

const label = z.string().trim().min(1).max(1024);
const project = z.object({
  id: z.number().int(), url: z.string(), searchers: z.array(z.object({
    key: z.number().int(), regions: z.array(z.object({ index: z.number().int(), name: label })),
  })),
});
const phrases = z.array(z.object({ name: label, group_name: z.string().default(''), target: z.string().nullish() }));
const history = z.object({ keywords: z.array(z.object({
  name: label,
  positionsData: z.record(z.object({
    position: z.union([z.number(), z.string()]), relevant_url: z.string().nullish(),
  })).nullish(),
})) });

function targetPath(target?: string | null) {
  if (!target || !URL.canParse(target, origin)) return '';
  const url = new URL(target, origin);
  return url.origin === new URL(origin).origin && !url.username && !url.password &&
    /^\/(?:[a-z0-9-]+\/)*$/.test(url.pathname) ? url.pathname : '';
}

export class TopvisorReports {
  constructor(private readonly client: ProviderClient) {}

  private get id() { return Number(this.client.env.SEO_TOPVISOR_PROJECT); }
  private get regions() {
    const config = this.client.env.SEO_TOPVISOR_REGION?.trim() ?? '';
    if (!/^\d{1,9}(?:\s*,\s*\d{1,9}){0,19}$/.test(config)) return [];
    return [...new Set(config.split(',').map(Number))];
  }

  configured() {
    const e = this.client.env;
    return !!(e.SEO_TOPVISOR_TOKEN && e.SEO_TOPVISOR_USER && /^[1-9]\d{0,12}$/.test(e.SEO_TOPVISOR_PROJECT ?? '') &&
      this.regions.length);
  }

  // Only free read endpoints. No checker, keyword mutation or arbitrary method names.
  private async get(path: 'projects_2/projects' | 'keywords_2/keywords' | 'positions_2/history', params: object) {
    const e = this.client.env;
    const data = await this.client.json('https://api.topvisor.com/v2/json/get/' + path, {
      method: 'POST', headers: { Authorization: 'bearer ' + e.SEO_TOPVISOR_TOKEN, 'User-Id': e.SEO_TOPVISOR_USER!, 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return z.object({ result: z.unknown() }).parse(data).result;
  }

  private async verify() {
    const data = await this.get('projects_2/projects', {
      fields: ['id','url'], show_searchers_and_regions: 1, filters: [{name:'id', operator:'EQUALS', values:[this.id]}],
    });
    const [item] = z.array(project).length(1).parse(data);
    if (!item || item.id !== this.id || !matchesDomain(item.url)) {
      throw new SeoError('provider', 'Проект Топвизора не принадлежит сайту projectsflow.ru.');
    }
    const names = new Map<string,string>();
    for (const searcher of item.searchers) {
      const engine = ['Яндекс', 'Google'][searcher.key] ?? 'Поиск ' + searcher.key;
      for (const region of searcher.regions) {
        if (this.regions.includes(region.index)) names.set(String(region.index), engine + ' · ' + region.name);
      }
    }
    if (names.size !== this.regions.length) throw new SeoError('provider', 'Проверьте индексы включённых регионов Топвизора.');
    return names;
  }

  async inspect(): Promise<Connection> {
    const regions = await this.verify();
    const words = phrases.parse(await this.get('keywords_2/keywords', {
      project_id: this.id, fields: ['name','target','group_name'], limit: 500,
    }));
    return { provider: 'topvisor', ready: true, detail: `Проект ${this.id} · ${[...regions.values()].join(', ')}`,
      targets: words.map(row => ({ query: row.name, group: row.group_name, path: targetPath(row.target) }))
        .sort((a,b) => a.group.localeCompare(b.group,'ru') || a.query.localeCompare(b.query,'ru')) };
  }

  async load(from: string, date: string): Promise<Observation[]> {
    const regions = await this.verify();
    const data = await this.get('positions_2/history', { project_id: this.id, regions_indexes: this.regions, date1: from, date2: date,
      positions_fields: ['position', 'relevant_url'], fields: ['name'], type_range: 0, limit: 500 });
    const result: Observation[] = [];
    for (const keyword of history.parse(data).keywords) {
      for (const [key, cell] of Object.entries(keyword.positionsData ?? {})) {
        const [day, projectId, index] = key.split(':');
        if (projectId !== String(this.id) || !index || !regions.has(index) || !day ||
          !z.string().date().safeParse(day).success || day < from || day > date) continue;
        const position = Number(cell.position);
        if (cell.position !== '--' && !(Number.isInteger(position) && position > 0)) continue;
        result.push({ kind: 'positions', provider: 'topvisor', date: day, query: keyword.name, region: index,
          regionTitle: regions.get(index), position: cell.position === '--' ? 0 : position, page: cell.relevant_url ?? '' });
      }
    }
    return result;
  }
}
