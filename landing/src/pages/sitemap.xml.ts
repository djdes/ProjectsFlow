// Карта сайта для поисковиков: главная (/ и /en/), список блога (/blog/ и /en/blog/)
// с xhtml:link hreflang и все статьи (с lastmod по дате).
import type { APIRoute } from 'astro';
import { publishedPosts } from '@/lib/posts';

import { SITE_URL as SITE } from '@/data/site';
import { libraryPaths, libraryUpdates } from '@/data/library';

interface AlternateLink {
  readonly hreflang: string;
  readonly href: string;
}

interface SitemapEntry {
  readonly loc: string;
  readonly lastmod?: string;
  readonly alternates?: readonly AlternateLink[];
}

export const GET: APIRoute = async () => {
  const posts = await publishedPosts();

  const homeAlternates: readonly AlternateLink[] = [
    { hreflang: 'ru', href: `${SITE}/` },
    { hreflang: 'en', href: `${SITE}/en/` },
    { hreflang: 'x-default', href: `${SITE}/` },
  ];

  const blogAlternates: readonly AlternateLink[] = [
    { hreflang: 'ru', href: `${SITE}/blog/` },
    { hreflang: 'en', href: `${SITE}/en/blog/` },
    { hreflang: 'x-default', href: `${SITE}/blog/` },
  ];

  const urls: SitemapEntry[] = [
    { loc: `${SITE}/`, alternates: homeAlternates },
    { loc: `${SITE}/en/`, alternates: homeAlternates },
    { loc: `${SITE}/blog/`, alternates: blogAlternates },
    { loc: `${SITE}/en/blog/`, alternates: blogAlternates },
    ...libraryPaths.map((path) => ({ loc: SITE + path, lastmod: libraryUpdates.get(path) })),
    ...posts.map((p) => ({
      loc: `${SITE}/blog/${p.id}/`,
      lastmod: p.data.date.toISOString().slice(0, 10),
    })),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls
  .map((u) => {
    const alts = (u.alternates ?? [])
      .map((a) => `<xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${a.href}" />`)
      .join('');
    return `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${alts}</url>`;
  })
  .join('\n')}
</urlset>
`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
