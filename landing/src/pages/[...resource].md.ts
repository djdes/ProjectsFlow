import type { APIRoute, GetStaticPaths } from 'astro';
import { SITE_URL } from '@/data/site';
import { PLANS, formatRub } from '@/data/pricing';
import { libraryPaths, libraryUpdates, sections, type Entry } from '@/data/library';
import { practiceNote } from '@/data/library/practice';
import { guides } from '@/data/library/guides';
import { calculate } from '@/lib/calculator';
import { templateLines } from '@/lib/template';
import { readingLinks } from '@/data/library/reading';

export const getStaticPaths: GetStaticPaths = () => libraryPaths.map(path => ({
  params: { resource:path.slice(1,-1) },
}));

function content(resource: string): string[] {
  if (resource === 'resources') return [
    '# Библиотека ProjectsFlow', '',
    ...guides.flatMap(guide => [
      '## ' + guide.question, '',
      ...guide.links.map(([key,label],i) => (i+1) + '. [' + label + '](' + SITE_URL + '/' + key + '/)'), '',
    ]),
    '## Все разделы', '',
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
  const note = practiceNote(resource);
  const updated = libraryUpdates.get('/' + resource + '/');
  return [
    '# ' + page.title, '', page.description, '',
    ...(updated ? ['Обновлено ' + updated.split('-').reverse().join('.'), ''] : []),
    ...('baseline' in page ? [page.baseline, '', `[Описание сервиса](${page.source})`, ''] : []),
    '## Пример', '', page.example, '',
    ...('fields' in page ? [
      '## Заполненный пример', '', ...templateLines(page, true), '',
      '## Заготовка', '', ...templateLines(page), '',
    ] : []),
    ...('steps' in page ? [...page.steps.map((s,i) => `${i + 1}. ${s}`), ''] : []),
    ...('inputs' in page ? [
      '## Формула', '', page.formula, '',
      ...page.scenarios.flatMap(item => [
        '### ' + item.label, '', ...page.inputs.map((label,i) => '- ' + label + ' — ' + item.values[i]), '',
        calculate(page.slug, item.values), '',
      ]),
    ] : []),
    '## Самопроверка', '', page.check, '',
    ...(note ? ['## ' + note.question, '', ...note.steps.flatMap(([label, explanation]) =>
      ['**' + label + '.** ' + explanation, ''])] : []),
    '## По теме', '',
    ...readingLinks(resource, page.related).map(link => `- [${link.title}](${SITE_URL}${link.href})`),
  ];
}

export const GET: APIRoute = ({ params }) => {
  const resource = params.resource!;
  const text = [...content(resource), '', `[Страница на сайте](${SITE_URL}/${resource}/)`, ''].join('\n');
  return new Response(text, { headers:{'Content-Type':'text/markdown; charset=utf-8'} });
};
