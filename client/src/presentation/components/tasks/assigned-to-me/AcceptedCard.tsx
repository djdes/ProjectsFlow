import { WorkerActivityBadge } from '../WorkerActivityBadge';
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { CalendarDays, Check, GitCommit, ImageIcon, MessageSquare } from 'lucide-react';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { playTaskExit } from '@/lib/taskExitFx';
import { landFromDrop } from '@/lib/dropLanding';
import { projectToneClass } from '@/lib/tone';
import { useContainer } from '@/infrastructure/di/container';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { useCompletedToday } from '@/presentation/hooks/CompletedTodayProvider';
import { useUnreadTasks } from '@/presentation/hooks/UnreadTasksProvider';
import { useCtrlOrMetaHeldAttr } from '@/presentation/hooks/useCtrlOrMetaHeld';
import type { MoveTaskInput } from '@/application/task/TaskRepository';
import { UserAvatar } from '@/presentation/components/user/UserAvatar';
import { type SelectModifiers } from '../selection/selectionReducer';
import { TaskTitleText } from '../TaskTitleText';
import { OPEN_TASK_CARD_CLASS, TASK_CARD_BODY_CLASS, taskCardTitleClass } from '../taskCardText';
import { splitTitleBody } from '@/lib/taskTitleBody';
import { Markdown } from '@/presentation/components/markdown/Markdown';
import { InboxCheckbox } from '../InboxCheckbox';
import { TaskActionButton } from '../TaskActionButton';
import { TaskGroupOriginBadge } from '../TaskGroupOriginBadge';
import { AssigneeBadge } from '../AssigneeBadge';
import { PriorityBadge } from '../PriorityBadge';
import { DeadlineBadge } from '../DeadlineBadge';
import { AwaitingReplyBadge } from '../AwaitingReplyBadge';
import { useAwaitingReply } from '@/presentation/hooks/AwaitingReplyProvider';
import { RalphModeBadge } from '../RalphMode';
import { TaskRecurrenceBadge } from '../TaskRecurrenceBadge';
import { type InboxBlockTask } from '../inboxBlockTasks';

const CREATED_DATE_FMT = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });

// === Карточки канбана (колонка = группа) ===
// Карточка задачи «Входящих» (дизайн C4): белая плашка с кольцом-тенью (в тёмной — графит с
// линией). Сверху — метка проекта (и автор работы на полке приёмки, срок — у «В работе»),
// заголовок 13.5px, первая строка описания вторичным цветом, снизу — срок и счётчики.
// Быстрые действия — плашкой в правом верхнем углу по наведению; на тач-экранах — рядом
// снизу. Клик открывает drawer, ПКМ и Ctrl+клик — «выполнено».
function AcceptedCardImpl({
  item,
  open = false,
  onOpen,
  onChanged,
  onMoveDone,
  onDelete,
  showCreatedAt = false,
  hideProjectLabel = false,
  selecting = false,
  selected = false,
  onSelectToggle,
  hideQuickActions = false,
  extraActions = null,
  footer = null,
  showAssignee = false,
  dueOnTop = false,
  doneLeaves = true,
}: {
  item: InboxBlockTask;
  open?: boolean;
  onOpen: () => void;
  onChanged: () => void;
  onMoveDone?: (input: MoveTaskInput) => Promise<unknown>;
  onDelete: () => void;
  // Отмеченная выполненной карточка уходит из списка (выполненные скрыты) — анимация ухода;
  // false — остаётся на месте зачёркнутой, только штамп галки и зелёная вспышка.
  doneLeaves?: boolean;
  // При сортировке «по дате создания» показываем дату создания в нижней строке.
  showCreatedAt?: boolean;
  // При сортировке «по проекту» колонка уже названа проектом — метка на карточке не нужна.
  hideProjectLabel?: boolean;
  // Режим выделения: клик тогает выбор вместо открытия дравера, действия карточки скрыты.
  selecting?: boolean;
  selected?: boolean;
  onSelectToggle?: (taskId: string, mods: SelectModifiers) => void;
  // Приёмка (db/150): в полке утверждения действия живут в явных кнопках «Принять» /
  // «Вернуть» (footer), поэтому плашка «готово/удалить» только путает.
  hideQuickActions?: boolean;
  // Действия перед «готово/удалить» в плашке: «Взять в работу», «Сдать на утверждение»…
  extraActions?: React.ReactNode;
  // Нижняя часть карточки (кнопки решения на полке приёмки).
  footer?: React.ReactNode;
  // Аватар и имя ответственного в верхней строке — на полке приёмки «чья это работа».
  showAssignee?: boolean;
  // Срок — в верхней строке справа (полка «В работе»), а не внизу.
  dueOnTop?: boolean;
}): React.ReactElement {
  // Перенесённая карточка прилетает в новое место из точки броска (lib/dropLanding).
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    landFromDrop(item.id, cardRef.current);
  }, [item.id]);
  const isDone = item.status === 'done';
  const { taskRepository } = useContainer();
  const { user: currentUser } = useCurrentUser();
  const { celebrate } = useCompletedToday();
  const { isUnread } = useUnreadTasks();
  // ПКМ или Ctrl/⌘+клик по карточке = «выполнить»: галка штампуется в точке нажатия,
  // карточка заливается зелёным и уходит вправо, место схлопывается (lib/taskExitFx), и только
  // потом move→done — визуально её уже нет, рефетч не даёт скачка.
  const [completing, setCompleting] = useState(false);
  const startComplete = async (origin: { x: number; y: number }): Promise<void> => {
    if (completing) return;
    setCompleting(true);
    const fx = await playTaskExit(item.id, 'complete', { origin, leave: doneLeaves });
    try {
      const moveInput: MoveTaskInput = {
        targetStatus: 'done',
        beforeTaskId: null,
        afterTaskId: null,
      };
      if (onMoveDone) await onMoveDone(moveInput);
      else await taskRepository.move(item.projectId, item.id, moveInput);
      celebrate(item.id);
      onChanged();
    } catch (err) {
      fx.restore();
      toast.error(`Не удалось выполнить: ${(err as Error).message}`);
    } finally {
      setCompleting(false);
    }
  };

  const completeByContextMenu = (e: React.MouseEvent): void => {
    // Только для своих задач, не в режиме выделения и не по уже выполненной — иначе
    // отдаём браузерное контекстное меню (preventDefault не зовём).
    if (selecting || !item.canModify || isDone || completing) return;
    e.preventDefault();
    void startComplete({ x: e.clientX, y: e.clientY });
  };

  // Второй способ — Ctrl/⌘ + ЛКМ. При зажатом модификаторе общий слушатель ставит
  // data-pf-ctrl-held на <html>, а оверлей проявляется чистым CSS без ре-рендера 100–300+ карточек.
  const canArmComplete = item.canModify && !isDone && !selecting && !completing;
  useCtrlOrMetaHeldAttr(canArmComplete);

  // Выделять можно ЛЮБУЮ карточку, в том числе без прав на изменение: пользователь хочет
  // собирать пачку свободно. Действие по такой задаче честно попадёт в «не удалось» —
  // это лучше, чем карточка, которая молча не откликается на клик.
  const selectable = selecting;
  // Заголовок/тело как на досках проектов: 1-я строка — заголовок, тело — первая строка
  // описания вторичным цветом.
  const { title, body } = splitTitleBody(item.description ?? '');
  // Метка проекта. Чужие личные входящие подписываем владельцем («Личные · Денис Волков»):
  // без имени задача выглядела бы своей, хотя запись живёт у другого человека.
  const foreignInboxOwner =
    item.isInbox && item.inboxOwner && item.inboxOwner.userId !== currentUser?.id
      ? item.inboxOwner.displayName
      : null;
  // Мне здесь адресовали комментарий, а я не ответил — бейдж «Ответить» первым в мете.
  const question = useAwaitingReply().questionFor(item.id);
  const projectLabel = item.isInbox
    ? foreignInboxOwner
      ? `Личные · ${foreignInboxOwner}`
      : 'Личные'
    : item.projectName;

  const showActions = !selecting && !hideQuickActions;
  // Кнопки действий: свои (extraActions) + «выполнено» + «удалить». Рендерятся в ДВУХ
  // раскладках: десктоп — плавающая плашка по hover, мобила — ряд под текстом. Размеры —
  // общие .pf-task-action (TaskActionButton): одна коробка и один глиф у всех кнопок.
  const doneAction = (
    <InboxCheckbox
      key="done"
      task={item}
      lastDoneTaskId={null}
      lastTodoTaskId={null}
      onChanged={onChanged}
      move={onMoveDone}
      disabled={!item.canModify}
      variant="toolbar"
      exit={doneLeaves ? 'leave' : 'pulse'}
    />
  );
  // Удаление показываем только при правах — кнопка, которая заведомо упадёт, хуже её
  // отсутствия. Чекбокс же остаётся видимым (disabled) как индикатор статуса.
  const deleteAction = item.canModify ? (
    <TaskActionButton key="delete" icon="trash" tone="danger" label="Удалить" onClick={onDelete} />
  ) : null;
  // Десктоп: «готово» первым после своих действий, корзина — последней. Телефон — зеркально,
  // как на карточке доски: «готово» у правого края, корзина ближе к середине карточки (промах
  // по ней только спросит подтверждение).
  const actions = showActions ? (
    <>
      {extraActions}
      {doneAction}
      {deleteAction}
    </>
  ) : null;
  const mobileActions = showActions ? (
    <>
      {deleteAction}
      {extraActions}
      {doneAction}
    </>
  ) : null;

  const deadline = item.deadline ? (
    <DeadlineBadge deadline={item.deadline} status={item.status} />
  ) : null;
  const showTopMeta = showAssignee || !hideProjectLabel || (dueOnTop && deadline !== null);
  const assigneeIsMe = item.assignee.userId === currentUser?.id;
  // Нижняя строка — только то, что есть: срок, приоритет, режим агента, счётчики,
  // ответственный (если не вы). Пустой строки не бывает.
  const bottomMeta = [
    question ? <AwaitingReplyBadge key="reply" question={question} /> : null,
    !dueOnTop && deadline ? <span key="due">{deadline}</span> : null,
    item.priority !== null && item.priority !== undefined ? (
      <PriorityBadge key="priority" priority={item.priority} />
    ) : null,
    item.recurrence ? <TaskRecurrenceBadge key="repeat" recurrence={item.recurrence} /> : null,
    item.groupOrigin ? (
      <TaskGroupOriginBadge key="group" origin={item.groupOrigin} createdAt={item.createdAt} className="max-w-[12rem]" />
    ) : null,
    item.ralphMode !== 'normal' ? <RalphModeBadge key="ralph" mode={item.ralphMode} /> : null,
    (item.commentCount ?? 0) > 0 ? (
      <span key="comments" className="flex shrink-0 items-center gap-1 whitespace-nowrap" title="Комментарии">
        <MessageSquare className="size-3" />
        {item.commentCount}
      </span>
    ) : null,
    (item.attachmentCount ?? 0) > 0 ? (
      <span key="files" className="flex shrink-0 items-center gap-1 whitespace-nowrap" title="Вложения">
        <ImageIcon className="size-3" />
        {item.attachmentCount}
      </span>
    ) : null,
    (item.commitCount ?? 0) > 0 ? (
      <span key="commits" className="flex shrink-0 items-center gap-1 whitespace-nowrap" title="Коммиты">
        <GitCommit className="size-3" />
        {item.commitCount}
      </span>
    ) : null,
    showCreatedAt ? (
      <span key="created" className="flex shrink-0 items-center gap-1 whitespace-nowrap" title="Создана">
        <CalendarDays className="size-3" />
        {CREATED_DATE_FMT.format(item.createdAt)}
      </span>
    ) : null,
    !showAssignee && !assigneeIsMe ? (
      <span key="assignee" className="ms-auto flex shrink-0 items-center">
        <AssigneeBadge assignee={item.assignee} />
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    // Уход карточки (выполнена / удалена) играет lib/taskExitFx поверх этой разметки и сам
    // схлопывает её место — здесь только сетка.
    // grid-cols-[minmax(0,1fr)] — не косметика: у единственной неявной колонки размер
    // `auto`, а её минимум = min-content содержимого. Карточка с неразрывным куском шире
    // колонки (длинное имя проекта, ряд nowrap-бейджей на узком экране) раздвигала трек.
    <div className="grid grid-cols-[minmax(0,1fr)]">
      {/* min-w-0 к min-h-0: у grid-элемента min-width по умолчанию auto (= min-content) и
          без сброса он сам распирает колонку — второй замок на ту же дверь. */}
      <div className="min-h-0 min-w-0">
        <div
          // data-pf-task-id — по нему протяжка резолвит карточку под указателем (useDragSelect).
          ref={cardRef}
          data-pf-task-id={item.id}
          data-pf-task-open={open || undefined}
          aria-current={open ? 'true' : undefined}
          // Вне режима выделения role/tabIndex приходят от dnd-kit на обёртке DraggableTask —
          // второй кнопки внутри кнопки не создаём. В режиме выделения атрибуты сняты, и
          // фокусируемость с ролью возвращает карточка.
          role={selecting ? 'button' : undefined}
          tabIndex={selecting ? 0 : undefined}
          aria-pressed={selectable ? selected : undefined}
          onContextMenu={completeByContextMenu}
          className={cn(
            'group relative flex cursor-pointer select-none flex-col gap-1 rounded-lg bg-card px-2.5 py-[7px] text-card-foreground shadow-card transition-[box-shadow,background-color] duration-150 hover:shadow-card-hover',
            !open && 'dark:hover:bg-card-hover',
            // Непрочитанная: синий неон по контуру. До состояний выбора/вспышки — те
            // временные и должны перебивать подсветку.
            !open && !selecting && item.priority !== 1 && isUnread(item.id) && 'pf-unread',
            // Срочная: красное свечение. Перебивает синее — «сделай сейчас» важнее «посмотри».
            !open && !selecting && item.priority === 1 && 'pf-urgent',
            selected && 'ring-2 ring-primary',
            open && !completing && OPEN_TASK_CARD_CLASS,
          )}
          onClick={(e) => {
            if (selecting) {
              if (selectable) {
                onSelectToggle?.(item.id, { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey });
              }
              return;
            }
            // Ctrl/⌘ + ЛКМ = выполнить (вместо открытия дравера).
            if ((e.ctrlKey || e.metaKey) && item.canModify && !isDone && !completing) {
              e.preventDefault();
              void startComplete({ x: e.clientX, y: e.clientY });
              return;
            }
            onOpen();
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            if (selecting) {
              if (selectable) {
                onSelectToggle?.(item.id, { shift: e.shiftKey, meta: e.metaKey || e.ctrlKey });
              }
              return;
            }
            onOpen();
          }}
        >
          {/* Аффорданс «Ctrl+клик = выполнить»: серый оверлей с зелёной галочкой поверх
              карточки, виден только при зажатом Ctrl (data-pf-ctrl-held на html) и наведении.
              pointer-events-none — клик идёт в карточку. */}
          {canArmComplete && (
            <div className="pointer-events-none absolute inset-0 z-30 hidden items-center justify-center rounded-lg bg-foreground/15 opacity-0 transition-opacity duration-150 [[data-pf-ctrl-held]_.group:hover_&]:flex [[data-pf-ctrl-held]_.group:hover_&]:opacity-100 dark:bg-black/40">
              <span className="flex size-9 items-center justify-center rounded-full bg-done text-background shadow-float ring-2 ring-background/70">
                <Check className="size-5" strokeWidth={3} />
              </span>
            </div>
          )}

          {showTopMeta && (
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              {showAssignee && (
                <span className="flex min-w-0 shrink items-center gap-1.5">
                  <UserAvatar
                    displayName={item.assignee.displayName}
                    avatarUrl={item.assignee.avatarUrl}
                    className="size-[18px] text-[8.5px]"
                  />
                  <span className="truncate">{item.assignee.displayName}</span>
                </span>
              )}
              {!hideProjectLabel && (
                <span
                  className={cn('pf-tag min-w-0', projectToneClass(item.projectId, item.isInbox))}
                  title={projectLabel}
                >
                  <span className="truncate">{projectLabel}</span>
                </span>
              )}
              {dueOnTop && deadline && <span className="ms-auto shrink-0">{deadline}</span>}
            </div>
          )}

          <div className="min-w-0">
            <WorkerActivityBadge projectId={item.projectId} taskId={item.id} />
            {item.description?.trim() ? (
              <>
                {/* Моб: весь текст задачи; десктоп — до трёх строк заголовка и строка тела. */}
                <div
                  className={cn(
                    'line-clamp-3 max-sm:line-clamp-none',
                    isDone && 'text-muted-foreground line-through decoration-muted-foreground/40',
                  )}
                >
                  <TaskTitleText title={title} className={taskCardTitleClass(title)} authoredBold />
                </div>
                {/* Тело — одна строка с многоточием (на телефоне до четырёх): высота в em от
                    своего 12.5px, поэтому вторая строка не выглядывает наполовину. */}
                {body.trim() && (
                  <div className="max-h-[1.42em] overflow-hidden text-meta max-sm:max-h-[5.68em]">
                    <Markdown
                      className={cn(TASK_CARD_BODY_CLASS, '[&>*]:line-clamp-1 max-sm:[&>*]:line-clamp-4')}
                    >
                      {body}
                    </Markdown>
                  </div>
                )}
              </>
            ) : (
              <p className="text-task text-muted-foreground">—</p>
            )}
          </div>

          {/* Нижняя строка. На телефоне с действиями — одна строка «мета слева, кнопки
              справа» (ниже), чтобы карточка не росла на отдельный ряд кнопок. */}
          {bottomMeta.length > 0 && (
            <div
              className={cn(
                'min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pbs-0.5 text-2xs text-muted-foreground',
                showActions ? 'hidden sm:flex' : 'flex',
              )}
            >
              {bottomMeta}
            </div>
          )}

          {footer && (
            // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-static-element-interactions -- проглатывает всплытие клика, сам не управляет; внутри — настоящие кнопки
            <div
              className="relative z-[1] pbs-0.5"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {footer}
            </div>
          )}

          {/* Быстрые действия — ДЕСКТОП: плашка в правом верхнем углу по hover/фокусу. */}
          {showActions && (
            // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-static-element-interactions -- быстрые действия карточки; div гасит всплытие, кнопки внутри
            <div
              className="pointer-events-none absolute end-[5px] inset-bs-[5px] z-20 hidden items-center gap-px rounded-[7px] bg-raised p-0.5 opacity-0 shadow-[0_2px_6px_oklch(16.84%_0_none/0.08)] ring-1 ring-border transition-opacity duration-150 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 sm:flex dark:shadow-none"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              {actions}
            </div>
          )}
          {/* Быстрые действия — МОБИЛА: в одной строке с мета (всегда видны, крупные). */}
          {showActions && (
            <div className="flex items-center gap-2 sm:hidden">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted-foreground">
                {bottomMeta}
              </div>
              {/* Тач-размер 40px у всех кнопок ряда — задаёт .pf-task-action (как в мобильном
                  ряду карточки доски). Порядок — зеркальный десктопному (см. mobileActions). */}
              {/* eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-static-element-interactions -- мобильный ряд действий; div гасит всплытие, кнопки внутри */}
              <div
                className="flex shrink-0 items-center"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
              >
                {mobileActions}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const AcceptedCard = memo(AcceptedCardImpl);
