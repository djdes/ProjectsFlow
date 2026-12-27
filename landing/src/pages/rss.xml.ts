import type { APIRoute } from 'astro';
import { SITE_URL } from '@/data/site';
import { publishedPosts } from '@/lib/posts';
import { xml } from '@/lib/seo';

export const GET: APIRoute = async () => {
  const items = (await publishedPosts()).map(({ id, data }) => {
    const link = xml(`${SITE_URL}/blog/${id}/`);
    return `<item>
      <title>${xml(data.title)}</title>
      <link>${link}</link><guid isPermaLink="true">${link}</guid>
      <description>${xml(data.description)}</description>
      <category>${xml(data.topic)}</category>
      <pubDate>${data.date.toUTCString()}</pubDate>
    </item>`;
  });
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
  <title>Журнал ProjectsFlow</title>
  <description>Разработка, управление проектами и работа с ИИ</description>
  <link>${SITE_URL}/blog/</link><language>ru</language>
  <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml"/>
  ${items.join('\n')}
</channel></rss>`, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
};
