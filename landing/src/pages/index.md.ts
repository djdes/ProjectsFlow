// /index.md — чистая Markdown-версия главной страницы ProjectsFlow для ИИ-агентов (0 SQL).
import type { APIRoute } from 'astro';
import { sections } from '@/data/library';
import { publishedPosts } from '@/lib/posts';
import { FAQ } from '@/data/faq';
import { PLANS, formatRub } from '@/data/pricing';
import { BIG_FEATURES, DETAILS, GUARANTEES, PLATFORMS, STATEMENT, STEPS } from '@/data/home';
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from '@/data/site';
import { readingMinutes } from '@/lib/blog';

export const GET: APIRoute = async () => {
  const posts = await publishedPosts();

  const lines: string[] = [
    `# ${SITE_TITLE}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    `- Канонический адрес: ${SITE_URL}/`,
    `- [Подборки по задачам](${SITE_URL}/resources/)`,
    `- [Рассчитать стоимость подписки](${SITE_URL}/pricing/)`,
    ...sections.map(s => '- [' + s.name + '](' + SITE_URL + '/' + s.id + '/): ' + s.description),
    `- Журнал: ${SITE_URL}/blog/`,
    `- Справочники для ИИ: ${SITE_URL}/llms.txt | ${SITE_URL}/llms-full.txt`,
    '',
    STATEMENT,
    '',
    '## Как это работает',
    '',
    ...STEPS.map((s, i) => `${i + 1}. **${s.title}.** ${s.text}`),
    '',
    '## Возможности',
    '',
    ...[...BIG_FEATURES, ...DETAILS].map((f) => `- **${f.title}.** ${f.text}`),
    '',
    `Где работает: ${PLATFORMS.map((p) => p.name).join(', ')}.`,
    '',
    '## Тарифы',
    '',
    '| Тариф | Стоимость | Слоган | Возможности |',
    '| --- | --- | --- | --- |',
    ...PLANS.map((p) => {
      const price =
        p.priceRub === 0
          ? `0 ₽ (${p.priceNote})`
          : `${formatRub(p.priceRub)} ₽ ${p.priceNote}${p.requestOnly ? ' (по запросу)' : ''}`;
      return `| ${p.name} | ${price} | ${p.tagline} | ${p.features.join('; ')} |`;
    }),
    '',
    '## Гарантии',
    '',
    ...GUARANTEES.map((g) => `- **${g.title}.** ${g.text}`),
    '',
  ];

  if (posts.length > 0) {
    lines.push('## Свежие разборы в журнале', '');
    for (const p of posts.slice(0, 6)) {
      const mins = readingMinutes(p.body ?? '');
      const iso = p.data.date.toISOString().slice(0, 10);
      lines.push(
        `- [${p.data.title}](${SITE_URL}/blog/${p.id}/) (${iso}, ${mins} мин): ${p.data.description}`,
      );
    }
    lines.push('');
  }

  lines.push('## Частые вопросы', '');
  for (const f of FAQ) {
    lines.push(`### ${f.q}`, '', f.a, '');
  }

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
