import { z } from 'zod';
import { SeoError } from '../../domain/seo/Article.js';
import type { Connection, Observation } from '../../domain/seo/Reports.js';
import { origin, sitemapUrl, type ProviderClient } from './providerClient.js';

const endpoint = 'https://api.webmaster.yandex.net/v4/user';
const host = 'https:projectsflow.ru:443';
const property = z.object({ host_id: z.literal(host), verified: z.boolean() });
const verification = z.object({
  verification_state: z.enum(['NONE','IN_PROGRESS','VERIFICATION_FAILED','INTERNAL_ERROR','VERIFIED']),
  verification_uin: z.string().regex(/^[a-zA-Z0-9_-]{6,160}$/),
  applicable_verifiers: z.array(z.string()).optional(),
});
const count = z.number().int().safe().nonnegative();
const summary = z.object({
  searchable_pages_count: count, excluded_pages_count: count,
  site_problems: z.object({ FATAL:count.optional(), CRITICAL:count.optional() }).optional(),
});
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

  private async hosts() {
    const { user_id } = z.object({ user_id: z.union([z.number().int().safe().positive(),z.string().regex(/^[1-9]\d*$/)]) })
      .parse(await this.client.json(endpoint, { headers: this.headers }));
    return `${endpoint}/${user_id}/hosts`;
  }

  // Workstation setup only. Never expose OAuth or host management through the report API.
  async setup(action: 'status' | 'add' | 'verify', publishedCode?: string) {
    if (!this.configured()) throw new SeoError('unavailable','Задайте локальный SEO_WEBMASTER_TOKEN.');
    const hosts = await this.hosts();
    const base = hosts + '/' + host;
    const headers = this.headers;
    const raw = await this.client.json(base, {headers}, false, 'HOST_NOT_FOUND');
    if (raw === undefined) {
      if (action !== 'add') return { status:'absent' } as const;
      const created = await this.client.json(hosts, {
        method:'POST', headers, body:JSON.stringify({host_url:origin}),
      });
      z.object({host_id:z.literal(host)}).parse(created);
    } else if (property.parse(raw).verified) {
      return { status:'verified', sitemap:(await this.sitemaps(base)).exists } as const;
    }
    const url = base + '/verification';
    const info = verification.parse(await this.client.json(url,{headers}));
    if (info.verification_state === 'IN_PROGRESS' || info.verification_state === 'VERIFIED') {
      return { status:'pending' } as const;
    }
    if (info.applicable_verifiers && !info.applicable_verifiers.includes('META_TAG')) {
      throw new SeoError('provider','Для сайта недоступно подтверждение через метатег.');
    }
    if (action !== 'verify' || publishedCode !== info.verification_uin) {
      return { status:'needsTag', publicCode:info.verification_uin } as const;
    }
    const started = z.object({verification_state:z.enum(['IN_PROGRESS','VERIFIED'])}).parse(
      await this.client.json(url + '?verification_type=META_TAG',{method:'POST',headers}));
    return { status:'submitted', state:started.verification_state } as const;
  }

  private async verifiedBase() {
    const hosts = await this.hosts();
    const base = hosts + '/' + host;
    const headers = this.headers;
    const site = property.parse(await this.client.json(base, {headers}));
    if (!site.verified) throw new SeoError('provider', 'Подтвердите права на projectsflow.ru в Яндекс Вебмастере.');
    return base;
  }

  private async check() {
    return this.sitemaps(await this.verifiedBase());
  }

  // Local comparison only. Keep neither titles nor URLs outside the published sitemap.
  async searchSamples(publicUrls: ReadonlySet<string>) {
    const base = await this.verifiedBase();
    const samplePage = z.object({
      count, samples: z.array(z.object({url:z.string(),last_access:day})).max(100),
    });
    const dates = new Map<string,string>();
    let offset = 0;
    let available = 0;
    // The sample is advisory. Bound requests even if the API reports an unusually large site.
    const limit = 100;
    for (let page = 0; page < 10; page++) {
      const url = base + '/search-urls/in-search/samples?offset=' + offset + '&limit=' + limit;
      const data = samplePage.parse(await this.client.json(url,{headers:this.headers}));
      available = data.count;
      for (const sample of data.samples) {
        if (publicUrls.has(sample.url) && sample.last_access > (dates.get(sample.url) ?? '')) {
          dates.set(sample.url,sample.last_access);
        }
      }
      offset += data.samples.length;
      if (!data.samples.length || offset >= available || dates.size === publicUrls.size) break;
    }
    return { available, fetched:offset, dates };
  }

  private async sitemaps(base: string) {
    const headers = this.headers;
    const url = base + '/user-added-sitemaps';
    const { sitemaps } = z.object({ sitemaps: z.array(z.object({ sitemap_url: z.string() })) }).parse(await this.client.json(url, {headers}));
    return { base, url, exists: sitemaps.some(s => s.sitemap_url === sitemapUrl) };
  }

  async inspect(): Promise<Connection> {
    const { base, exists } = await this.check();
    const result: Connection = { provider:'webmaster', ready:true, detail:origin, sitemap:exists };
    // A verified property can still lack statistics. Keep sitemap access usable in that case.
    try {
      const stats = summary.parse(await this.client.json(base + '/summary', {headers:this.headers}));
      result.metrics = [
        {label:'Страниц в поиске Яндекса',value:stats.searchable_pages_count},
        {label:'Исключено из поиска',value:stats.excluded_pages_count},
      ];
      if (stats.site_problems?.FATAL !== undefined) result.metrics.push({label:'Фатальные проблемы',value:stats.site_problems.FATAL});
      if (stats.site_problems?.CRITICAL !== undefined) result.metrics.push({label:'Критичные проблемы',value:stats.site_problems.CRITICAL});
    } catch {
      result.detail += ' · статистика индексации недоступна';
    }
    return result;
  }

  async submitSitemap() {
    const { url, exists } = await this.check();
    if (!exists) await this.client.json(url, { method: 'POST', headers: this.headers, body: JSON.stringify({ url: sitemapUrl }) }, true);
    return { added: !exists };
  }

  async load(from: string, date: string): Promise<Observation[]> {
    const params = new URLSearchParams({ order_by: 'TOTAL_SHOWS', date_from: from, date_to: date, limit: '500' });
    for (const indicator of ['TOTAL_SHOWS','TOTAL_CLICKS','AVG_SHOW_POSITION']) params.append('query_indicator', indicator);
    const data = await this.client.json(await this.hosts() + '/' + host + '/search-queries/popular?' + params, { headers: this.headers });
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
