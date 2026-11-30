import { useDroppable } from '@dnd-kit/core';
import { ChevronsLeft, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { CARD_STACK_GAP_CLASS, COLUMN_SCROLL_CLASS, UNREAD_GLOW_GUTTER_CLASS } from '../ColumnPreview';
import { INBOX_COLUMN_CLASS, COLLAPSED_COLUMN_CLASS, COLUMN_ACTION_CLASS, DROP_TARGET_CLASS, DROP_OVER_CLASS } from './boardColumnStyles';
import { ColumnHead, CollapsedColumnButton } from './ColumnHeader';
import type { ColumnSelection } from './ColumnHeader';
import { TimeBucketIcon } from './GroupIcons';

// Колонка канбана «по сроку» (группировка «Дедлайн») = drop-зона: дроп меняет срок задачи
// на этот бакет. Вид — как у колонок проектов.
export const BUCKET_TONE: Record<string, string> = {
  none: 'pf-tone-gray',
  today: 'pf-tone-orange',
  future: 'pf-tone-blue',
};
export function TimeBucketColumn({
  bucket,
  label,
  count,
  collapsed = false,
  onToggleCollapsed,
  selection = null,
  onSelectAll,
  onSelectNone,
  onCardsPointerDown,
  children,
}: {
  bucket: string;
  label: string;
  count: number;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  // Режим выделения: счётчик + «Все»/«Очистить» по ЭТОЙ колонке. null — режим выключен.
  selection?: ColumnSelection | null;
  onSelectAll?: (ids: readonly string[]) => void;
  onSelectNone?: (ids: readonly string[]) => void;
  // Старт протяжки-выделения (см. useDragSelect) — на контейнере карточек.
  onCardsPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const { setNodeRef, isOver, active } = useDroppable({
    id: `bucket-${bucket}`,
    data: { type: 'bucket', bucket },
  });
  const tone = BUCKET_TONE[bucket] ?? 'pf-tone-gray';
  return (
    <div
      ref={setNodeRef}
      className={cn(
        collapsed ? COLLAPSED_COLUMN_CLASS : INBOX_COLUMN_CLASS,
        active && !isOver && DROP_TARGET_CLASS,
        isOver && DROP_OVER_CLASS,
      )}
    >
      {collapsed && onToggleCollapsed ? (
        <CollapsedColumnButton label={label} count={count} toneClass={tone} onExpand={onToggleCollapsed} />
      ) : (
        <>
          <ColumnHead
            tag={
              <span className={cn('pf-tag pf-tag-lg pf-tag-plain', tone)}>
                <TimeBucketIcon bucket={bucket} />
                <span className="truncate">{label}</span>
              </span>
            }
            count={count}
            selection={selection}
            {...(onSelectAll ? { onSelectAll } : {})}
            {...(onSelectNone ? { onSelectNone } : {})}
          >
            {onToggleCollapsed && (
              <button
                type="button"
                aria-label={`Свернуть «${label}»`}
                title="Свернуть"
                onClick={onToggleCollapsed}
                className={COLUMN_ACTION_CLASS}
              >
                <ChevronsLeft className="size-3.5" />
              </button>
            )}
          </ColumnHead>
          <div
            // Хук пассивен вне режима выделения, но лишний слушатель на обычной колонке не вешаем.
            onPointerDown={selection ? onCardsPointerDown : undefined}
            className={cn('flex min-h-[3rem] flex-col', CARD_STACK_GAP_CLASS, COLUMN_SCROLL_CLASS, UNREAD_GLOW_GUTTER_CLASS)}
          >
            {children}
          </div>
        </>
      )}
    </div>
  );
}

// Колонка-группа (сортировки проект/дата/приоритет/тип) как drop-цель: свою карточку можно
// бросить на колонку другого проекта (перенос в проект). data=null — цель выключена,
// обычная колонка. Подсветка — только пока тащат то, что сюда можно бросить (highlight).
export function GroupDropColumn({
  id,
  data,
  highlight,
  className,
  // Колонка сейчас схлопывается (группа опустела) — её собственный opacity-переход
  // (см. className вызывающего кода) получает data-pf-collapse, иначе на тач он
  // проседает в 0.01ms под pf-no-motion отдельно от grid-схлопывания враппера снаружи.
  // Не ставим атрибут БЕЗУСЛОВНО — иначе он заодно форсировал бы duration и у
  // соседней подсветки броска, которой сейчас это не касается.
  exiting = false,
  children,
}: {
  id: string;
  data: Record<string, unknown> | null;
  highlight: boolean;
  className: string;
  exiting?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id, data: data ?? {}, disabled: data === null });
  return (
    <div
      ref={setNodeRef}
      {...(exiting ? { 'data-pf-collapse': true } : {})}
      className={cn(
        className,
        // Пока тащат подходящую карточку: все колонки-цели получают штрих-намёк, а та, что под
        // курсором, — сплошную рамку и тинт. Одно из двух, не оба разом.
        data !== null && highlight && (isOver ? DROP_OVER_CLASS : DROP_TARGET_CLASS),
      )}
    >
      {children}
    </div>
  );
}

// Фантомная drop-колонка: появляется ПЕРВОЙ в ряду, пока тащат карточку с доски.
// «Другой проект…» / «Другой приоритет…» — дроп открывает соответствующий пикер
// (data {type:'phantom', kind}).
export function PhantomDropColumn({
  id,
  kind,
  icon: Icon,
  label,
  hint,
}: {
  id: string;
  kind: 'project' | 'priority';
  icon: LucideIcon;
  label: string;
  hint: string;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id, data: { type: 'phantom', kind } });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex w-40 shrink-0 snap-center snap-always flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-drop-line bg-panel px-3 py-4 text-center transition-[background-color,border-color] duration-200 sm:w-44',
        isOver && 'border-primary bg-drop',
      )}
    >
      <Icon className={cn('size-5', isOver ? 'text-primary' : 'text-muted-foreground')} />
      <span className="text-xs font-medium text-foreground">{label}</span>
      <span className="text-2xs leading-tight text-muted-foreground">{hint}</span>
    </div>
  );
}
