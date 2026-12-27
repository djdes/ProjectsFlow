import { useCallback, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { ChevronRight, GitMerge, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from '@/components/ui/sonner';
import type { ApprovalPrInfo, ApprovalSummary as ApprovalSummaryData } from '@/domain/approval/ApprovalSummary';
import { useContainer } from '@/infrastructure/di/container';
import { cn } from '@/lib/utils';
import { playTaskExit } from '@/lib/taskExitFx';
import { useCompletedToday } from '@/presentation/hooks/CompletedTodayProvider';
import { CARD_STACK_GAP_CLASS } from '../ColumnPreview';
import { type SelectModifiers } from '../selection/selectionReducer';
import { TaskActionIcon } from '../TaskActionButton';
import { ApprovalSummary } from '../ApprovalSummary';
import { AcceptAllApprovalsButton } from '../AcceptAllApprovalsDialog';
import { type InboxBlockTask } from '../inboxBlockTasks';
import { APPROVAL_COLLAPSED_KEY, readStoredFlag } from './inboxStorage';
import { DROP_TARGET_CLASS } from './boardColumnStyles';
import { SwipeWrap } from './MobileQueue';
import { AcceptedCard } from './AcceptedCard';

// Полка «На утверждении» (db/150): очередь приёмки руководителя — верхняя часть колонки
// «В работе». Нейтральная зона с фиолетовой меткой (цвет статуса), карточки стопкой; при
// перетаскивании своей готовой работы зона подсвечивается как цель.
export function ApprovalShelf({
  items,
  openTaskId = null,
  onOpen,
  onChanged,
  onAccept,
  onReject,
  onWithdraw,
  isApprover,
  currentUserId,
  canDrop,
  dragActive,
  emptyHint,
  narrow = false,
  selecting = false,
  selectedIds,
  onSelectToggle,
  headerEnd,
  className,
}: {
  items: readonly InboxBlockTask[];
  openTaskId?: string | null;
  onOpen: (item: InboxBlockTask) => void;
  onChanged: () => void;
  // Сетевая мутация приёмки. Реджект пробрасывается наверх — ApprovalItemCard сам решает,
  // что делать с уже скрытой локально карточкой (вернуть на место + error-тост).
  onAccept: (item: InboxBlockTask) => Promise<void>;
  onReject: (item: InboxBlockTask) => void;
  // Исполнитель забирает свою задачу обратно («случайно нажал выполнено»).
  onWithdraw: (item: InboxBlockTask) => void;
  // Кнопки решения видит только принимающий. Исполнителю они всё равно не сработали бы:
  // сервер пускает в done лишь руководителя — показывать их значит обещать невозможное.
  isApprover: boolean;
  currentUserId: string | null;
  // Можно ли бросить в полку карточку, которую тащат прямо сейчас. Считает родитель:
  // только он знает, что именно в руке (activeDrag). false — цель погашена.
  canDrop: boolean;
  // Идёт ЛЮБОЙ drag общего контекста — нужен для штрих-намёка «сюда можно»: полка не
  // должна раскрываться только под курсором.
  dragActive: boolean;
  // Чем объяснить пустую полку. На доске сотрудника это «у него нечего принимать», а не
  // общее «сотрудники ещё ничего не сдали» — иначе руководитель читает чужую очередь как свою.
  emptyHint?: string;
  // Узкий экран (телефон): подсказки называют свайп, а не перетаскивание.
  narrow?: boolean;
  // Режим выделения: карточки полки выбираются наравне с карточками колонок, решения
  // приёмки при этом прячем — «Принять» это решение по одной задаче, а не массовое действие.
  selecting?: boolean;
  selectedIds?: ReadonlySet<string>;
  onSelectToggle?: (taskId: string, mods: SelectModifiers) => void;
  // Кнопка в правом конце шапки (свернуть колонку «В работе»).
  headerEnd?: React.ReactNode;
  className?: string;
}): React.ReactElement {
  // Цель дропа. disabled гасит её целиком: недоступная полка не попадает в коллизии,
  // не подсвечивается и не может принять карточку.
  const { setNodeRef, isOver } = useDroppable({
    id: 'approval-shelf',
    data: { type: 'approval' },
    disabled: !canDrop || selecting,
  });
  // Полку можно свернуть до шапки: длинная очередь приёмки выталкивала колонку вниз.
  // Цель дропа при этом остаётся — сдать работу можно и в свёрнутую полку.
  const [collapsed, setCollapsed] = useState<boolean>(() => readStoredFlag(APPROVAL_COLLAPSED_KEY));
  const toggleCollapsed = (): void => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(APPROVAL_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  // Пустую полку видит и рядовой исполнитель (не только принимающий) — текст по умолчанию
  // объясняет её именно ему: это цель для СВОЕЙ сделанной работы, а не чужая очередь.
  // На телефоне «В работе» и полка — один раздел без перетаскивания между колонками, поэтому
  // подсказка называет жест, который там работает.
  const defaultEmptyHint = isApprover
    ? 'Здесь появятся задачи, которые сотрудники отметили выполненными. Закрыть их можете только вы.'
    : narrow
      ? 'Сделали задачу из «В работе» — смахните её вправо, и руководитель примет работу.'
      : 'Готовую задачу перетащите сюда из «В работе» — её примет руководитель.';
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex flex-col rounded-xl p-[7px] transition-[background-color,outline-color] duration-150',
        CARD_STACK_GAP_CLASS,
        canDrop && dragActive && !isOver && DROP_TARGET_CLASS,
        isOver && 'bg-approval-zone outline outline-2 -outline-offset-2 outline-primary',
        className,
      )}
    >
      <div className="flex h-7 items-center gap-1.5 px-[3px] text-ui">
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          title={collapsed ? 'Развернуть задачи на утверждении' : 'Свернуть задачи на утверждении'}
          className="flex min-w-0 items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            aria-hidden
            className={cn(
              'size-4 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-150',
              !collapsed && 'rotate-90',
            )}
          />
          <span className="pf-tag pf-tag-lg pf-tag-plain pf-tone-approval">
            <ShieldCheck className="size-3.5 shrink-0 text-approval" strokeWidth={2.3} />
            На утверждении
          </span>
          <span className="tabular-nums text-muted-foreground">{items.length}</span>
        </button>
        {isApprover && !selecting && <AcceptAllApprovalsButton items={items} onAccept={onAccept} />}
        {headerEnd}
      </div>
      {collapsed ? null : items.length === 0 ? (
        <p className="px-1 pbe-1 text-meta leading-snug text-muted-foreground">
          {emptyHint ?? defaultEmptyHint}
        </p>
      ) : (
        items.map((item) => (
          <ApprovalItemCard
            key={item.id}
            item={item}
            open={item.id === openTaskId}
            onOpen={() => onOpen(item)}
            onChanged={onChanged}
            onReject={() => onReject(item)}
            onWithdraw={() => onWithdraw(item)}
            onAccept={onAccept}
            isApprover={isApprover}
            currentUserId={currentUserId}
            selecting={selecting}
            selected={selectedIds?.has(item.id) ?? false}
            {...(onSelectToggle ? { onSelectToggle } : {})}
          />
        ))
      )}
    </div>
  );
}

// Карточка полки «На утверждении»: «Принять» играет тот же уход карточки, что и «выполнено»
// на AcceptedCard (lib/taskExitFx: штамп галки → зелёная волна → уход вправо → схлопывание),
// и только потом сеть. Раньше конфетти/тост стреляли сразу после ответа сервера, а карточка
// висела до конца refresh() — казалось, что клик не сработал.
function ApprovalItemCard({
  item,
  open = false,
  onOpen,
  onChanged,
  onReject,
  onWithdraw,
  onAccept,
  isApprover,
  currentUserId,
  selecting = false,
  selected = false,
  onSelectToggle,
}: {
  item: InboxBlockTask;
  open?: boolean;
  onOpen: () => void;
  onChanged: () => void;
  onReject: () => void;
  onWithdraw: () => void;
  onAccept: (item: InboxBlockTask) => Promise<void>;
  isApprover: boolean;
  currentUserId: string | null;
  selecting?: boolean;
  selected?: boolean;
  onSelectToggle?: (taskId: string, mods: SelectModifiers) => void;
}): React.ReactElement {
  const { celebrate, forget } = useCompletedToday();
  const { acceptAndMergeTaskPr } = useContainer();
  const [linkedPr, setLinkedPr] = useState<ApprovalPrInfo | null>(null);
  const handleSummaryData = useCallback((summary: ApprovalSummaryData) => {
    setLinkedPr(summary.pr);
  }, []);
  // «Принять»: галка штампуется на кнопке, карточка заливается зелёным и уходит вправо, место
  // на полке схлопывается (lib/taskExitFx) — и только потом сеть. Раньше конфетти/тост
  // стреляли сразу после ответа сервера, а карточка висела до конца refresh().
  const [accepting, setAccepting] = useState(false);
  const [mergingPr, setMergingPr] = useState(false);
  const startAccept = async (origin: Element | null = null): Promise<void> => {
    if (accepting || mergingPr) return;
    setAccepting(true);
    // Конфетти — в момент нажатия, не после сети: это и есть мгновенный отклик. Если move
    // всё же упадёт, forget() ниже откатит счётчик.
    celebrate(item.id);
    const fx = await playTaskExit(item.id, 'complete', { origin });
    try {
      await onAccept(item);
    } catch (err) {
      // Сеть подвела уже ПОСЛЕ того, как карточка визуально исчезла — возвращаем её
      // и снимаем преждевременно засчитанный праздник (forget пересчитает цифру с
      // сервера, как и в rejectApproval/withdrawApproval).
      fx.restore();
      forget(item.id);
      toast.error(`Не удалось принять: ${(err as Error).message}`);
    } finally {
      setAccepting(false);
    }
  };

  const startAcceptAndMerge = async (): Promise<void> => {
    if (accepting || mergingPr || !linkedPr) return;
    setMergingPr(true);
    try {
      const result = await acceptAndMergeTaskPr.execute({
        projectId: item.projectId,
        taskId: item.id,
        prNumber: linkedPr.number,
      });
      celebrate(item.id);
      toast.success(`Задача принята, PR #${result.pr.number} смержен`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || 'Не удалось смержить PR');
    } finally {
      setMergingPr(false);
    }
  };

  const canMergeLinkedPr =
    linkedPr !== null && linkedPr.state !== 'closed' && linkedPr.state !== 'merged' && linkedPr.mergeable !== false;
  const busy = accepting || mergingPr;

  // Явные кнопки внутри карточки, а не только чекбокс: приёмка — решение, а не отметка.
  // В режиме выделения их прячем: решение принимают по одной задаче, а не пачкой.
  const footer = selecting ? null : isApprover ? (
    // Решение — справа, под большой палец: «Вернуть» левее, «Принять» у самого края.
    <div className="flex flex-wrap justify-end gap-1.5">
      <button
        type="button"
        onClick={onReject}
        disabled={busy}
        className="inline-flex h-11 items-center rounded-[10px] px-3 text-meta text-muted-foreground transition-colors hover:bg-hover hover:text-foreground active:bg-active disabled:cursor-not-allowed disabled:opacity-50 sm:h-[26px] sm:rounded-md sm:px-2.5"
      >
        Вернуть
      </button>
      {canMergeLinkedPr && linkedPr && (
        <button
          type="button"
          onClick={() => void startAcceptAndMerge()}
          disabled={busy}
          title={`Принять задачу и смержить PR #${linkedPr.number}`}
          className="inline-flex h-11 items-center gap-1 rounded-[10px] bg-primary ps-2.5 pe-3 text-meta font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-70 sm:h-[26px] sm:rounded-md sm:ps-2 sm:pe-2.5"
        >
          {mergingPr ? (
            <Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
          ) : (
            <GitMerge aria-hidden className="size-3.5" />
          )}
          <span>Смержить #{linkedPr.number}</span>
        </button>
      )}
      {/* Высота — тач-минимум 44px на телефоне, 26px на десктопе; галка — тот же глиф, что
          у «выполнено» на карточках, и так же прорисовывается при наведении. */}
      <button
        type="button"
        // Штамп галки ложится на галку самой кнопки.
        onClick={(e) => void startAccept(e.currentTarget.querySelector('svg') ?? e.currentTarget)}
        disabled={busy}
        className="pf-ai-hover inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-done-soft ps-3 pe-3.5 text-meta font-semibold text-done-ink transition-[background-color,transform] duration-150 hover:bg-done-soft-hover disabled:cursor-not-allowed disabled:opacity-70 motion-safe:active:scale-95 sm:h-[26px] sm:rounded-md sm:ps-2 sm:pe-2.5"
      >
        <TaskActionIcon name="check" className="size-[18px] [stroke-width:2.4] sm:size-3.5" />
        Принять
      </button>
    </div>
  ) : item.assignee.userId === currentUserId ? (
    // Исполнителю — выход из тупика: отправил по ошибке, забрал обратно.
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      Ждёт решения руководителя
      <button
        type="button"
        onClick={onWithdraw}
        disabled={accepting}
        title="Забрать задачу с утверждения и продолжить работу"
        className="ms-auto inline-flex h-9 items-center rounded-md px-2 text-xs font-semibold text-primary-ink transition-colors hover:bg-hover disabled:cursor-not-allowed disabled:opacity-50 sm:h-6"
      >
        Забрать
      </button>
    </div>
  ) : null;

  return (
    // Уход карточки играет lib/taskExitFx (см. startAccept) — здесь только разметка.
    <div className="grid">
      <div className="min-h-0 min-w-0">
        <div className="rounded-lg">
          {/* Свайп вправо на тач-экране — «Принять» (тот же путь, что у кнопки). */}
          <SwipeWrap
            action={
              isApprover && !selecting && !accepting
                ? { label: 'Принять', tone: 'done', onCommit: () => void startAccept() }
                : null
            }
          >
            <AcceptedCard
              item={item}
              open={open}
              onOpen={onOpen}
              onChanged={onChanged}
              onDelete={onReject}
              hideQuickActions
              showAssignee
              footer={footer && isApprover ? <><ApprovalSummary projectId={item.projectId} taskId={item.id} revision={item.updatedAt} onData={handleSummaryData} className="mbe-1.5" />{footer}</> : footer}
              selecting={selecting}
              selected={selected}
              {...(onSelectToggle ? { onSelectToggle } : {})}
            />
          </SwipeWrap>
        </div>
      </div>
    </div>
  );
}
