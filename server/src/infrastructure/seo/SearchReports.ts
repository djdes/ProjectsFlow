import { z } from 'zod';
import type { SeoReports } from '../../application/seo/ports.js';
import { SeoError } from '../../domain/seo/Article.js';
import type { Observation, Provider } from '../../domain/seo/Reports.js';

const label = z.string().trim().min(1).max(1024);
const count = z.number().int().nonnegative();
const googleData = z.object({
  rows: z.array(z.object({ keys: z.tuple([label]), clicks: count, impressions: count, position: z.number().nonnegative() })).default([]),
});
const metrikaData = z.object({
  data: z.array(z.object({ dimensions: z.array(z.object({ name: z.string().nullable() })), metrics: z.array(count) })),
});
const history = z.object({
  result: z.object({ keywords: z.array(z.object({
    name: label,
    positionsData: z.record(z.object({ position: z.union([z.number(), z.string()]), relevant_url: z.string().nullish() })).nullish(),
  })) }),
});

export class SearchReports implements SeoReports {
  constructor(private readonly env: NodeJS.ProcessEnv, private readonly request: typeof fetch = fetch) {}

  configured(): Provider[] {
    const e = this.env;
    const providers: Provider[] = [];
    if (e.SEO_GSC_SITE && (e.SEO_GSC_TOKEN || (e.SEO_GSC_CLIENT_ID && e.SEO_GSC_CLIENT_SECRET && e.SEO_GSC_REFRESH_TOKEN))) providers.push('google');
    if (e.SEO_METRIKA_TOKEN && e.SEO_METRIKA_COUNTER) providers.push('metrika');
    if (e.SEO_TOPVISOR_TOKEN && e.SEO_TOPVISOR_USER && e.SEO_TOPVISOR_PROJECT && e.SEO_TOPVISOR_REGION) providers.push('topvisor');
    return providers;
  }

  private async json(url: string, init: RequestInit) {
    const response = await this.request(url, { ...init, signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!response.ok) throw new SeoError('provider', `Источник вернул HTTP ${response.status}. Проверьте доступ и лимиты.`);
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && ('error' in data || ('errors' in data && Array.isArray(data.errors) && data.errors.length))) {
      throw new SeoError('provider', 'Источник отклонил запрос. Проверьте настройки проекта.');
    }
    return data;
  }

  private async googleToken() {
    const e = this.env;
    if (e.SEO_GSC_TOKEN) return e.SEO_GSC_TOKEN;
    const data = await this.json('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({
        grant_type: 'refresh_token', client_id: e.SEO_GSC_CLIENT_ID!, client_secret: e.SEO_GSC_CLIENT_SECRET!,
        refresh_token: e.SEO_GSC_REFRESH_TOKEN!,
      }),
    });
    return z.object({ access_token: z.string().min(1) }).parse(data).access_token;
  }

  async load(provider: Provider, from: string, date: string): Promise<Observation[]> {
    const e = this.env;
    if (!this.configured().includes(provider)) throw new SeoError('unavailable', 'Источник не настроен.');
    try {
      if (provider === 'google') {
        const site = encodeURIComponent(e.SEO_GSC_SITE!);
        const data = await this.json(`https://www.googleapis.com/webmasters/v3/sites/${site}/searchAnalytics/query`, {
          method: 'POST', headers: { Authorization: 'Bearer ' + await this.googleToken(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ startDate: from, endDate: date, dimensions: ['query'], rowLimit: 1000 }),
        });
        return googleData.parse(data).rows.map(r => ({
          kind: 'queries', provider, from, date, query: r.keys[0], position: r.position, clicks: r.clicks, impressions: r.impressions,
        }));
      }
      if (provider === 'metrika') {
        const params = new URLSearchParams({
          ids: e.SEO_METRIKA_COUNTER!, date1: from, date2: date,
          dimensions: 'ym:s:lastsignSearchPhrase', metrics: 'ym:s:visits', limit: '1000',
        });
        const data = await this.json('https://api-metrika.yandex.net/stat/v1/data?' + params, {
          headers: { Authorization: 'OAuth ' + e.SEO_METRIKA_TOKEN },
        });
        return metrikaData.parse(data).data.flatMap(r => {
          const query = r.dimensions[0]?.name?.trim();
          return query && r.metrics.length ? [{ kind: 'queries' as const, provider, from, date, query, visits: r.metrics[0]! }] : [];
        });
      }
      const region = e.SEO_TOPVISOR_REGION!;
      const data = await this.json('https://api.topvisor.com/v2/json/get/positions_2/history', {
        method: 'POST', headers: { Authorization: 'bearer ' + e.SEO_TOPVISOR_TOKEN, 'User-Id': e.SEO_TOPVISOR_USER!, 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: e.SEO_TOPVISOR_PROJECT, regions_indexes: [region], date1: from, date2: date,
          positions_fields: ['position', 'relevant_url'], fields: ['name'], type_range: 0, limit: 500 }),
      });
      const result: Observation[] = [];
      for (const keyword of history.parse(data).result.keywords) {
        for (const [key, cell] of Object.entries(keyword.positionsData ?? {})) {
          const [day, project, index] = key.split(':');
          if (project !== e.SEO_TOPVISOR_PROJECT || index !== region || !day || !z.string().date().safeParse(day).success || day < from || day > date) continue;
          const position = Number(cell.position);
          result.push({ kind: 'positions', provider, date: day, query: keyword.name, region,
            position: Number.isInteger(position) && position > 0 ? position : 0, page: cell.relevant_url ?? '' });
        }
      }
      return result;
    } catch (e) {
      if (e instanceof SeoError) throw e;
      throw new SeoError('provider', 'Не удалось прочитать отчёт. Проверьте доступность сервиса и формат ответа.');
    }
  }
}
