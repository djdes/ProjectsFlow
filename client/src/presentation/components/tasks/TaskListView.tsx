import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ImageIcon, Loader2, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { DIALOG_CLOSE_MS, playTaskExit } from '@/lib/taskExitFx';
import { useMotion } from '@/presentation/components/motion/MotionProvider';
import { AnimatedInbox } from '@/presentation/components/nav/AnimatedNavIcons';
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useTextFieldFormatting } from '@/presentation/hooks/useTextFieldFormatting';
import { useAutoGrowTextarea } from '@/presentation/hooks/useAutoGrowTextarea';
import type { Task, TaskStatus } from '@/domain/task/Task';
import type { TaskBlockedState } from '@/domain/task/TaskDependency';
import { useTasks } from '@/presentation/hooks/useTasks';
import { useProjectDependencies } from '@/presentation/hooks/useProjectDependencies';
import { BlockedBadge } from './BlockedBadge';
import { TaskDrawer, type TaskDrawerState } from './TaskDrawer';
import { ExpandableMarkdown } from './ExpandableMarkdown';
import { TaskTitleText } from './TaskTitleText';
import { splitTitleBody } from '@/lib/taskTitleBody';
import { RalphModeBadge } from './RalphMode';
import { InboxCheckbox } from './InboxCheckbox';
import { AssigneeBadge } from './AssigneeBadge';
import { DeadlineBadge } from './DeadlineBadge';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { PRIORITY_META } from '@/domain/task/priorityMeta';

const STATUS_ORDER: Record<TaskStatus, number> = {
  backlog: -1,
  manual: -0.5,
  todo: 0,
  in_progress: 1,
  // awaiting_clarification сидит между in_progress и done в пайплайне.
  awaiting_clarification: 1.5,
  // Ждёт приёмки руководителем — почти готово, но ещё не закрыто.
  pending_approval: 1.8,
  done: 2,
  // Кастомные колонки (db/154) вне пайплайна, как и 'manual' — ставим их рядом с ним,
  // между «Черновиками» и «Воркером», в порядке слотов.
  custom_1: -0.45,
  custom_2: -0.44,
  custom_3: -0.43,
  custom_4: -0.42,
  custom_5: -0.41,
};

type Props = {
  projectId: string;
  // Если false — скрываем UI коммит-привязки: секцию в диалоге, short-id в строках/заголовке.
  // Для inbox-проекта так: у него нет git-репо, привязывать нечего.
  showCommits?: boolean;
  // Скрыть выполненные (status='done'). Toggle на странице InboxPage.
  hideDone?: boolean;
};

// Плоский список задач — альтернатива канбану. UX заточен под inbox: на самом верху
// quick-add (Enter сразу создаёт), ниже плоский список без секций. Done-задачи
// перечёркиваются. Для аттачей/коммитов — клик по строке открывает диалог.
export function TaskListView({ projectId, showCommits = true, hideDone = false }: Props): React.ReactElement {
  const { tasks, loading, error, create, update, remove, refetch } = useTasks(projectId);
  const { blockedByTaskId } = useProjectDependencies(projectId);
  const { user } = useCurrentUser();
  // Открытое окно задачи переживает перезагрузку (sessionStorage пер-проект) — см. KanbanBoard.
  const drawerStoreKey = `pf-open-drawer:${projectId}`;
  const [dialog, setDialog] = useState<TaskDrawerState | null>(() => {
    try {
      const raw = sessionStorage.getItem(drawerStoreKey);
      const d = raw ? (JSON.parse(raw) as { mode?: string; status?: string }) : null;
      if (d?.mode === 'create' && typeof d.status === 'string') {
        return { mode: 'create', status: d.status as TaskStatus };
      }
    } catch {
      /* ignore */
    }
    return null;
  });
  // Гидрация edit-окна после загрузки (см. подробный комментарий в KanbanBoard):
  // hydratedRef гейтит запись, иначе persist на маунте стёр бы сохранённый edit.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current || loading) return;
    hydratedRef.current = true;
    if (dialog) return;
    try {
      const raw = sessionStorage.getItem(drawerStoreKey);
      const d = raw ? (JSON.parse(raw) as { mode?: string; taskId?: string }) : null;
      if (d?.mode === 'edit' && d.taskId) {
        const t = tasks.find((x) => x.id === d.taskId);
        if (t) setDialog({ mode: 'edit', task: t });
      }
    } catch {
      /* ignore */
    }
  }, [loading, tasks, dialog, drawerStoreKey]);
  useEffect(() => {
    if (!hydratedRef.current) return;
    try {
      if (!dialog) sessionStorage.removeItem(drawerStoreKey);
      else if (dialog.mode === 'edit') {
        sessionStorage.setItem(drawerStoreKey, JSON.stringify({ mode: 'edit', taskId: dialog.task.id }));
      } else {
        sessionStorage.setItem(drawerStoreKey, JSON.stringify({ mode: 'create', status: dialog.status }));
      }
    } catch {
      /* ignore */
    }
  }, [dialog, drawerStoreKey]);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Deep-link `?task=<id>` — открывает drawer задачи один раз после загрузки.
  // Симметрично с KanbanBoard, чтобы переброс из notification работал и в list-view.
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkedRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    const taskId = searchParams.get('task');
    if (!taskId) {
      deepLinkedRef.current = null;
      return;
    }
    if (deepLinkedRef.current === taskId) return;
    deepLinkedRef.current = taskId;
    const task = tasks.find((t) => t.id === taskId);
    // #comment-<id> из hash — ловим до очистки query (setSearchParams сбрасывает hash).
    const hashMatch = /^#comment-(.+)$/.exec(window.location.hash);
    const scrollToCommentId = hashMatch ? hashMatch[1] : undefined;
    if (task) setDialog({ mode: 'edit', task, scrollToCommentId });
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  }, [loading, tasks, searchParams, setSearchParams]);

  // Фильтр hide-done применяем ДО сортировки/группировки. Сами done-задачи
  // остаются в data — это просто скрытие в текущем view'е.
  const visible = hideDone ? tasks.filter((t) => t.status !== 'done') : tasks;

  // Сортируем по статусу (todo → in_progress → done), внутри статуса — по position.
  // Это даёт «открытые наверху, готовые внизу» без явных section-заголовков.
  const sorted = [...visible].sort((a, b) => {
    const s = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (s !== 0) return s;
    return a.position - b.position;
  });

  // Tails для footer-композера в TaskDrawer + чекбокса (afterTaskId при move'е).
  // Считаем по ВСЕМ задачам (не visible), иначе при hideDone чекбокс перемещения
  // в done будет промахиваться мимо реального хвоста.
  const sortByPos = (a: Task, b: Task): number => a.position - b.position;
  const backlogList = tasks.filter((t) => t.status === 'backlog').sort(sortByPos);
  const todoList = tasks.filter((t) => t.status === 'todo').sort(sortByPos);
  const doneList = tasks.filter((t) => t.status === 'done').sort(sortByPos);
  const backlogTail = backlogList[backlogList.length - 1] ?? null;
  const todoTail = todoList[todoList.length - 1] ?? null;
  const lastTodoTaskId = todoTail?.id ?? null;
  const lastDoneTaskId = doneList[doneList.length - 1]?.id ?? null;

  const handleDialogSubmit = async (input: {
    description: string;
    ralphMode?: import('@/domain/task/Task').RalphMode;
    assigneeUserId?: string;
    deadline?: string | null;
    priority?: import('@/domain/task/Task').TaskPriority | null;
  }): Promise<Task> => {
    if (!dialog) throw new Error('Dialog state missing');
    if (dialog.mode === 'create') return create({ ...input, status: dialog.status });
    // edit-mode: assignee/deadline/priority — отдельные PATCH через свойства.
    return update(dialog.task.id, { description: input.description, ralphMode: input.ralphMode });
  };

  const handleQuickAdd = async (description: string): Promise<void> => {
    try {
      await create({ description, status: 'todo' });
    } catch (e) {
      toast.error(`Не удалось создать: ${(e as Error).message}`);
      throw e;
    }
  };

  // Удаление через стильный диалог (см. ConfirmDeleteDialog), не window.confirm.
  const handleDelete = (task: Task): void => {
    setDeleteTarget(task);
  };
  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    // Окно закрывается сразу, карточка разлетается на осколки, её место схлопывается
    // (lib/taskExitFx) — и только потом запрос: список перерисуется без скачка.
    setDeleteTarget(null);
    setDeleting(true);
    const fx = await playTaskExit(target.id, 'delete', { delay: DIALOG_CLOSE_MS });
    try {
      await remove(target.id);
      toast.success('Задача удалена');
    } catch (err) {
      fx.restore();
      toast.error(`Не удалось удалить: ${(err as Error).message}`);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-2">
        <div className="h-14 animate-pulse rounded-lg bg-muted" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-12 animate-pulse rounded-md bg-muted" />
        ))}
      </div>
    );
  }

  if (error) {
    return <p className="text-sm text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-3">
      <QuickAddInput onSubmit={handleQuickAdd} />

      {sorted.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed bg-muted/20 py-12 text-center text-sm text-muted-foreground">
          <AnimatedInbox active className="size-8 text-muted-foreground/50" />
          <span>
            Пусто. Напиши что-нибудь сверху и&nbsp;нажми&nbsp;Enter.
          </span>
        </div>
      ) : (
        <ul className="divide-y overflow-clip rounded-lg border bg-card">
          {sorted.map((t, i) => (
            <TaskListRow
              key={t.id}
              index={i}
              task={t}
              blocked={blockedByTaskId[t.id] ?? null}
              showCheckbox
              currentUserId={user?.id ?? null}
              lastDoneTaskId={lastDoneTaskId}
              lastTodoTaskId={lastTodoTaskId}
              onEdit={() => setDialog({ mode: 'edit', task: t })}
              onDelete={() => handleDelete(t)}
              onChanged={() => void refetch()}
            />
          ))}
        </ul>
      )}

      <TaskDrawer
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={handleDialogSubmit}
        onCommitsChange={() => void refetch()}
        backlogTail={backlogTail}
        todoTail={todoTail}
        isInbox={!showCommits}
        aiProjectId={showCommits ? projectId : null}
      />

      <ConfirmDeleteDialog
        open={deleteTarget !== null}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        taskLabel={
          deleteTarget
            ? (deleteTarget.description ?? '').split('\n')[0]?.slice(0, 60).trim() || null
            : null
        }
        onConfirm={() => void confirmDelete()}
        busy={deleting}
      />
    </div>
  );
}

// Inline-input для быстрого добавления. Enter — submit, Shift+Enter — newline.
// После submit поле очищается и фокус остаётся — можно сразу набивать следующую.
function QuickAddInput({
  onSubmit,
}: {
  onSubmit: (description: string) => Promise<void>;
}): React.ReactElement {
  const [value, setValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fmt = useTextFieldFormatting(textareaRef);
  // Авто-рост quick-add поля до 12 строк (site-wide правило).
  useAutoGrowTextarea(textareaRef, value, { minRows: 1 });

  const handleSubmit = async (): Promise<void> => {
    const trimmed = value.trim();
    if (trimmed.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      setValue('');
    } catch {
      // ошибка показана в toast в caller'е; поле не чистим чтоб юзер мог поправить
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <div className="pf-field-capsule relative rounded-lg border bg-card transition-colors focus-within:border-foreground/30 focus-within:bg-background">
      <ContextMenu onOpenChange={fmt.onMenuOpenChange}>
        <ContextMenuTrigger asChild>
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              fmt.keyDownHandler(e);
              if (!e.defaultPrevented) handleKeyDown(e);
            }}
            rows={1}
            autoFocus
            disabled={submitting}
            placeholder="Что нужно сделать?"
            className="block w-full resize-none rounded-lg bg-transparent px-4 py-3 text-sm leading-snug placeholder:text-muted-foreground/70 focus:outline-none disabled:opacity-50"
          />
        </ContextMenuTrigger>
        {fmt.menuContent}
      </ContextMenu>
      {submitting && (
        <Loader2 className="absolute end-3 inset-bs-3.5 size-4 motion-safe:animate-spin text-muted-foreground" />
      )}
    </div>
  );
}

function TaskListRow({
  task,
  blocked = null,
  index,
  showCheckbox,
  lastDoneTaskId,
  lastTodoTaskId,
  onEdit,
  onDelete,
  onChanged,
}: {
  task: Task;
  blocked?: TaskBlockedState | null;
  index: number;
  showCheckbox: boolean;
  currentUserId: string | null;
  lastDoneTaskId: string | null;
  lastTodoTaskId: string | null;
  onEdit: () => void;
  onDelete: () => void;
  onChanged: () => void;
}): React.ReactElement {
  const { animations } = useMotion();
  const isDone = task.status === 'done';
  // Заголовок/тело описания (см. I3): заголовок — plain, тело — markdown.
  const { title, body } = splitTitleBody(task.description ?? '');
  const isBlocked = Boolean(blocked?.isBlocked && !isDone);
  const hasBadges =
    isBlocked ||
    (task.attachmentCount ?? 0) > 0 ||
    (task.commentCount ?? 0) > 0 ||
    task.ralphMode !== 'normal' ||
    Boolean(task.assignee) ||
    task.deadline !== null;

  return (
    <motion.li
      // Stagger-вплывание строк при появлении списка: лёгкий fade+lift, задержка
      // капается на 0.3с (длинные списки не «телепаются» секундами). Гейтится useMotion
      // (pf-no-motion / reduced-motion → мгновенно). Новые строки тоже мягко появляются.
      initial={animations ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={
        animations
          ? { duration: 0.22, ease: 'easeOut', delay: Math.min(index * 0.03, 0.3) }
          : { duration: 0 }
      }
      className={cn(
        // Notion-плотность: компактные паддинги (px-3 py-1.5), спокойный neutral-hover.
        'group flex cursor-pointer items-center gap-3 px-3 py-1.5 transition-colors hover:bg-hover',
        // Done-строка: мягкая зелёная заливка (НЕ серый/НЕ opacity) — спокойный
        // Notion-маркер готовности; чуть насыщеннее на hover. Текст остаётся читаемым.
        isDone && 'bg-success/[0.08] hover:bg-success/[0.12]',
        // Priority-accent — левый цветной border 4px. На List-row даёт визуально
        // понятный «прокрашенный» strip слева, не меняя bg и не конкурируя с
        // bg-muted hover.
        task.priority && `border-s-4 ${PRIORITY_META[task.priority].border}`,
        // Срочная задача светится красным и в списке — иначе приоритет виден только на
        // доске, а люди, живущие в списке, его пропускают.
        task.priority === 1 && !isDone && 'pf-urgent',
      )}
      onClick={onEdit}
    >
      {showCheckbox && (
        <InboxCheckbox
          task={task}
          lastDoneTaskId={lastDoneTaskId}
          lastTodoTaskId={lastTodoTaskId}
          onChanged={onChanged}
        />
      )}
      <div className="min-w-0 flex-1">
        {task.description?.trim() ? (
          // Done-текст остаётся полноцветным (Notion: готовая задача не «гасится»);
          // маркер готовности — зелёная заливка строки + чек в чекбоксе.
          // Заголовок — plain-текст (см. TaskTitleText): `---`/`- `/`* `/`# ` в начале
          // не морфятся в hr/список/heading. Тело — раскрываемый markdown.
          <>
            <TaskTitleText title={title} />
            {body.trim() && <ExpandableMarkdown>{body}</ExpandableMarkdown>}
          </>
        ) : (
          <p className="text-sm leading-snug text-muted-foreground">—</p>
        )}
        {hasBadges && (
          // Вторичная мета (дедлайн/счётчики/ralph/ответственный/относительная дата) —
          // скрыта по умолчанию, проявляется на hover строки (Notion reveal-on-hover).
          // На таче (max-sm) и при фокусе внутри строки — всегда видна.
          <div
            className={cn(
              'mbs-1 flex items-center gap-2 text-2xs text-muted-foreground transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100',
              isBlocked ? 'opacity-100' : 'opacity-0',
            )}
          >
            {isBlocked && <BlockedBadge blocked={blocked} taskStatus={task.status} />}
            <AssigneeBadge assignee={task.assignee} />
            {/* Счётчики нейтральные, как на карточке канбана: цвет в C4 — только у смысла статуса. */}
            {(task.commentCount ?? 0) > 0 && (
              <span className="flex items-center gap-1">
                <MessageSquare className="size-2.5" />
                {task.commentCount}
              </span>
            )}
            {(task.attachmentCount ?? 0) > 0 && (
              <span className="flex items-center gap-1">
                <ImageIcon className="size-2.5" />
                {task.attachmentCount}
              </span>
            )}
            <RalphModeBadge mode={task.ralphMode} />
            {task.deadline && <DeadlineBadge deadline={task.deadline} status={task.status} />}
          </div>
        )}
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
        <Button
          variant="ghost"
          size="icon"
          className="group/edit size-8"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          aria-label="Редактировать"
        >
          <Pencil className="size-3.5 motion-safe:transition-transform duration-150 group-hover/edit:-rotate-12 group-hover/edit:scale-110" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="group/del size-8 text-destructive hover:text-destructive"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          aria-label="Удалить"
        >
          <Trash2 className="size-3.5 motion-safe:transition-transform duration-150 group-hover/del:scale-110" />
        </Button>
      </div>
    </motion.li>
  );
}
