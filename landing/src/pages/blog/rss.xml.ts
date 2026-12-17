// /blog/rss.xml — лента журнала (RSS 2.0) для Яндекс.Дзена, Feedly, Telegram-ботов-читалок
// и агрегаторов. Своего текста нет: заголовки, описания и даты — из коллекции блога,
// как у /sitemap.xml и /llms.txt. Без зависимостей (@astrojs/rss не нужен ради 30 строк).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { SITE_NAME, SITE_URL } from '@/data/site';

/** Экранирование для текстовых узлов XML. */
const xmlEscape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

export const GET: APIRoute = async () => {
  const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.valueOf() - a.data.date.valueOf(),
  );

  const feedUrl = `${SITE_URL}/blog/rss.xml`;
  // Дата ленты — дата самой свежей статьи, а не время сборки: иначе каждая выкладка
  // выглядела бы для читалок как «лента обновилась».
  const lastBuild = posts[0]?.data.date ?? new Date(0);

  const items = posts
    .map((p) => {
      const url = `${SITE_URL}/blog/${p.id}/`;
      return [
        '    <item>',
        `      <title>${xmlEscape(oneLine(p.data.title))}</title>`,
        `      <link>${url}</link>`,
        `      <guid isPermaLink="true">${url}</guid>`,
        `      <description>${xmlEscape(oneLine(p.data.description))}</description>`,
        `      <category>${xmlEscape(p.data.topic)}</category>`,
        `      <dc:creator>${xmlEscape(p.data.author)}</dc:creator>`,
        `      <pubDate>${p.data.date.toUTCString()}</pubDate>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Журнал ${SITE_NAME}</title>
    <link>${SITE_URL}/blog/</link>
    <description>Практика, архитектура, экономика и ИИ-агенты для тех, кто запускает цифровые продукты.</description>
    <language>ru</language>
    <lastBuildDate>${lastBuild.toUTCString()}</lastBuildDate>
    <atom:link href="${feedUrl}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
};
