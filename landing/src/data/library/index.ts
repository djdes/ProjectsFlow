import { features } from './features';
import { solutions } from './solutions';
import { compare } from './compare';
import { templates } from './templates';
import { glossary } from './glossary';
import { knowledge } from './knowledge';
import { tools } from './tools';

export const sections = [
  { id: 'templates', name: 'Шаблоны', title: 'Шаблоны задач и проектных документов', description: 'Возьмите заготовку для запуска, проверки или передачи работы. Скопируйте её в карточку или скачайте в Markdown.', entries: templates },
  { id: 'tools', name: 'Калькуляторы', title: 'Калькуляторы для управления проектами', description: 'Оцените срок, бюджет и загрузку команды на своих цифрах. Все расчёты остаются в вашем браузере.', entries: tools },
  { id: 'knowledge', name: 'База знаний', title: 'База знаний ProjectsFlow', description: 'Пошаговые инструкции для команды. Как поставить задачу, проверить работу ИИ, подготовить релиз и организовать поддержку.', entries: knowledge },
  { id: 'features', name: 'Возможности', title: 'Возможности ProjectsFlow', description: 'Посмотрите, как устроена работа с задачами, ИИ-воркерами, кодом и расходами проекта на конкретных примерах.', entries: features },
  { id: 'solutions', name: 'Решения', title: 'Сценарии работы для разных команд', description: 'Выберите подходящий процесс для студии, команды разработки или личного проекта. Для каждого есть пример и способ проверки.', entries: solutions },
  { id: 'compare', name: 'Сравнения', title: 'Сравнение сервисов управления проектами', description: 'Проверьте инструменты на одной реальной задаче. Для каждого сервиса есть сценарий пилота и ссылка на описание продукта.', entries: compare },
  { id: 'glossary', name: 'Словарь', title: 'Словарь разработки и управления проектами', description: 'Что означают термины из задач, планирования и разработки. Простые определения с примерами и разбором частых ошибок.', entries: glossary },
] as const;

export const libraryPaths = ['/resources/', '/pricing/', ...sections.flatMap(s => [
  `/${s.id}/`, ...s.entries.map(e => `/${s.id}/${e.slug}/`),
])];

export type Section = typeof sections[number];
export type Entry = Section['entries'][number];
export const relatedTitles = new Map<string, string>([
  ...sections.flatMap(s => s.entries.map(e => [`${s.id}/${e.slug}`, e.title] as const)),
  ['blog/kanban-dlya-odnogo', 'Канбан для одного'],
]);
