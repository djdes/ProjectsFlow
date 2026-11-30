import { projectToneClass } from '@/lib/tone';
import { type AssignedGrouping } from '@/domain/user/UiPrefs';
import { CARD_STACK_GAP_CLASS } from '../ColumnPreview';

// === Колонки доски «Входящих» (дизайн C4) ===
// Колонка — серая панель 256px с радиусом 10px, карточки внутри с зазором 5px (на телефоне 10px); шапка 28px:
// метка-тон, счётчик, действия справа. Свёрнутая колонка — вертикальная полоска 38px.
export const INBOX_COLUMN_CLASS =
  `flex w-[86vw] max-w-[22rem] shrink-0 snap-center snap-always flex-col ${CARD_STACK_GAP_CLASS} rounded-xl bg-panel p-1.5 transition-[background-color,outline-color] duration-150 sm:w-64 sm:max-w-none`;
export const COLLAPSED_COLUMN_CLASS =
  'flex min-h-[200px] w-[38px] shrink-0 flex-col rounded-xl bg-panel transition-[background-color,outline-color] duration-150';
// Ряд колонок: свой скролл вбок, родная полоса спрятана — видимую и закреплённую снизу даёт
// SyncedStickyScrollbar (иначе внизу второй «раздвоенный» бар, как на доске).
export const COLUMNS_ROW_CLASS =
  'flex items-start snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-none pbe-2 sm:snap-none [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';
// Иконка-кнопка в шапке колонки («+», «свернуть»): 24px на десктопе, 36px на тач-экранах.
export const COLUMN_ACTION_CLASS =
  'grid size-9 shrink-0 place-items-center rounded-[5px] text-muted-foreground transition-colors hover:bg-hover hover:text-foreground sm:size-6';
// Подсветка колонки как цели броска: штрих — «сюда можно», сплошная синяя — «отпустите».
export const DROP_TARGET_CLASS = 'outline outline-1 -outline-offset-2 outline-dashed outline-drop-line';
export const DROP_OVER_CLASS = 'bg-drop outline outline-2 -outline-offset-2 outline-primary';

export const QUEUE_LABEL: Record<AssignedGrouping, string> = {
  project: 'Очередь по проектам',
  deadline: 'Очередь по срокам',
  priority: 'Очередь по приоритету',
  created: 'Очередь по дате создания',
  taskType: 'Очередь по типу',
};

// Тон метки в шапке колонки: проект — его постоянный цвет (как в сайдбаре), приоритет —
// от красного «Срочно» к синему «Низкий», остальное — нейтральный серый.
const PRIORITY_TONE: Record<string, string> = {
  '1': 'pf-tone-red',
  '2': 'pf-tone-orange',
  '3': 'pf-tone-yellow',
  '4': 'pf-tone-blue',
  none: 'pf-tone-gray',
};
export function groupToneClass(
  grouping: AssignedGrouping,
  group: { readonly key: string; readonly isInbox: boolean },
): string {
  if (grouping === 'project') return projectToneClass(group.key, group.isInbox);
  if (grouping === 'priority') return PRIORITY_TONE[group.key] ?? 'pf-tone-gray';
  return 'pf-tone-gray';
}
