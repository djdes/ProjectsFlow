import { createHash } from 'node:crypto';
import { articlePath, SeoError, type PublicArticle } from '../../domain/seo/Article.js';
import type { Audit } from '../../domain/seo/Reports.js';

export type IndexState = { paths: Record<string, string>; at: number; status: 200 | 202 };
export interface IndexGateway {
  readonly proof: string;
  previous(): Promise<IndexState | null>;
  submit(paths: string[], state: Record<string, string>): Promise<200 | 202>;
}
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const publicPath = /^\/(?:[a-z0-9-]+\/)*$/;

// The client confirms a version of the preview, never an arbitrary URL list.
export class IndexNotice {
  private sending = false;
  constructor(private readonly gateway: IndexGateway) {}
  get proof() { return this.gateway.proof; }

  private async prepare(audit: Audit, articles: readonly PublicArticle[]) {
    const previous = await this.gateway.previous();
    const before = previous?.paths ?? {};
    const state: Record<string, string> = {};
    for (const page of audit.pages) {
      if (!publicPath.test(page.path) || !page.fingerprint) throw new SeoError('unavailable', 'Обновите сборку публичного сайта.');
      state[page.path] = page.fingerprint;
    }
    if (!state['/'] || !state['/blog/']) throw new SeoError('unavailable', 'Неполная карта сайта.');
    const published = articles.map(articlePath);
    for (const article of articles) {
      const path = articlePath(article);
      if (!publicPath.test(path)) throw new SeoError('invalid', 'Проверьте адрес публикации.');
      state[path] = digest([article, articles.filter(p => p.slug === article.slug).map(p => p.locale).sort()]);
    }
    for (const listing of ['/blog/', '/en/blog/']) {
      if (state[listing]) state[listing] = digest([state[listing], published.filter(p => p.startsWith(listing)).map(p => state[p])]);
    }
    const changes = Object.keys(state).filter(path => before[path] !== state[path]).sort();
    const removed = Object.keys(before).filter(path => publicPath.test(path) && !state[path]).sort();
    const preview = { changes, removed, version: digest([changes.map(p => [p,state[p]]), removed]),
      lastAt: previous?.at, lastStatus: previous?.status };
    return { state, preview };
  }
  async preview(audit: Audit, articles: readonly PublicArticle[]) {
    return (await this.prepare(audit, articles)).preview;
  }
  async send(audit: Audit, articles: readonly PublicArticle[], version: string) {
    if (this.sending) throw new SeoError('conflict', 'Отправка уже идёт.');
    this.sending = true;
    try {
      const { state, preview } = await this.prepare(audit, articles);
      if (preview.version !== version) throw new SeoError('conflict', 'Список изменился. Обновите отчёт.');
      const paths = [...preview.changes, ...preview.removed];
      if (!paths.length || paths.length > 10000) throw new SeoError('invalid', 'Для отправки нужно от 1 до 10 000 адресов.');
      const status = await this.gateway.submit(paths, state);
      return { status, count: paths.length };
    } finally { this.sending = false; }
  }
}
