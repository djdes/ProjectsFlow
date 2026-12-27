// Карта сайта для поисковиков: главная, список блога и все статьи (с lastmod по дате).
import type { APIRoute } from 'astro';
import { publishedPosts } from '@/lib/posts';

import { SITE_URL as SITE } from '@/data/site';
import { libraryPaths } from '@/data/library';

export const GET: APIRoute = async () => {
  const posts = await publishedPosts();

  const urls: { loc: string; priority: string; lastmod?: string }[] = [
    { loc: `${SITE}/`, priority: '1.0' },
    { loc: `${SITE}/blog/`, priority: '0.8' },
    ...libraryPaths.map(path => ({ loc: SITE + path, priority: '0.7' })),
    ...posts.map((p) => ({
      loc: `${SITE}/blog/${p.id}/`,
      priority: '0.7',
      lastmod: p.data.date.toISOString().slice(0, 10),
    })),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) =>
      `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<changefreq>weekly</changefreq><priority>${u.priority}</priority></url>`,
  )
  .join('\n')}
</urlset>
`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
