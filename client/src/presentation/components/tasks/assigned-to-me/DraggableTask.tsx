import { useDraggable } from '@dnd-kit/core';
import { cn } from '@/lib/utils';
import { mergeCardClass, useTaskMergeCard } from '../merge/TaskMergeContext';
import { TaskMergeOverlay } from '../merge/TaskMergeOverlay';
import { type InboxBlockTask } from '../inboxBlockTasks';

// Обёртка-«ручка» drag'а вокруг карточки задачи. Клик (без сдвига ≥8px) проходит внутрь —
// открывается drawer / тогается чекбокс; долгий тап на мобиле стартует драг (см. sensors).
// disabled — нет прав менять задачу (canModify=false): карточка не таскается.
// selecting — режим выделения: dnd отключён полностью (как в KanbanCard), слушатели не
// навешиваются, чтобы протяжка-выделение не превращалась в перенос карточки.
// Чистое решение dnd-id карточки (тестируется без React/dnd-kit) — вынесено из компонента
// специально под ревью (Important: призрак дублировал dnd-id живой карточки). @dnd-kit/core
// 6.3.1 регистрирует draggableNodes.set(id, ...) БЕЗУСЛОВНО в useDraggable — переданный
// `disabled` его не гейтит, он влияет только на активацию сенсоров. Пока призрак
// (useExitingListItems, exiting:true) держит СТАРЫЙ снимок карточки ещё useExitingListItems'ов
// `ms`, в DOM одновременно живут призрак и уже переехавшая на новое место живая карточка с
// тем же item.id — если призрачный узел стоит в документе ПОСЛЕ живого, его unmount вычищает
// draggableNodes-запись живой карточки, и та молча перестаёт таскаться. Суффикс на ghost-id —
// не «просто не рендерить DraggableTask на призраке», потому что тогда пришлось бы дублировать
// разметку (обёртки/классы/aria) в каждом из двух мест рендера (группы-колонки и InProgressShelf);
// суффикс меняет только то, под каким id узел регистрируется, разметка остаётся одна.
export function draggableTaskId(itemId: string, ghost: boolean): string {
  // id с префиксом: в едином контексте «Входящих» та же задача может одновременно висеть
  // карточкой на доске снизу (useSortable с голым task.id) — двум draggable нельзя делить id.
  // Хендлеры блока id не используют (читают data.item), так что префикс безопасен всегда.
  return ghost ? `assigned-ghost-${itemId}` : `assigned-${itemId}`;
}

export function DraggableTask({
  item,
  disabled,
  selecting = false,
  // Карточка — призрак useExitingListItems (уже пропала из живых данных, доигрывает CSS-
  // коллапс). Всегда disabled=true у вызывающих, но id ВСЁ РАВНО должен отличаться от живой
  // карточки с тем же item.id — см. draggableTaskId.
  ghost = false,
  children,
}: {
  item: InboxBlockTask;
  disabled: boolean;
  selecting?: boolean;
  ghost?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  // Слияние задач-дублей (TaskMergeLayer): призраки и недоступные карточки не участвуют.
  const merge = useTaskMergeCard(item.id);
  const mergeOn = merge.enabled && !ghost && !disabled && !selecting;
  const mergeState = mergeOn ? merge.state : null;
  const mergeBusy = mergeState?.kind === 'merging' || mergeState?.kind === 'absorbing';
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({
    id: draggableTaskId(item.id, ghost),
    data: { type: 'task', item },
    disabled: disabled || selecting || mergeBusy,
  });
  return (
    <div
      ref={setNodeRef}
      data-merge-task-id={mergeOn ? item.id : undefined}
      {...(selecting ? {} : listeners)}
      {...(selecting ? {} : attributes)}
      onClickCapture={mergeState?.kind === 'failed' ? merge.clearFailed : undefined}
      className={cn(
        'relative rounded-lg',
        !disabled && !selecting && 'cursor-grab active:cursor-grabbing',
        isDragging && 'opacity-30',
        mergeOn && mergeCardClass(merge),
        mergeState?.kind === 'gone' && 'hidden',
      )}
    >
      {children}
      {mergeState?.kind === 'merging' && <TaskMergeOverlay stage={mergeState.stage} />}
    </div>
  );
}
