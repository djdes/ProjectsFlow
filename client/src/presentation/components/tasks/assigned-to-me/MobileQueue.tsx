import { useDroppable } from '@dnd-kit/core';
import { Check, ChevronRight, ShieldCheck, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SwipeToAct, type SwipeAction } from '../inbox/InboxChrome';
import { CARD_STACK_GAP_CLASS } from '../ColumnPreview';
import { DROP_TARGET_CLASS, DROP_OVER_CLASS } from './boardColumnStyles';

// Свайп-обёртка карточки: есть действие — SwipeToAct, нет — карточка как есть (лишний
// узел и слушатели touch не нужны).
export function SwipeWrap({
  action,
  disabled = false,
  children,
}: {
  action: SwipeAction | null;
  disabled?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  if (!action) return <>{children}</>;
  return (
    <SwipeToAct action={action} disabled={disabled}>
      {children}
    </SwipeToAct>
  );
}

// Полоса «Готово» внизу экрана на время перетаскивания: бросок закрывает задачу. Фиксирована
// над нижней навигацией на телефоне и у нижнего края на десктопе.
export function DoneDropBar({ label }: { label: string }): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id: 'done-bar', data: { type: 'done' } });
  return (
    <div className="pointer-events-none fixed inset-x-0 inset-be-[calc(5.5rem_+_env(safe-area-inset-bottom))] z-40 flex justify-center px-4 md:inset-be-6">
      <div
        ref={setNodeRef}
        className={cn(
          'pointer-events-auto flex items-center gap-2.5 rounded-xl border border-dashed px-5 py-3 text-task font-semibold text-done-ink shadow-float transition-colors duration-150',
          isOver ? 'border-done bg-done-soft-hover' : 'border-done/60 bg-done-soft',
        )}
      >
        <Check className="size-4 shrink-0" strokeWidth={2.4} />
        {label}
      </div>
    </div>
  );
}

// Группа очереди на телефоне: строка-заголовок (стрелка, метка, число, «+») сворачивает
// группу; карточки — стопкой на всю ширину. Тот же droppable, что у колонки на десктопе:
// бросок своей карточки на группу другого проекта переносит задачу.
export function MobileQueueGroup({
  dropId,
  dropData,
  highlight,
  tag,
  count,
  collapsed,
  onToggle,
  actions = null,
  children,
}: {
  dropId: string;
  dropData: Record<string, unknown> | null;
  highlight: boolean;
  tag: React.ReactNode;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id: dropId, data: dropData ?? {}, disabled: dropData === null });
  return (
    <div
      ref={setNodeRef}
      data-pf-folder-flat
      className={cn(
        'rounded-xl bg-panel transition-[background-color,outline-color] duration-150',
        dropData !== null && highlight && (isOver ? DROP_OVER_CLASS : DROP_TARGET_CLASS),
      )}
    >
      <div className="flex items-center gap-1 pe-1.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 ps-2 text-start text-ui"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              'size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-150',
              !collapsed && 'rotate-90',
            )}
          />
          <span className="flex min-w-0 items-center">{tag}</span>
          <span className="shrink-0 tabular-nums text-muted-foreground">{count}</span>
        </button>
        {actions}
      </div>
      {!collapsed && <div className={cn('flex flex-col px-1.5 pbe-1.5', CARD_STACK_GAP_CLASS)}>{children}</div>}
    </div>
  );
}

// Док целей на время перетаскивания на телефоне — над нижней навигацией. На экране один
// раздел, и полки «В работе» могут быть скрыты; здесь цели всегда под пальцем.
const DOCK_KIND = {
  manual: { border: 'border-manual', icon: 'text-manual' },
  approval: { border: 'border-approval', icon: 'text-approval' },
  done: { border: 'border-done', icon: 'text-done' },
} as const;

function DockTarget({
  id,
  data,
  kind,
  icon,
  label,
}: {
  id: string;
  data: Record<string, unknown>;
  kind: keyof typeof DOCK_KIND;
  icon: React.ReactNode;
  label: string;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({ id, data });
  return (
    <div
      ref={setNodeRef}
      // По нему смоук-тест находит цель броска (e2e/smoke, сценарий inbox-gestures).
      data-pf-dock-target={id}
      className={cn(
        'pointer-events-auto flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl border-2 bg-raised px-2 text-xs font-semibold text-foreground shadow-float transition-[border-style,transform] duration-150',
        DOCK_KIND[kind].border,
        isOver ? 'border-solid motion-safe:scale-105' : 'border-dashed',
      )}
    >
      <span className={DOCK_KIND[kind].icon}>{icon}</span>
      <span className="max-w-full truncate">{label}</span>
    </div>
  );
}

// Цели две: «В работу» и «закончить». Закончить — та же полоса «Готово» (completeTask):
// у исполнителя при включённой приёмке она и так отправляет на утверждение, поэтому
// отдельная цель «На утверждение» рядом с ней дублировала бы её — меняется лишь подпись.
export function MobileDragDock({
  canWork,
  finish,
}: {
  canWork: boolean;
  finish: 'done' | 'approval';
}): React.ReactElement {
  return (
    <div className="pointer-events-none fixed inset-x-0 inset-be-[calc(5.25rem_+_env(safe-area-inset-bottom))] z-40 flex gap-2 px-3">
      {canWork && (
        <DockTarget
          id="dock-work"
          data={{ type: 'work', status: 'manual' }}
          kind="manual"
          icon={<Play className="size-4 fill-current" />}
          label="В работу"
        />
      )}
      <DockTarget
        id="done-bar"
        data={{ type: 'done' }}
        kind={finish}
        icon={
          finish === 'approval' ? (
            <ShieldCheck className="size-4" />
          ) : (
            <Check className="size-4" strokeWidth={2.6} />
          )
        }
        label={finish === 'approval' ? 'На утверждение' : 'Готово'}
      />
    </div>
  );
}
