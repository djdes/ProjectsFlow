import { readFile } from 'node:fs/promises';
import { SignJWT, importPKCS8 } from 'jose';
import { z } from 'zod';
import { SeoError } from '../../domain/seo/Article.js';
import type { Connection, Observation } from '../../domain/seo/Reports.js';
import { origin, sitemapUrl, type ProviderClient } from './providerClient.js';

const count = z.number().int().nonnegative();
const analytics = z.object({
  rows: z.array(z.object({ keys: z.tuple([z.string().trim().min(1).max(1024)]), clicks: count,
    impressions: count, position: z.number().nonnegative() })).default([]),
});
const serviceAccount = z.object({
  type: z.literal('service_account'), client_email: z.string().email(), private_key: z.string().min(1),
});
const tokenUrl = 'https://oauth2.googleapis.com/token';
const permitted = [origin, 'sc-domain:projectsflow.ru'];

export class GoogleReports {
  constructor(private readonly client: ProviderClient) {}

  configured() {
    const e = this.client.env;
    return permitted.includes(e.SEO_GSC_SITE ?? '') && !!(e.SEO_GSC_TOKEN || e.SEO_GSC_SERVICE_ACCOUNT_FILE ||
      (e.SEO_GSC_CLIENT_ID && e.SEO_GSC_CLIENT_SECRET && e.SEO_GSC_REFRESH_TOKEN));
  }

  private get base() {
    return 'https://www.googleapis.com/webmasters/v3/sites/' + encodeURIComponent(this.client.env.SEO_GSC_SITE!);
  }

  private async auth(write = false) {
    const e = this.client.env;
    let token = e.SEO_GSC_TOKEN;
    if (!token) {
      let body: URLSearchParams;
      if (e.SEO_GSC_SERVICE_ACCOUNT_FILE) {
        const credentials = serviceAccount.parse(JSON.parse(await readFile(e.SEO_GSC_SERVICE_ACCOUNT_FILE, 'utf8')));
        const scope = 'https://www.googleapis.com/auth/webmasters' + (write ? '' : '.readonly');
        const assertion = await new SignJWT({ scope }).setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
          .setIssuer(credentials.client_email).setAudience(tokenUrl).setIssuedAt().setExpirationTime('10m')
          .sign(await importPKCS8(credentials.private_key, 'RS256'));
        body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion });
      } else {
        body = new URLSearchParams({ grant_type: 'refresh_token', client_id: e.SEO_GSC_CLIENT_ID!,
          client_secret: e.SEO_GSC_CLIENT_SECRET!, refresh_token: e.SEO_GSC_REFRESH_TOKEN! });
      }
      token = z.object({ access_token: z.string().min(1) }).parse(await this.client.json(tokenUrl, { method: 'POST', body })).access_token;
    }
    return { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  }

  private async check(write = false) {
    const headers = await this.auth(write);
    const site = z.object({ siteUrl: z.string(), permissionLevel: z.string() }).parse(await this.client.json(this.base, {headers}));
    if (site.siteUrl !== this.client.env.SEO_GSC_SITE ||
      !['siteOwner','siteFullUser','siteRestrictedUser'].includes(site.permissionLevel)) {
      throw new SeoError('provider', 'Подтвердите права на projectsflow.ru в Google Search Console.');
    }
    const data = await this.client.json(this.base + '/sitemaps', {headers});
    const { sitemap } = z.object({ sitemap: z.array(z.object({ path: z.string() })).default([]) }).parse(data);
    return { headers, exists: sitemap.some(s => s.path === sitemapUrl) };
  }

  async inspect(): Promise<Connection> {
    const { exists } = await this.check();
    return { provider: 'google', ready: true, detail: this.client.env.SEO_GSC_SITE!, sitemap: exists };
  }

  async submitSitemap() {
    const { headers, exists } = await this.check(true);
    if (!exists) await this.client.json(this.base + '/sitemaps/' + encodeURIComponent(sitemapUrl), { method: 'PUT', headers }, true);
    return { added: !exists };
  }

  async load(from: string, date: string): Promise<Observation[]> {
    const data = await this.client.json(this.base + '/searchAnalytics/query', {
      method: 'POST', headers: await this.auth(),
      body: JSON.stringify({ startDate: from, endDate: date, dimensions: ['query'], rowLimit: 1000 }),
    });
    return analytics.parse(data).rows.map(r => ({
      kind: 'queries', provider: 'google', from, date, query: r.keys[0], position: r.position, clicks: r.clicks, impressions: r.impressions,
    }));
  }
}
