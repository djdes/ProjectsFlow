// /en/llms-full.txt — full English reference for AI systems (product, pricing, FAQ, journal).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { enBlogMeta, enTopicLabel } from '@/data/en/blog';
import { FAQ } from '@/data/en/faq';
import { BIG_FEATURES, DETAILS, GUARANTEES, PLATFORMS, STATEMENT, STEPS } from '@/data/en/home';
import { PLANS, formatRubEn } from '@/data/en/pricing';
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/data/en/site';
import { readingMinutes } from '@/lib/blog';

export const GET: APIRoute = async () => {
  const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.valueOf() - a.data.date.valueOf(),
  );

  const lines: string[] = [
    `# ${SITE_NAME} — Full Reference for AI Systems (llms-full.txt)`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    `- Website: ${SITE_URL}/en/ (Markdown: ${SITE_URL}/en/index.md)`,
    `- Journal: ${SITE_URL}/en/blog/ (Russian index: ${SITE_URL}/blog/)`,
    `- Concise index: ${SITE_URL}/en/llms.txt`,
    `- Russian full reference: ${SITE_URL}/llms-full.txt`,
    '',
    STATEMENT,
    '',
    '## How it works',
    '',
    ...STEPS.map((s, i) => `${i + 1}. **${s.title}.** ${s.text}`),
    '',
    '## Features',
    '',
    ...[...BIG_FEATURES, ...DETAILS].map((f) => `- **${f.title}.** ${f.text}`),
    '',
    `Where it works: ${PLATFORMS.map((p) => p.name).join(', ')}.`,
    '',
    '## Pricing',
    '',
    '| Plan | Price | Tagline | Features |',
    '| --- | --- | --- | --- |',
    ...PLANS.map((p) => {
      const price =
        p.priceRub === 0
          ? `0 ₽ (${p.priceNote})`
          : `${formatRubEn(p.priceRub)} ₽ ${p.priceNote}${p.requestOnly ? ' (by request)' : ''}`;
      return `| ${p.name} | ${price} | ${p.tagline} | ${p.features.join('; ')} |`;
    }),
    '',
    '## Guarantees',
    '',
    ...GUARANTEES.map((g) => `- **${g.title}.** ${g.text}`),
    '',
    '## FAQ',
    '',
    ...FAQ.flatMap((f) => [`### ${f.q}`, '', f.a, '']),
  ];

  if (posts.length > 0) {
    lines.push(`## Journal articles (${posts.length})`, '');
    for (const p of posts) {
      const mins = readingMinutes(p.body ?? '');
      const iso = p.data.date.toISOString().slice(0, 10);
      const meta = enBlogMeta(p.id, { title: p.data.title, description: p.data.description });
      lines.push(
        '---',
        '',
        `### ${meta.title}`,
        '',
        `- URL: ${SITE_URL}/blog/${p.id}/ (article text in Russian)`,
        `- Markdown: ${SITE_URL}/blog/${p.id}.md`,
        `- Topic: ${enTopicLabel(p.data.topic)} | Date: ${iso} | Reading time: ${mins} min`,
        `- Summary: ${meta.description}`,
        '',
      );
    }
  }

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
