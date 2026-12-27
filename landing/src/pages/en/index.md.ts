// /en/index.md — clean English Markdown twin of the ProjectsFlow landing page for AI agents (0 SQL).
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { enBlogMeta } from '@/data/en/blog';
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
    `# ${SITE_NAME} — describe an idea, get a working product`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    `- Canonical URL: ${SITE_URL}/en/`,
    `- Russian version: ${SITE_URL}/`,
    `- Journal: ${SITE_URL}/en/blog/`,
    `- AI references: ${SITE_URL}/en/llms.txt | ${SITE_URL}/en/llms-full.txt`,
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
  ];

  if (posts.length > 0) {
    lines.push('## Latest from the journal', '');
    for (const p of posts.slice(0, 6)) {
      const mins = readingMinutes(p.body ?? '');
      const iso = p.data.date.toISOString().slice(0, 10);
      const meta = enBlogMeta(p.id, { title: p.data.title, description: p.data.description });
      lines.push(
        `- [${meta.title}](${SITE_URL}/blog/${p.id}/) (${iso}, ${mins} min, RU): ${meta.description}`,
      );
    }
    lines.push('');
  }

  lines.push('## Frequently asked questions', '');
  for (const f of FAQ) {
    lines.push(`### ${f.q}`, '', f.a, '');
  }

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
