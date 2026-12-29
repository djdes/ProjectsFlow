import type { IndexNotice } from './IndexNotice.js';
import type { SiteCheck } from './SiteCheck.js';
import { asOf, editArticle, publicArticles, SeoError, type Article, type Edit, type PublicArticle } from '../../domain/seo/Article.js';
import type { Connection, Kind, Provider, SearchEngine, StoredReport } from '../../domain/seo/Reports.js';
import type { SeoFiles, SeoReports, SeoRepository } from './ports.js';

export class SeoService {
  private articles: Article[] = [];
  private ready = false;
  private initializing?: Promise<void>;
  private visible: PublicArticle[] = [];
  private refreshAt = 0;
  private syncing = new Map<string, Promise<number>>();
  private checking?: Promise<Connection[]>;
  private submitting = new Set<SearchEngine>();

  constructor(private readonly repo: SeoRepository, readonly files: SeoFiles,
    private readonly reports: SeoReports, private readonly clock = Date.now, readonly check?: SiteCheck,
    readonly index?: IndexNotice) {}

  async initialize(): Promise<void> {
    if (this.ready) return;
    this.initializing ??= this.repo.articles().then(articles => {
      this.articles = articles;
      this.ready = true;
      this.refreshAt = 0;
    }).finally(() => { this.initializing = undefined; });
    return this.initializing;
  }

  // The production process is a single PM2 fork. Public requests only read
  // the snapshot. No timer or SQL is needed at a scheduled publication boundary.
  published(): readonly PublicArticle[] {
    const now = this.clock();
    if (now >= this.refreshAt) {
      this.visible = publicArticles(this.articles, now);
      this.refreshAt = this.articles.reduce((min, a) =>
        a.scheduled && a.scheduled.at > now ? Math.min(min, a.scheduled.at) : min, Infinity);
    }
    return this.visible;
  }

  async editorial() {
    if (!this.ready) await this.initialize();
    const now = this.clock();
    return this.articles.map(a => asOf(a, now)).sort((a,b) => b.updatedMs - a.updatedMs);
  }

  async save(edit: Edit, editorId: string) {
    if (!this.ready) await this.initialize();
    const same = (a: Article) => a.slug === edit.slug && a.locale === edit.locale;
    const source = this.articles.find(a => a.slug === edit.slug && a.locale === 'ru');
    const article = editArticle(this.articles.find(same), edit, this.clock(), source);
    await this.repo.save(article, editorId);
    this.articles = [article, ...this.articles.filter(a => !same(a))];
    this.refreshAt = 0;
    return article;
  }

  configured() { return this.reports.configured(); }
  inspect() {
    this.checking ??= this.reports.inspect().finally(() => { this.checking = undefined; });
    return this.checking;
  }
  async submitSitemap(engine: SearchEngine) {
    if (this.submitting.has(engine)) throw new SeoError('conflict', 'Карта сайта уже отправляется.');
    this.submitting.add(engine);
    try { return await this.reports.submitSitemap(engine); }
    finally { this.submitting.delete(engine); }
  }
  list(kind: Kind) { return this.repo.list(kind); }
  summaries() { return this.repo.summaries(); }
  record(rows: StoredReport[], editorId: string) { return this.repo.record(rows, editorId); }

  async sync(provider: Provider, from: string, to: string, editorId: string) {
    if (!this.configured().includes(provider)) throw new SeoError('unavailable', 'Источник не настроен на сервере.');
    const key = [provider, from, to].join('/');
    const pending = this.syncing.get(key);
    if (pending) return pending;
    const task = this.reports.load(provider, from, to).then(async rows => {
      if (rows.length) await this.repo.record(rows, editorId);
      return rows.length;
    }).finally(() => this.syncing.delete(key));
    this.syncing.set(key, task);
    return task;
  }
}
