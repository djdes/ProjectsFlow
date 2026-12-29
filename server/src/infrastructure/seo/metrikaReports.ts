import { z } from 'zod';
import { SeoError } from '../../domain/seo/Article.js';
import type { Connection, Observation } from '../../domain/seo/Reports.js';
import { matchesDomain, type ProviderClient } from './providerClient.js';

const count = z.number().int().nonnegative();
const stats = z.object({
  data: z.array(z.object({ dimensions: z.array(z.object({ name: z.string().nullable() })), metrics: z.array(count) })),
});
const goals = z.object({ goals: z.array(z.object({
  id: count, type: z.string(), conditions: z.array(z.object({ type: z.string(), url: z.string().optional() })).nullish(),
})) });
const actions = [
  ['registration_click', 'К регистрации'], ['template_download', 'Скачивания шаблонов'],
  ['calculator_used', 'Калькуляторы'],
] as const;

export class MetrikaReports {
  constructor(private readonly client: ProviderClient) {}

  private get counter() { return this.client.env.SEO_METRIKA_COUNTER; }
  configured() {
    return !!this.client.env.SEO_METRIKA_TOKEN && /^[1-9]\d{0,12}$/.test(this.counter ?? '');
  }

  private read(endpoint: string) {
    return this.client.json('https://api-metrika.yandex.net/' + endpoint, {
      headers: { Authorization: 'OAuth ' + this.client.env.SEO_METRIKA_TOKEN },
    });
  }

  private async verify() {
    const id = this.counter!;
    const tracking = this.client.env.SEO_PUBLIC_METRIKA;
    if (tracking && tracking !== id) throw new SeoError('provider', 'Для аналитики сайта и отчётов указаны разные счётчики.');
    const { counter } = z.object({ counter: z.object({ id: count, site: z.string() }) })
      .parse(await this.read('management/v1/counter/' + id));
    if (String(counter.id) !== id || !matchesDomain(counter.site)) {
      throw new SeoError('provider', 'Счётчик не принадлежит сайту projectsflow.ru.');
    }
  }

  async load(from: string, date: string): Promise<Observation[]> {
    await this.verify();
    const params = new URLSearchParams({
      ids: this.counter!, date1: from, date2: date,
      dimensions: 'ym:s:lastsignSearchPhrase', metrics: 'ym:s:visits', limit: '1000',
    });
    const data = await this.read('stat/v1/data?' + params);
    return stats.parse(data).data.flatMap(r => {
      const query = r.dimensions[0]?.name?.trim();
      return query && r.metrics.length ? [{ kind: 'queries' as const, provider: 'metrika' as const, from, date, query, visits: r.metrics[0]! }] : [];
    });
  }

  async inspect(): Promise<Connection> {
    await this.verify();
    const list = goals.parse(await this.read('management/v1/counter/' + this.counter + '/goals')).goals;
    const metrics = [{ key: 'ym:s:visits', label: 'Визиты' }];
    for (const [action, label] of actions) {
      const goal = list.find(g => g.type === 'action' && g.conditions?.some(c => c.type === 'exact' && c.url === action));
      if (goal) metrics.push({ key: 'ym:s:goal' + goal.id + 'reaches', label });
    }
    const params = new URLSearchParams({ ids: this.counter!, date1: '28daysAgo', date2: 'yesterday',
      metrics: metrics.map(m => m.key).join(',') });
    const { totals } = z.object({ totals: z.array(count).length(metrics.length) }).parse(await this.read('stat/v1/data?' + params));
    return { provider: 'metrika', ready: true,
      detail: `Счётчик ${this.counter} · целей ${metrics.length - 1} из 3 · 28 дней до вчерашнего дня включительно`,
      metrics: metrics.map(({label}, i) => ({ label, value: totals[i]! })) };
  }
}
