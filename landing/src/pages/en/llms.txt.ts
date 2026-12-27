// /en/llms.txt — concise English site overview for AI assistants (llmstxt.org format).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { enBlogMeta } from '@/data/en/blog';
import { FAQ } from '@/data/en/faq';
import { PLANS, formatRubEn } from '@/data/en/pricing';
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/data/en/site';

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

export const GET: APIRoute = async () => {
  const posts = (await getCollection('blog', ({ data }) => !data.draft)).sort(
    (a, b) => b.data.date.valueOf() - a.data.date.valueOf(),
  );

  const lines: string[] = [
    `# ${SITE_NAME}`,
    '',
    `> ${oneLine(SITE_DESCRIPTION)}`,
    '',
    '## Pages',
    '',
    `- [Home (EN)](${SITE_URL}/en/): platform capabilities, pricing, and FAQ`,
    `- [Journal (EN index)](${SITE_URL}/en/blog/): articles on building products with AI`,
    `- [Home (RU)](${SITE_URL}/): Russian version`,
    '',
    '## Pricing',
    '',
    ...PLANS.map((p) => {
      const price = p.priceRub === 0 ? `free, ${p.priceNote}` : `${formatRubEn(p.priceRub)} ₽ ${p.priceNote}`;
      const request = p.requestOnly ? ', by request' : '';
      return `- ${p.name}: ${oneLine(price)}${request}. ${oneLine(p.tagline)}`;
    }),
    '',
  ];

  if (posts.length > 0) {
    lines.push('## Articles', '');
    for (const p of posts) {
      const meta = enBlogMeta(p.id, { title: p.data.title, description: p.data.description });
      lines.push(
        `- [${oneLine(meta.title)}](${SITE_URL}/blog/${p.id}/): ${oneLine(meta.description)}`,
      );
    }
    lines.push('');
  }

  lines.push('## FAQ', '');
  for (const f of FAQ) lines.push(`### ${oneLine(f.q)}`, '', oneLine(f.a), '');

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
