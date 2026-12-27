import type { APIRoute, GetStaticPaths } from 'astro';
import { SITE_URL } from '@/data/site';
import { PLANS, formatRub } from '@/data/pricing';
import { libraryPaths, sections, type Entry } from '@/data/library';
import { readingLinks } from '@/data/library/reading';

export const getStaticPaths: GetStaticPaths = () => libraryPaths.map(path => ({
  params: { resource:path.slice(1,-1) },
}));

function content(resource: string): string[] {
  if (resource === 'resources') return [
    '# Библиотека ProjectsFlow', '',
    ...sections.map(s => `- [${s.name}](${SITE_URL}/${s.id}/) — ${s.description}`),
    `- [Тарифы](${SITE_URL}/pricing/)`, `- [Журнал](${SITE_URL}/blog/)`,
  ];
  if (resource === 'pricing') return [
    '# Тарифы ProjectsFlow', '',
    ...PLANS.flatMap(p => [`## ${p.name} · ${formatRub(p.priceRub)} ₽ ${p.priceNote}${p.requestOnly ? ' по запросу' : ''}`,
      '', p.tagline, '', ...p.features.map(f => '- ' + f), '']),
    'Для расчёта общей суммы умножьте цену на число месяцев. При подключении своей подписки Claude учтите расходы на неё отдельно.',
  ];
  const [id,slug] = resource.split('/');
  const section = sections.find(s => s.id === id)!;
  if (!slug) return [
    '# ' + section.title, '', section.description, '',
    ...section.entries.map(e => `- [${e.title}](${SITE_URL}/${id}/${e.slug}/) — ${e.description}`),
  ];
  return entryLines(resource, section.entries.find(e => e.slug === slug)!);
}

function entryLines(resource: string, page: Entry): string[] {
  return [
    '# ' + page.title, '', page.description, '',
    ...('baseline' in page ? [page.baseline, '', `[Описание сервиса](${page.source})`, ''] : []),
    '## Пример', '', page.example, '',
    ...('steps' in page ? [...page.steps.map((s,i) => `${i + 1}. ${s}`), ''] : []),
    '## Самопроверка', '', page.check, '',
    '## По теме', '',
    ...readingLinks(resource, page.related).map(link => `- [${link.title}](${SITE_URL}${link.href})`),
  ];
}

export const GET: APIRoute = ({ params }) => {
  const resource = params.resource!;
  const text = [...content(resource), '', `[Страница на сайте](${SITE_URL}/${resource}/)`, ''].join('\n');
  return new Response(text, { headers:{'Content-Type':'text/markdown; charset=utf-8'} });
};
