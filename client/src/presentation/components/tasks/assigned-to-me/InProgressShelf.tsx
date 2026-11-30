import { useEffect, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { STATUS_LABEL } from '../statusLabels';
import { cn } from '@/lib/utils';
import { EXIT_MS } from '@/presentation/hooks/useFlashExitPhase';
import { useExitingListItems } from '@/presentation/hooks/useExitingListItems';
import { useMotion } from '@/presentation/components/motion/MotionProvider';
import type { MoveTaskInput } from '@/application/task/TaskRepository';
import { ManualIcon, type SwipeAction } from '../inbox/InboxChrome';
import { CARD_STACK_GAP_CLASS } from '../ColumnPreview';
import { type SelectModifiers } from '../selection/selectionReducer';
import { type InboxBlockTask } from '../inboxBlockTasks';
import { DROP_TARGET_CLASS } from './boardColumnStyles';
import { SwipeWrap } from './MobileQueue';
import { DraggableTask } from './DraggableTask';
import { AcceptedCard } from './AcceptedCard';

// Полка «В работе»: нижняя часть колонки «В работе», куда перетаскивают задачи, которыми
// занимаются сами (статус manual — агент такие не берёт). Подсвечивается при наведении
// драга; внизу всегда штриховая подсказка-цель «перетащите сюда».
export function InProgressShelf({
  items,
  openTaskId = null,
  onOpen,
  onChanged,
  onMoveDone,
  onDelete,
  renderActions,
  swipe,
  swipeDisabled = false,
  narrow = false,
  flashKey,
  flashItemId,
  selecting = false,
  selectedIds,
  onSelectToggle,
  dragActive = false,
  headerEnd,
  className,
}: {
  items: readonly InboxBlockTask[];
  openTaskId?: string | null;
  onOpen: (item: InboxBlockTask) => void;
  onChanged: (projectId?: string) => void;
  onMoveDone?: (item: InboxBlockTask, input: MoveTaskInput) => Promise<unknown>;
  onDelete: (item: InboxBlockTask) => void;
  // Быстрые действия карточки «В работе» (сдать на утверждение, вернуть в очередь) —
  // их собирает родитель: только он знает правила приёмки.
  renderActions: (item: InboxBlockTask) => React.ReactNode;
  // Свайп вправо по карточке на тач-экране — «дальше по процессу» (готово или сдать).
  swipe?: (item: InboxBlockTask) => SwipeAction | null;
  swipeDisabled?: boolean;
  // Узкий экран (телефон): очередь в другом разделе, перетащить сюда из неё нельзя —
  // вместо штриховой цели короткая подсказка, как взять задачу в работу.
  narrow?: boolean;
  // Растёт на каждое взятие задачи в работу — полка проигрывает вспышку.
  flashKey: number;
  // Какую карточку подсветить вместе с полкой (та, что только что приехала).
  flashItemId: string | null;
  // Режим выделения: карточки полки выбираются наравне с колоночными, dnd и точечные
  // действия на это время отключены.
  selecting?: boolean;
  selectedIds?: ReadonlySet<string>;
  onSelectToggle?: (taskId: string, mods: SelectModifiers) => void;
  // Тащат карточку, которую можно взять в работу, — штрих-намёк «сюда можно».
  dragActive?: boolean;
  headerEnd?: React.ReactNode;
  className?: string;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({
    id: 'work-in-progress',
    data: { type: 'work', status: 'manual' },
    disabled: selecting,
  });
  const { animations } = useMotion();
  const [flash, setFlash] = useState(false);
  // Убранная из работы/удалённая карточка не выбрасывается из полки мгновенно — держим
  // «призрак» ещё EXIT_MS и схлопываем его CSS-ом (grid 1fr→0fr), чтобы соседи по стопке
  // подтягивались плавно, а не скачком (см. useExitingListItems).
  const displayItems = useExitingListItems(items, (t) => t.id, EXIT_MS);

  useEffect(() => {
    if (flashKey === 0 || !animations) return;
    // Снимаем класс на кадр: без этого повторная вспышка не стартует — класс уже висит.
    setFlash(false);
    const raf = requestAnimationFrame(() => setFlash(true));
    const off = window.setTimeout(() => setFlash(false), 1000);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(off);
    };
  }, [flashKey, animations]);

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'relative flex flex-col rounded-xl p-[7px] transition-[background-color,outline-color] duration-150',
        CARD_STACK_GAP_CLASS,
        dragActive && !isOver && DROP_TARGET_CLASS,
        isOver && 'bg-manual-zone outline outline-2 -outline-offset-2 outline-primary',
        flash && 'pf-shelf-flash',
        className,
      )}
    >
      <div className="flex h-7 items-center gap-1.5 px-[3px] text-ui">
        {/* Полка — это статус 'manual', и называться должна так же: «В работе» — то, что
            человек делает сам. Задача у воркера (in_progress) — «У воркера». */}
        <span className="pf-tag pf-tag-lg pf-tag-plain pf-tone-manual">
          <ManualIcon className="text-manual" />
          {STATUS_LABEL.manual}
        </span>
        <span className="tabular-nums text-muted-foreground">{items.length}</span>
        {headerEnd}
      </div>
      {displayItems.map(({ item, exiting }) => (
        // Обёртка-коллапс (аналог AcceptedCard/ApprovalItemCard): схлопывается высота,
        // соседи по стопке подтягиваются. overflow — только на exit, иначе на вспышке
        // обрезался бы ring. data-pf-collapse — исключение из pf-no-motion (globals.css).
        <div
          key={item.id}
          data-pf-collapse
          className="grid motion-safe:transition-[grid-template-rows] motion-safe:duration-300 motion-safe:ease-out"
          style={{ gridTemplateRows: exiting ? '0fr' : '1fr' }}
        >
          <div className={cn('min-h-0 min-w-0', exiting ? 'overflow-hidden' : 'overflow-visible')}>
            <div
              // rounded-lg на обёртке — чтобы вспышка (::after с border-radius: inherit)
              // повторяла скругление карточки. data-pf-collapse — ТОЖЕ здесь: без него на тач
              // pf-no-motion зануляет именно ЭТОТ opacity-transition, и карточка гасла бы
              // рывком, пока пустая коробка вокруг ещё 300мс едет схлопыванием.
              data-pf-collapse
              className={cn(
                'relative rounded-lg transition-opacity duration-200 motion-reduce:transition-none',
                flash && item.id === flashItemId && 'pf-card-flash',
                exiting && 'pointer-events-none opacity-0',
              )}
            >
              {/* Та же ловушка dnd-id, что и у ghost-групп: призрак ещё доигрывает коллапс
                  поверх уже отрисованной живой карточки этой же задачи в другом месте доски.
                  ghost={exiting} суффиксует dnd-id (см. draggableTaskId). */}
              <DraggableTask
                item={item}
                disabled={!item.canModify || exiting}
                ghost={exiting}
                selecting={selecting}
              >
                <SwipeWrap action={exiting || !swipe ? null : swipe(item)} disabled={swipeDisabled}>
                  <AcceptedCard
                    item={item}
                    open={!exiting && item.id === openTaskId}
                    onOpen={() => onOpen(item)}
                    onChanged={() => onChanged(item.projectId)}
                    onMoveDone={onMoveDone ? (input) => onMoveDone(item, input) : undefined}
                    onDelete={() => onDelete(item)}
                    extraActions={exiting ? null : renderActions(item)}
                    dueOnTop
                    selecting={selecting}
                    selected={selectedIds?.has(item.id) ?? false}
                    {...(onSelectToggle ? { onSelectToggle } : {})}
                  />
                </SwipeWrap>
              </DraggableTask>
            </div>
          </div>
        </div>
      ))}
      {!selecting &&
        (narrow ? (
          items.length === 0 && (
            <p className="px-1 pbe-1 text-meta leading-snug text-muted-foreground">
              Здесь то, чем вы заняты. Возьмите задачу из очереди&nbsp;— свайпом вправо или
              кнопкой «Взять в работу» на карточке.
            </p>
          )
        ) : (
          <div className="grid h-8 place-items-center rounded-[7px] border border-dashed border-drop-line px-2 text-center text-xs text-muted-foreground">
            {items.length === 0 ? 'Перетащите сюда задачу, которой заняты' : 'Перетащите сюда то, чем заняты'}
          </div>
        ))}
    </div>
  );
}
