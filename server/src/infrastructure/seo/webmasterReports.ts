import { z } from 'zod';
import { SeoError } from '../../domain/seo/Article.js';
import type { Connection, Observation } from '../../domain/seo/Reports.js';
import { sitemapUrl, type ProviderClient } from './providerClient.js';

const endpoint = 'https://api.webmaster.yandex.net/v4/user';
const host = 'https:projectsflow.ru:443';
const count = z.number().int().nonnegative();
const day = z.string().transform(s => s.slice(0,10)).pipe(z.string().date());
const popular = z.object({
  date_from: day, date_to: day,
  queries: z.array(z.object({
    query_text: z.string().trim().min(1).max(1024),
    indicators: z.object({ TOTAL_SHOWS: count.nullish(), TOTAL_CLICKS: count.nullish(), AVG_SHOW_POSITION: z.number().nonnegative().nullish() }),
  })),
});

export class WebmasterReports {
  constructor(private readonly client: ProviderClient) {}

  configured() { return !!this.client.env.SEO_WEBMASTER_TOKEN; }

  private get headers() {
    return { Authorization: 'OAuth ' + this.client.env.SEO_WEBMASTER_TOKEN, 'Content-Type': 'application/json' };
  }

  private async base() {
    const { user_id } = z.object({ user_id: z.union([z.number().int().safe().positive(),z.string().regex(/^[1-9]\d*$/)]) })
      .parse(await this.client.json(endpoint, { headers: this.headers }));
    return `${endpoint}/${user_id}/hosts/${host}`;
  }

  private async check() {
    const base = await this.base();
    const headers = this.headers;
    const site = z.object({ host_id: z.literal(host), verified: z.boolean() }).parse(await this.client.json(base, {headers}));
    if (!site.verified) throw new SeoError('provider', 'Подтвердите права на projectsflow.ru в Яндекс Вебмастере.');
    const url = base + '/user-added-sitemaps';
    const { sitemaps } = z.object({ sitemaps: z.array(z.object({ sitemap_url: z.string() })) }).parse(await this.client.json(url, {headers}));
    return { url, exists: sitemaps.some(s => s.sitemap_url === sitemapUrl) };
  }

  async inspect(): Promise<Connection> {
    const { exists } = await this.check();
    return { provider: 'webmaster', ready: true, detail: 'https://projectsflow.ru/', sitemap: exists };
  }

  async submitSitemap() {
    const { url, exists } = await this.check();
    if (!exists) await this.client.json(url, { method: 'POST', headers: this.headers, body: JSON.stringify({ url: sitemapUrl }) }, true);
    return { added: !exists };
  }

  async load(from: string, date: string): Promise<Observation[]> {
    const params = new URLSearchParams({ order_by: 'TOTAL_SHOWS', date_from: from, date_to: date, limit: '500' });
    for (const indicator of ['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION']) params.append('query_indicator', indicator);
    const data = await this.client.json(await this.base() + '/search-queries/popular?' + params, { headers: this.headers });
    // The API can shorten the requested range when history is incomplete.
    const result = popular.parse(data);
    if (result.date_from < from || result.date_to > date || result.date_from > result.date_to) {
      throw new SeoError('provider', 'Вебмастер вернул данные за другой период.');
    }
    return result.queries.map(({ query_text, indicators }) => ({
      kind: 'queries', provider: 'webmaster', query: query_text, from: result.date_from, date: result.date_to,
      impressions: indicators.TOTAL_SHOWS ?? undefined, clicks: indicators.TOTAL_CLICKS ?? undefined,
      position: indicators.AVG_SHOW_POSITION ?? undefined,
    }));
  }
}
