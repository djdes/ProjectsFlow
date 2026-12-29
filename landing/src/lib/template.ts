import type { templates } from '@/data/library/templates';

export type ProjectTemplate = typeof templates[number];

export function templateLines(page: ProjectTemplate, filled = false) {
  return page.fields.map(field => '- ' + field.label + ' — ' + (filled ? field.example : '[…]'));
}

export function templateDocument(page: ProjectTemplate) {
  return ['# ' + page.title, '', ...templateLines(page), '', '## Самопроверка', '', page.check].join('\n');
}
