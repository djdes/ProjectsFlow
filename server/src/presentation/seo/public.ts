import { withAnalytics } from './analytics.js';
import { prefersMarkdown } from '../public/promoDelivery.js';
import type { Express, Request } from 'express';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { SeoService } from '../../application/seo/SeoService.js';
import { articlePath, type PublicArticle } from '../../domain/seo/Article.js';

const site = 'https://projectsflow.ru';
const esc = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const href = (post: PublicArticle) => site + articlePath(post);
const iso = (ms: number) => new Date(ms).toISOString();
const originals = (posts: readonly PublicArticle[]) => posts.filter(p => p.locale === 'ru');
const mdPath = (p: PublicArticle) => articlePath(p).slice(0, -1) + '.md';

function articleMarkdown(p: PublicArticle) {
  return ['# ' + p.title, '', '> ' + p.description, '', href(p), '', p.body, ''].join('\n');
}

export function includeEditorialText(text: string, posts: readonly PublicArticle[], full = false, locale: 'ru'|'en' = 'ru') {
  const entries = posts.filter(p => p.locale === locale);
  if (!entries.length) return text;
  const items = entries.map(p => full ? articleMarkdown(p) :
    '- [' + p.title.replace(/[\[\]\\]/g,'\\$&') + '](' + href(p) + ') — ' + p.description);
  return text + '\n\n## ' + (locale === 'en' ? 'Editorial articles' : 'Публикации редакции') + '\n\n' + items.join(full ? '\n---\n\n' : '\n') + '\n';
}

export function includeEditorialLinks(html: string, posts: readonly PublicArticle[], locale: 'ru'|'en' = 'ru') {
  const title = locale === 'en' ? 'Editorial articles' : 'Публикации редакции';
  const links = posts.filter(p => p.locale === locale).map(p =>
    `<li><a href="${articlePath(p)}">${esc(p.title)}</a> <time datetime="${iso(p.at)}">${iso(p.at).slice(0,10)}</time></li>`);
  if (!links.length) return html;
  return html.replace(/data-blog-total(?:="")?>(\d+)</g, (_, n) => 'data-blog-total>' + (Number(n) + links.length) + '<')
    .replace('<div id="editorial-posts"></div>', () =>
      `<section id="editorial-posts"><h2>${title}</h2><ul>${links.join('')}</ul></section>`);
}

export function includeEditorialSitemap(xml: string, posts: readonly PublicArticle[]) {
  if (!posts.length) return xml;
  const bySlug = new Map<string, PublicArticle[]>();
  for (const post of posts) {
    const list = bySlug.get(post.slug) ?? [];
    list.push(post);
    bySlug.set(post.slug, list);
  }
  const sitemap = xml.includes('xmlns:xhtml=') ? xml : xml.replace('<urlset', '<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml"');
  const entry = (p: PublicArticle) => {
    const links = bySlug.get(p.slug)!.map(v =>
      `<xhtml:link rel="alternate" hreflang="${v.locale}" href="${esc(href(v))}" />`).join('');
    const fallback = `<xhtml:link rel="alternate" hreflang="x-default" href="${site}/blog/posts/${p.slug}/" />`;
    return `<url><loc>${esc(href(p))}</loc><lastmod>${iso(p.at)}</lastmod>${links}${fallback}</url>`;
  };
  return sitemap.replace('</urlset>', () => posts.map(entry).join('\n') + '\n</urlset>');
}

export function includeEditorialRss(xml: string, posts: readonly PublicArticle[]) {
  const items = originals(posts).map(p => `<item><title>${esc(p.title)}</title><link>${esc(href(p))}</link>
    <guid isPermaLink="true">${esc(href(p))}</guid><description>${esc(p.description)}</description>
    <pubDate>${new Date(p.firstPublishedAt).toUTCString()}</pubDate></item>`);
  return xml.replace(/<item>|<\/channel>/, tag => items.join('\n') + '\n' + tag);
}

const labels = {
  ru: ['Журнал', 'Открыть ProjectsFlow'], en: ['Journal', 'Open ProjectsFlow'], uz: ['Jurnal', 'ProjectsFlow’ni ochish'],
} as const;

export function renderArticle(p: PublicArticle, variants: readonly PublicArticle[]) {
  const url = href(p);
  const [journal, open] = labels[p.locale];
  const home = p.locale === 'en' ? '/en/' : '/';
  const blog = home + 'blog/';
  const body = p.body.split(/\r?\n\s*\r?\n/).map(block => block.startsWith('## ')
    ? `<h2>${esc(block.slice(3))}</h2>` : `<p>${esc(block)}</p>`).join('\n');
  const title = esc(p.title);
  const description = esc(p.description);
  const alternatives = variants.map(v => `<link rel="alternate" hreflang="${v.locale}" href="${href(v)}">`).join('');
  const links = variants.map(v => `<a lang="${v.locale}" hreflang="${v.locale}" href="${articlePath(v)}">${v.locale.toUpperCase()}</a>`).join(' · ');
  const structured = [
    { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: p.description,
      url, inLanguage: p.locale, image: site + '/og.png', datePublished: iso(p.firstPublishedAt), dateModified: iso(p.at),
      author: { '@type': 'Organization', name: 'ProjectsFlow' } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type':'ListItem', name: 'ProjectsFlow', position: 1, item: site + home },
      { '@type':'ListItem', name: journal, position: 2, item: site + blog },
      { '@type':'ListItem', name: p.title, position: 3, item: url },
    ] },
  ];
  return `<!doctype html><html lang="${p.locale}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · ProjectsFlow</title>
  <meta name="description" content="${description}"><link rel="canonical" href="${url}">${alternatives}
  <link rel="alternate" hreflang="x-default" href="${site}/blog/posts/${p.slug}/">
  <link rel="alternate" type="text/markdown" href="${site}${mdPath(p)}">
  <link rel="alternate" type="application/rss+xml" href="/rss.xml"><link rel="icon" href="/favicon.svg">
  <meta property="og:type" content="article"><meta property="og:image" content="${site}/og.png">
  <meta property="og:url" content="${url}"><meta property="og:title" content="${title}">
  <meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="${site}/og.png">
  <meta property="og:description" content="${description}"><meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify(structured).replaceAll('<','\\u003c')}</script>
  <style>body{background:oklch(13% .005 255);color:oklch(96% .01 245);font:18px/1.7 system-ui,sans-serif;
  max-inline-size:740px;margin:auto;padding:clamp(16px,5vw,60px);overflow-wrap:anywhere}
  a{color:oklch(84% .09 202)}nav{display:flex;justify-content:space-between;flex-wrap:wrap;gap:12px}
  h1{font-size:clamp(32px,5vw,52px);line-height:1.12;letter-spacing:-.03em}
  h2{line-height:1.25;margin-block-start:2em}p{white-space:pre-line}time,header p{color:oklch(77% .017 240)}
  footer{margin-block:3em}</style></head>
  <body><nav><a href="${blog}">← ${journal}</a><span>${links}</span></nav><main><article>
  <header><h1>${title}</h1><time datetime="${iso(p.at)}">${iso(p.at).slice(0,10)}</time><p>${description}</p></header>
  ${body}</article></main><footer><a href="${home}">${open} →</a></footer></body></html>`;
}

// Called only for public page routes. Do not redirect API, account or app traffic.
function canonicalPage(req: Request, path: string): string | undefined {
  const www = /^www\.projectsflow\.ru(?::(?:80|443))?$/i.test(req.headers.host ?? '');
  if (!www && !req.path.endsWith('/index.html')) return;
  const query = req.originalUrl.indexOf('?');
  return (www ? site : '') + path + (query < 0 ? '' : req.originalUrl.slice(query));
}

export function mountArticles(app: Express, seo: SeoService, dist: string, production = process.env.NODE_ENV === 'production') {
  // Releases copy into an existing directory. A removed page must stay unpublished even
  // if its old HTML or Markdown is still on disk. Keep dev rebuilds visible without a restart.
  if (production) {
    const inventory = seo.files.audit().then(a => new Set(a.pages.map(p => p.path))).catch(() => null);
    app.get(/^\/(?:index\.html|(?:en(?:\/blog)?|(?:blog|pricing|resources|templates|tools|knowledge|solutions|features|compare|glossary)(?:\/[a-z0-9-]+)?)(?:\/index\.html|\.md|\/)?)?$/, (req,res,next) => {
      void inventory.then(paths => {
        const path = req.path === '/index.html' ? '/' : req.path.replace(/(?:\/index\.html|\.md|\/)?$/, '/');
        if (paths && !paths.has(path)) {
          res.status(404).set('X-Robots-Tag','noindex').type('text').send('Страница не найдена');
          return;
        }
        const redirect = canonicalPage(req, req.path.endsWith('.md') ? req.path : path);
        if (redirect) {
          res.redirect(301, redirect);
          return;
        }
        next();
      }).catch(next);
    });
  }
  const proof = seo.index?.proof;
  if (proof) app.get('/' + proof + '.txt', (_req, res) => {
    res.set('X-Robots-Tag','noindex').type('text').send(proof);
  });
  app.get(['/llms.txt','/llms-full.txt','/blog.md','/blog/','/en/llms.txt','/en/llms-full.txt','/en/blog.md','/en/blog/'], (req,res,next) => {
    const locale = req.path.startsWith('/en/') ? 'en' : 'ru';
    const listing = /^\/(?:en\/)?blog\/?$/.test(req.path);
    if (listing && !prefersMarkdown(req.headers.accept)) return next();
    const explicit = req.path.endsWith('/blog.md');
    const file = listing || explicit ? 'blog.md' : req.path.endsWith('/llms-full.txt') ? 'llms-full.txt' : 'llms.txt';
    void readFile(resolve(dist, locale === 'en' ? 'en' : '.', file),'utf8').then(text => {
      if (explicit) res.set('X-Robots-Tag','noindex, follow');
      res.vary('Accept').set('Cache-Control','no-cache').type(file === 'blog.md' ? 'text/markdown' : 'text/plain')
        .send(includeEditorialText(text, seo.published(), file === 'llms-full.txt', locale));
    }).catch(next);
  });
  app.get('/rss.xml', (_req, res, next) => {
    void readFile(resolve(dist, 'rss.xml'), 'utf8').then(xml => {
      res.type('application/rss+xml').set('Cache-Control', 'no-cache').send(includeEditorialRss(xml, seo.published()));
    }).catch(next);
  });
  app.get(['/blog/posts/:slug.md', '/:locale(en|uz)/blog/posts/:slug.md',
    '/blog/posts/:slug', '/:locale(en|uz)/blog/posts/:slug'], (req, res, next) => {
    const variants = seo.published().filter(p => p.slug === req.params.slug);
    const post = variants.find(p => p.locale === (req.params.locale || 'ru'));
    if (!post) { res.status(404).set('X-Robots-Tag', 'noindex').type('text').send('Статья не найдена'); return; }
    res.vary('Accept').set('Cache-Control','no-cache');
    const explicit = req.path === mdPath(post);
    const redirect = production && canonicalPage(req, explicit ? mdPath(post) : articlePath(post));
    if (redirect) { res.redirect(301, redirect); return; }
    if (!explicit && articlePath(post) !== req.path) { res.redirect(301, articlePath(post)); return; }
    if (explicit || prefersMarkdown(req.headers.accept)) {
      if (explicit) res.set('X-Robots-Tag','noindex, follow');
      res.type('text/markdown').send(articleMarkdown(post));
      return;
    }
    const key = JSON.stringify(['article-v3', post, variants.map(v => v.locale)]);
    void seo.files.html(key, () => renderArticle(post, variants)).then(html => {
      res.type('html').set('Cache-Control', 'no-cache').send(withAnalytics(html));
    }).catch(next);
  });
}
