import { parse, type DefaultTreeAdapterMap } from 'parse5';
import type { PageProbe } from '../../application/seo/ports.js';
import type { AuditPage, ProbeResult } from '../../domain/seo/Reports.js';

type Node = DefaultTreeAdapterMap['node'];
function* elements(node: Node): Generator<DefaultTreeAdapterMap['element']> {
  if ('tagName' in node) yield node;
  if ('childNodes' in node) for (const child of node.childNodes) yield* elements(child);
}
function text(node?: Node): string {
  if (!node) return '';
  if ('value' in node) return node.value;
  return 'childNodes' in node ? node.childNodes.map(text).join('') : '';
}
const normalized = (s: string) => s.replace(/\s+/g,' ').trim();
const host = 'https://projectsflow.ru';

export class PublicPageProbe implements PageProbe {
  constructor(private readonly request: typeof fetch = fetch) {}

  async inspect(page: AuditPage): Promise<ProbeResult> {
    const start = performance.now();
    const warnings: string[] = [];
    const result = (status: number) => ({ status, ms: Math.round(performance.now()-start), warnings });
    if (!/^\/(?:[a-z0-9-]+\/)*$/.test(page.path)) return { ...result(0), warnings:['Недопустимый путь'] };
    const url = host + page.path;
    try {
      const response = await this.request(url, { signal: AbortSignal.timeout(6000), redirect:'manual',
        headers: { Accept:'text/html', 'User-Agent':'ProjectsFlow-SiteCheck/1.0' } });
      if (response.status !== 200 || !response.headers.get('content-type')?.includes('text/html')) {
        await response.body?.cancel();
        return { ...result(response.status), warnings:['Нет прямого ответа HTML 200'] };
      }
      const html = await response.text();
      const timing = result(response.status);
      if (timing.ms > 1500) warnings.push('Ответ дольше 1,5 с');
      if (html.length > 2000000) return { ...timing, warnings:['Слишком большой HTML для проверки'] };
      const nodes = [...elements(parse(html))];
      const tags = (tag: string) => nodes.filter(n => n.tagName === tag);
      const attr = (node: typeof nodes[number] | undefined, field: string) => node?.attrs.find(a => a.name === field)?.value ?? '';
      const meta = (field: string) => attr(tags('meta').find(n => attr(n,'name') === field || attr(n,'property') === field), 'content');
      const canonical = tags('link').filter(n => attr(n,'rel') === 'canonical');
      if (canonical.length !== 1 || attr(canonical[0],'href') !== url) warnings.push('Проверьте canonical');
      if (tags('h1').length !== 1 || normalized(text(tags('h1')[0])) !== normalized(page.h1)) warnings.push('Проверьте H1');
      if (text(tags('title')[0]).trim() !== page.title) warnings.push('Изменился title');
      if (meta('description') !== page.description) warnings.push('Изменилось описание');
      if (!meta('og:image')) warnings.push('Нет og:image');
      if (/noindex|none/i.test(meta('robots') + ' ' + response.headers.get('x-robots-tag'))) warnings.push('Запрещена индексация');
      return timing;
    } catch { return { ...result(0), warnings:['Нет ответа сайта'] }; }
  }
}
