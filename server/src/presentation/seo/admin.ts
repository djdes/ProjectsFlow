import { Router, json, type Request, type Response } from 'express';
import { z } from 'zod';
import { articlePath, SeoError } from '../../domain/seo/Article.js';
import { diagnose, kinds } from '../../domain/seo/Reports.js';
import type { SeoService } from '../../application/seo/SeoService.js';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { renderArticle } from './public.js';
import { publicAnalytics } from './analytics.js';
import { articleEdit, manualRows, reportFile, syncParams } from './schemas.js';

function handler(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: (err?: unknown) => void) => {
    void fn(req, res).catch(err => {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: 'invalid', message: 'Проверьте поля и формат значений.', fields: err.issues.map(i => i.path.join('.')) });
      } else if (err instanceof SeoError) {
        const status = { invalid: 400, conflict: 409, provider: 502, unavailable: 503, not_found: 404 };
        res.status(status[err.code]).json({ error: err.code, message: err.message });
      } else next(err);
    });
  };
}

export function seoRouter(seo: SeoService) {
  const router = Router();
  router.use(requireAuth, requireAdmin);
  async function health() {
    await seo.initialize();
    const audit = await seo.files.audit();
    const posts = seo.published();
    const translations = new Map<string, (typeof posts)[number][]>();
    for (const post of posts) {
      const variants = translations.get(post.slug) ?? [];
      variants.push(post);
      translations.set(post.slug, variants);
    }
    const editorial = posts.map(p => {
      const variants = translations.get(p.slug)!;
      const home = p.locale === 'en' ? '/en/' : '/';
      return {
        path: articlePath(p), h1: p.title, title: p.title + ' · ProjectsFlow', description: p.description,
        links: [home + 'blog/', home, ...variants.filter(v => v !== p).map(articlePath)], schemas: ['BlogPosting', 'BreadcrumbList'],
        bytes: Buffer.byteLength(renderArticle(p, variants)),
      };
    });
    const catalog = audit.pages.map(page => {
      if (page.path !== '/blog/' && page.path !== '/en/blog/') return page;
      const locale = page.path === '/blog/' ? 'ru' : 'en';
      return { ...page, links: [...page.links, ...posts.filter(p => p.locale === locale).map(articlePath)] };
    });
    const check = seo.check?.status();
    const pages = diagnose([...catalog, ...editorial]).map(page => {
      const probe = check?.results[page.path];
      return { ...page, probe, warnings: [...page.warnings, ...(probe?.warnings ?? [])] };
    });
    const index = await seo.index?.preview(audit, posts);
    const { ym, ga, google, yandex } = publicAnalytics(process.env);
    return { builtAt: audit.builtAt, pages, providers: seo.configured(), index,
      analytics: { ym, ga, googleTag: !!google, yandexTag: !!yandex },
      check: check && { running: check.running, total: check.total, completed: check.completed, started: check.started } };
  }
  router.get('/health', handler(async (_req, res) => {
    const [status, summaries] = await Promise.all([health(), seo.summaries()]);
    res.json({ ...status, summaries });
  }));
  router.post('/report-file', json({limit:'4mb'}), handler(async (req, res) => {
    const { sources, rows, capturedAt } = reportFile.parse(req.body);
    const summaries = sources.map(s => ({ ...s, kind:'summary' as const, date:capturedAt.slice(0,10), capturedAt }));
    await seo.record([...summaries, ...rows.map(r => ({ ...r, imported:true as const }))], req.user!.id);
    res.json({ count: rows.length, summaries });
  }));
  router.post('/connections', handler(async (req, res) => {
    z.object({}).strict().parse(req.body);
    res.json({ sources: await seo.inspect() });
  }));
  router.post('/sitemap', handler(async (req, res) => {
    const { engine } = z.object({ engine: z.enum(['google','webmaster']) }).strict().parse(req.body);
    res.json(await seo.submitSitemap(engine));
  }));
  router.post('/indexnow', handler(async (req, res) => {
    if (!seo.index) throw new SeoError('unavailable', 'IndexNow не настроен.');
    const { version } = z.object({ version:z.string().regex(/^[a-f0-9]{64}$/) }).strict().parse(req.body);
    await seo.initialize();
    res.json(await seo.index.send(await seo.files.audit(), seo.published(), version));
  }));
  router.post('/check', handler(async (_req, res) => {
    if (!seo.check) throw new SeoError('unavailable', 'Проверка доступна на основном сайте.');
    res.json({ started: seo.check.start((await health()).pages) });
  }));
  router.get('/articles', handler(async (_req, res) => {
    const articles = await seo.editorial();
    res.json({ articles, visible: seo.published().map(articlePath) });
  }));
  router.post('/articles', handler(async (req, res) => {
    res.json(await seo.save(articleEdit.parse(req.body), req.user!.id));
  }));
  router.get('/records/:kind', handler(async (req, res) => {
    const kind = z.enum(kinds).parse(req.params.kind);
    res.json({ rows: await seo.list(kind), providers: seo.configured() });
  }));
  // Up to 200 KB of CSV can exceed the common body limit after conversion to JSON.
  router.post('/records', json({limit:'512kb'}), handler(async (req, res) => {
    const rows = manualRows.parse(req.body);
    await seo.record(rows, req.user!.id);
    res.json({ count: rows.length });
  }));
  router.post('/sync', handler(async (req, res) => {
    const { provider, from, to } = syncParams.parse(req.body);
    res.json({ count: await seo.sync(provider, from, to, req.user!.id) });
  }));
  return router;
}
