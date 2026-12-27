// Карта сайта для поисковиков: главная (/ и /en/), список блога (/blog/ и /en/blog/)
// с xhtml:link hreflang и все статьи (с lastmod по дате).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';

const SITE = 'https://projectsflow.ru';

interface AlternateLink {
  readonly hreflang: string;
  readonly href: string;
}

interface SitemapEntry {
  readonly loc: string;
  readonly priority: string;
  readonly lastmod?: string;
  readonly alternates?: readonly AlternateLink[];
}

export const GET: APIRoute = async () => {
  const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.valueOf() - a.data.date.valueOf(),
  );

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
    { loc: `${SITE}/`, priority: '1.0', alternates: homeAlternates },
    { loc: `${SITE}/en/`, priority: '1.0', alternates: homeAlternates },
    { loc: `${SITE}/blog/`, priority: '0.8', alternates: blogAlternates },
    { loc: `${SITE}/en/blog/`, priority: '0.8', alternates: blogAlternates },
    ...posts.map((p) => ({
      loc: `${SITE}/blog/${p.id}/`,
      priority: '0.7',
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
    return `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}${alts}<changefreq>weekly</changefreq><priority>${u.priority}</priority></url>`;
  })
  .join('\n')}
</urlset>
`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
