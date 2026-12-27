import { BoardSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isFromGroup } from '@/domain/task/groupOriginFilter';
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  defaultDropAnimationSideEffects,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
} from '@dnd-kit/core';
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  Bot,
  CalendarClock,
  Filter,
  Flag,
  MessagesSquare,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { cn } from '@/lib/utils';
import { DIALOG_CLOSE_MS, playTaskExit } from '@/lib/taskExitFx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { toast } from '@/components/ui/sonner';
import type { RunMode, Task, TaskPriority, TaskStatus } from '@/domain/task/Task';
import { TASK_STATUSES, TASK_PRIORITIES } from '@/domain/task/Task';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { useCompletedToday } from '@/presentation/hooks/CompletedTodayProvider';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { SyncedStickyScrollbar } from './SyncedStickyScrollbar';
import { SidebarResizingContext, useSidebarResizing } from '@/presentation/layout/sidebarResizingContext';
import { stashComposerDraft } from './composerDraft';
import { useTasks } from '@/presentation/hooks/useTasks';
import { useProjectDependencies } from '@/presentation/hooks/useProjectDependencies';
import { useTaskMoveUndo } from '@/presentation/hooks/useTaskMoveUndo';
import { useBulkTaskActions } from '@/presentation/hooks/useBulkTaskActions';
import { useDoneSortOrder, type DoneSortOrder } from '@/presentation/hooks/useDoneSortOrder';
import { useCollapsingPresence } from '@/presentation/hooks/useCollapsingPresence';
import { EXIT_MS } from '@/presentation/hooks/useFlashExitPhase';
import { useColumnTypeFilter } from '@/presentation/hooks/useColumnTypeFilter';
import { getTaskCreationDeadline } from '@/domain/task/defaultTaskDeadline';
import { TASK_TYPE_META, matchesTypeFilter } from '@/domain/task/taskTypeMeta';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { LIVE_CHANGED_EVENT } from '@/presentation/hooks/useNotificationStream';
import { KanbanColumn } from './KanbanColumn';
import { TaskMergeLayer } from './merge/TaskMergeContext';
import { toMergeInfo, useTaskMerge } from '@/presentation/hooks/useTaskMerge';
import { KanbanColumnMenu } from './KanbanColumnMenu';
import { WorkerLockOffer } from './WorkerLockOffer';
import { useWorkerEnabled } from '@/presentation/hooks/useWorkerEnabled';
import { useUsage } from '@/presentation/usage/UsageProvider';
import { useUpgradeDialog } from '@/presentation/usage/UpgradeDialogProvider';
import { isWorkerLockedByPlan } from './workerHandoff';
import { BulkActionBar } from './BulkActionBar';
import { bulkSnapshotFrom } from './bulkUndo';
import {
  nextAnchor,
  nextSelection,
  selectAll,
  selectNone,
  type SelectModifiers,
} from './selection/selectionReducer';
import { useDragSelect } from './selection/useDragSelect';
import { KanbanHiddenColumnsMenu } from './KanbanHiddenColumnsMenu';
import { KANBAN_COLOR_CLASSES } from './kanbanColors';
import { STATUS_LABEL, quickPromoteNext, resolveStatusLabel } from './statusLabels';
import { TaskDrawer, type TaskDrawerState } from './TaskDrawer';
import { useKanbanSettings } from '@/presentation/hooks/useKanbanSettings';
import {
  activeCustomSlots,
  isColumnHidden,
  isCustomKanbanSlot,
  kanbanColumnOrder,
  resolveColumnColor,
  resolveColumnLabel,
  type KanbanColumnStatus,
  type VisibleKanbanStatus,
} from '@/domain/kanban/KanbanSettings';
import { KanbanAddColumnButton } from './KanbanAddColumnButton';
import { TaskDragPill } from './assigned-to-me/DragPills';
import { snapToCursor } from './assigned-to-me/dndModifiers';
import { useOptionalProjectsContext } from '@/presentation/hooks/ProjectsProvider';
import { useOptionalWorkspacesContext } from '@/presentation/hooks/WorkspacesProvider';
import { useUnreadTasks } from '@/presentation/hooks/UnreadTasksProvider';
import { useAwaitingReply } from '@/presentation/hooks/AwaitingReplyProvider';
import { taskOriginLabel } from '@/presentation/hooks/taskOriginLabel';
import { BoardWorkShelf } from './BoardWorkShelf';
import { BoardColumnTabs } from './BoardColumnTabs';
import { dropPoint, rememberDrop } from '@/lib/dropLanding';
import { KanbanCard } from './KanbanCard';
import { CardActionsSheet } from './CardActionsSheet';
import { haptic } from '@/lib/haptics';
import { plainTaskTitle } from '@/lib/taskTitleBody';
import type { ViewCreateRequest } from './views/board/boardShared';
import {
  applyViewSort,
  matchesFilters,
  type ViewFilters,
  type ViewSort,
} from './views/viewShared';
import { ViewLoadFeedback } from './views/ViewLoadFeedback';

// Бейдж фильтра колонки говорит о МНОЖЕСТВЕ показанных задач («Баги» / «Фичи»), а не об
// одной — в отличие от TASK_TYPE_META.label (ед. число), который используется на карточках
// задач и трогать его в угоду бейджу нельзя.
const TYPE_FILTER_LABEL_PLURAL: Record<'bug' | 'feature', string> = {
  bug: 'Баги',
  feature: 'Фичи',
};

type Props = {
  projectId: string;
  // Если false — TaskDrawer не показывает секцию коммитов. Для inbox-проекта так:
  // у него нет git-репо, привязывать нечего.
  showCommits?: boolean;
  // Имя проекта — пробрасывается в TaskDrawer как контекстный заголовок. В inbox не передаём.
  projectName?: string;
  // Скрыть выполненные (status='done'). Toggle на странице InboxPage.
  hideDone?: boolean;
  // Количество участников проекта. > 1 ⇒ показываем фильтр по ответственному.
  memberCount?: number;
  // Открыть диалог «Автоматизация» (кнопка в пустом состоянии доски). Передаёт TasksPage.
  onOpenAutomation?: () => void;
  // Full-bleed доски (Notion-style): отрицательные margin'ы, выносящие ряд колонок и
  // закреплённый горизонтальный скролл во всю ширину окна (в край обложки/плашки), и
  // левый padding, задающий начальный отступ первой колонки (который «уезжает» при скролле).
  // Значения зависят от паддинга страницы, поэтому передаются снаружи. По умолчанию — без bleed.
  bleedNegClass?: string;
  bleedPadClass?: string;
  // Верхний офсет для sticky-шапок колонок (Notion: при скролле липнут заголовки
  // колонок, а не строка вкладок). undefined — не закрепляем (инбокс).
  stickyHeaderTop?: number;
  // Запрос из общего правого toolbar отображений. Нужен проектной доске, чтобы
  // «Создать» и выбор колонки работали так же, как в таблице/списке/календаре.
  createRequest?: ViewCreateRequest | null;
  viewFilters?: ViewFilters;
  viewSort?: ViewSort | null;
  canEdit?: boolean;
  // Columns (rename, colour, hide, add/delete) and automation belong to the project's own
  // workspace: a guest of a shared project (db/182) works with tasks but cannot manage
  // the board. undefined — same as canEdit.
  canManageColumns?: boolean;
};

// Локальная ISO-дата 'YYYY-MM-DD' (без UTC-сдвига) — для сравнения с deadline.
function localIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Тихий dropdown-фильтр доски: ТОЛЬКО иконка (Notion-стиль, компактный тулбар). Название
// фильтра и текущее значение — в тултипе; активный фильтр подсвечен акцентом и помечен
// точкой-индикатором (текст ушёл в тултип, поэтому «включённость» несёт точка).
function FilterDropdown({
  icon,
  label,
  active,
  options,
  onSelect,
}: {
  icon: React.ReactNode;
  // Ярлык фильтра / текущее значение — в aria-label и тултипе (в самой кнопке текста нет).
  label: string;
  active: boolean;
  options: ReadonlyArray<{ key: string; label: string; dotClass?: string }>;
  onSelect: (key: string) => void;
}): React.ReactElement {
  return (
    <DropdownMenu>
      <TooltipProvider delayDuration={550} skipDelayDuration={120}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={label} className={cnFilterTrigger(active)}>
                {icon}
                {active && (
                  <span
                    aria-hidden
                    className="absolute end-0.5 inset-bs-0.5 size-1.5 rounded-full bg-primary ring-2 ring-background"
                  />
                )}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <DropdownMenuContent align="start" className="min-w-[180px]">
        {options.map((o) => (
          <DropdownMenuItem key={o.key} onClick={() => onSelect(o.key)} className="gap-2">
            {o.dotClass && <span className={`size-2.5 rounded-full ${o.dotClass}`} aria-hidden />}
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function cnFilterTrigger(active: boolean): string {
  return [
    // На тач-экранах поднимаем до 36px (max-sm:size-9) — пальцем в 28px кнопку не попасть;
    // на десктопе остаётся компактный size-7.
    'relative inline-flex size-7 max-sm:size-9 shrink-0 items-center justify-center rounded-md transition-colors',
    active
      ? 'bg-primary/10 text-primary'
      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  ].join(' ');
}

// Какие колонки реально рисуем. in_progress и awaiting_clarification не имеют
// собственных колонок — задачи в этих статусах визуально живут в TODO с badge'ом
// статуса справа снизу. См. KanbanCard. 'manual' — собственная колонка между
// backlog и todo: парковка для задач, которые делает человек руками.

// Маппинг реального статуса в визуальную колонку.
function toVisibleStatus(status: TaskStatus): TaskStatus {
  if (status === 'in_progress' || status === 'awaiting_clarification') return 'todo';
  return status;
}

// Коллизия для доски (Notion-точность) вынесена в компонент (нужен ref для передачи
// решения before/after в handleDragOver) — см. makeBoardCollision ниже.

// Длительность drop-анимации в ms. Используется и dnd-kit'ом для position-lerp'а оверлея,
// и motion'ом для exit-анимации rotate/scale у обёртки preview — они должны быть равны.
export const DROP_DURATION_MS = 320;
export const DROP_EASING_BEZIER = [0.32, 0.72, 0, 1] as const; // Apple smooth-spring, без длинного хвоста

// Drop-анимация: «приземление» карточки в новый слот.
// opacity у active === стартовое значение source-card (см. KanbanCard: isDragging → opacity-30),
// затем side-effect плавно возвращает к 1.
export const DROP_ANIMATION: DropAnimation = {
  duration: DROP_DURATION_MS,
  easing: `cubic-bezier(${DROP_EASING_BEZIER.join(', ')})`,
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: { opacity: '0.3' },
    },
  }),
};

// Измеряем контейнеры перед началом перетаскивания (не на каждом кадре), чтобы не вызывать
// лишние reflow 200+ карточек на каждом шаге drag.
export const MEASURING_CONFIG = {
  droppable: { strategy: MeasuringStrategy.BeforeDragging },
};

function groupByStatus(tasks: Task[], doneOrder: DoneSortOrder): Record<TaskStatus, Task[]> {
  // Группируем по визуальной колонке: in_progress / awaiting_clarification визуально
  // лежат в TODO (статус на task'е сохраняется и отображается badge'ом справа снизу).
  // Строим из TASK_STATUSES, а не литералом: новый статус (например слот кастомной
  // колонки, db/154) иначе давал бы undefined-бакет и падение на первой же задаче.
  const out = Object.fromEntries(TASK_STATUSES.map((s) => [s, [] as Task[]])) as Record<
    TaskStatus,
    Task[]
  >;
  for (const t of tasks) out[toVisibleStatus(t.status)].push(t);
  for (const s of TASK_STATUSES) {
    if (s === 'done') {
      // Готовые сортируем по времени завершения (updatedAt), а не по position:
      // перенос в done обновляет updatedAt, поэтому свежевыполненная задача сама
      // встаёт наверх при 'newest'. Это развязывает порядок done с position и не
      // конфликтует с drag-математикой (она привязана к position в остальных колонках).
      const dir = doneOrder === 'newest' ? -1 : 1;
      out[s].sort((a, b) => dir * (a.updatedAt.getTime() - b.updatedAt.getTime()));
    } else {
      out[s].sort((a, b) => a.position - b.position);
    }
  }
  return out;
}

export function KanbanBoard({
  projectId,
  showCommits = true,
  projectName,
  hideDone = false,
  memberCount,
  onOpenAutomation,
  bleedNegClass = '',
  bleedPadClass = '',
  stickyHeaderTop,
  createRequest,
  viewFilters,
  viewSort = null,
  canEdit = true,
  canManageColumns: canManageColumnsProp,
}: Props): React.ReactElement {
  const canManageColumns = canEdit && (canManageColumnsProp ?? true);
  const { tasks, loading, error, create, update, move, remove, refetch } = useTasks(projectId);
  const { blockedByTaskId } = useProjectDependencies(projectId);
  // Слияние задач-дублей: удержание карточки над серединой другой → окно → диспетчер.
  const merge = useTaskMerge({
    onMerged: async () => {
      await refetch();
    },
  });
  const moveWithUndo = useTaskMoveUndo(projectId, tasks, move);
  const { user } = useCurrentUser();
  // isInbox = это inbox-board (задаётся через showCommits=false — у inbox нет git-репо).
  // Чекбокс «выполнено» показываем на ВСЕХ досках (inbox и проекты): клик → done,
  // снятие → restore прежней колонки (status_before_done). Сервер сам гейтит право
  // (move_task=editor): viewer получит 403 + revert, как и при drag'е.
  const isInbox = !showCommits;
  const isShared = !isInbox && (memberCount ?? 0) > 1;
  // Общие (на проект) настройки доски: цвета/переименования/скрытие колонок + глобальные
  // дефолтные цвета юзера. Резолв цвета/подписи делаем на лету при рендере колонок.
  const { settings, defaults, setColor, setLabel, setHidden, createColumn, deleteColumn } =
    useKanbanSettings(projectId);
  // I6: на бесплатном тарифе колонка «Воркер» (todo) заперта оффером апгрейда. Админ/владелец
  // безлимитного доступа не гейтится. В inbox воркера нет — там замок не нужен.
  const { usage } = useUsage();
  const { open: openUpgrade } = useUpgradeDialog();
  const workerLocked = !isInbox && isWorkerLockedByPlan(usage);
  // Воркер выключен в пространстве (db/152) — колонки «Воркер» на доске нет вообще: ни
  // среди видимых, ни в меню скрытых, ни как цель drag'а. Задачи в 'todo' туда попасть уже
  // не могут (сервер их не принимает), а лежавшие раньше увёл в «Черновики» сам тумблер.
  const workerEnabled = useWorkerEnabled();
  // Контексты, которые раньше слушала каждая из 200+ KanbanCard — читаем один раз на доске
  // и передаём вниз примитивами/мемоизированными колбэками, чтобы React.memo(KanbanCard) работал.
  const projectsCtx = useOptionalProjectsContext();
  const workspacesCtx = useOptionalWorkspacesContext();
  const { isUnread } = useUnreadTasks();
  const { questionFor } = useAwaitingReply();
  const currentWorkspaceId = workspacesCtx?.current?.id ?? null;
  const canApproveWork =
    workspacesCtx?.current?.role === 'lead' || workspacesCtx?.current?.role === 'owner';
  const projectsById = useMemo(
    () => new Map((projectsCtx?.data ?? []).map((p) => [p.id, p])),
    [projectsCtx?.data],
  );
  const getOriginLabel = useCallback(
    (task: Task): string | null =>
      taskOriginLabel(projectsById.get(task.projectId) ?? null, currentWorkspaceId, task),
    [projectsById, currentWorkspaceId],
  );
  // Порядок колонок доски = встроенные + активные кастомные (db/154), на своих позициях.
  const boardStatuses = kanbanColumnOrder(settings).filter((s) => workerEnabled || s !== 'todo');
  // Перезагрузка страницы не должна закрывать открытое окно задачи. Какое окно открыто
  // (edit-<taskId> / create-<status>) держим в sessionStorage пер-проект — переживает
  // reload, чистится на закрытие. Черновик create-формы хранит сам TaskDrawer.
  const drawerStoreKey = `pf-open-drawer:${projectId}`;
  const [dialog, setDialog] = useState<TaskDrawerState | null>(() => {
    try {
      const raw = sessionStorage.getItem(drawerStoreKey);
      const d = raw ? (JSON.parse(raw) as { mode?: string; status?: string }) : null;
      // create восстанавливаем сразу (задача не нужна); edit — после загрузки списка.
      if (d?.mode === 'create' && typeof d.status === 'string') {
        return { mode: 'create', status: d.status as TaskStatus };
      }
    } catch {
      /* ignore corrupted storage */
    }
    return null;
  });
  // Гидрация: edit-окно восстанавливаем ПОСЛЕ загрузки задач (нужен объект задачи;
  // create восстановлен синхронно в useState). hydratedRef гейтит запись в storage,
  // иначе persist-эффект на маунте (dialog=null) стёр бы сохранённый edit ДО восстановления.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current || loading) return;
    hydratedRef.current = true;
    if (dialog) return; // create уже восстановлен синхронно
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
  // Зеркалим открытое окно в sessionStorage — только ПОСЛЕ гидрации.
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
  // Цель удаления для стильного диалога подтверждения (вместо window.confirm).
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  // Меню карточки на телефоне: долгое нажатие без переноса (handleDragEnd).
  const [cardMenuTask, setCardMenuTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Прокручиваемый контейнер доски — для закреплённого снизу горизонтального скролла.
  const boardScrollRef = useRef<HTMLDivElement>(null);
  const [boardScrollTarget, setBoardScrollTarget] = useState<HTMLDivElement | null>(null);
  const setBoardScrollRef = useCallback((element: HTMLDivElement | null): void => {
    boardScrollRef.current = element;
    setBoardScrollTarget(element);
  }, []);
  // ЛЮБОЙ ресайз ширины доски (тяга сайдбара/правого окна, сворачивание панели, ресайз окна)
  // → на время реколонки выключаем layout-анимацию карточек (иначе «плывут»/«висят в воздухе»,
  // особенно заметно на macOS). Сигнал true во время изменений + 160мс после последнего.
  const parentResizing = useSidebarResizing();
  const [boardResizing, setBoardResizing] = useState(false);
  useEffect(() => {
    const el = boardScrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let t: number | undefined;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      } // пропускаем первичное измерение при монтировании
      setBoardResizing(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setBoardResizing(false), 160);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(t);
    };
  }, []);

  // Единый открытый inline-композер на все колонки (состояние поднято из колонки):
  // открыть в другой колонке → прошлый закрывается (со stash). Переживает перезагрузку
  // (sessionStorage пер-проект). Закрывается при открытии окна задачи/создания.
  const composerKey = useCallback((s: TaskStatus) => `pf:quick-add:${projectId}:${s}`, [projectId]);
  const composingStoreKey = `pf:composing:${projectId}`;
  const [composingStatus, setComposingStatus] = useState<TaskStatus | null>(() => {
    try {
      const v = sessionStorage.getItem(composingStoreKey);
      return v && (TASK_STATUSES as readonly string[]).includes(v) ? (v as TaskStatus) : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (composingStatus) sessionStorage.setItem(composingStoreKey, composingStatus);
      else sessionStorage.removeItem(composingStoreKey);
    } catch {
      /* ignore */
    }
  }, [composingStatus, composingStoreKey]);
  const openComposer = useCallback(
    (s: TaskStatus) => {
      setComposingStatus((prev) => {
        if (prev && prev !== s) stashComposerDraft(composerKey(prev));
        return s;
      });
    },
    [composerKey],
  );
  const closeComposer = useCallback(() => {
    setComposingStatus((prev) => {
      if (prev) stashComposerDraft(composerKey(prev));
      return null;
    });
  }, [composerKey]);
  // Открытие окна задачи/создания (drawer) закрывает inline-композер.
  useEffect(() => {
    if (dialog) closeComposer();
  }, [dialog, closeComposer]);

  // Императивный запрос inline-создания: открыть «+»-композер СВЕРХУ нужной колонки (как
  // клик по «+»), без модального окна создания. nonce растёт на каждый запрос — колонка
  // ловит его сменой (см. KanbanColumn.openInlineSeq).
  const [inlineCreateReq, setInlineCreateReq] = useState<{ status: TaskStatus; nonce: number } | null>(
    null,
  );
  const triggerInlineCreate = useCallback((s: TaskStatus): void => {
    setInlineCreateReq((prev) => ({ status: s, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  // «Создать» из общего toolbar отображений. Шаблон, как и в остальных видах, создаёт
  // задачу сразу; обычная кнопка открывает inline-создание в выбранной колонке (без окна —
  // задача создаётся прямо в колонке, как по «+»). Колонки backlog видны на канбане всегда.
  useEffect(() => {
    if (!createRequest || !canEdit) return;
    const tpl = createRequest.template;
    if (tpl) {
      void create({
        description: tpl.description || tpl.name,
        status: tpl.status,
        priority: tpl.priority,
        icon: tpl.icon,
      })
        .then(() => toast.success(`Создано из шаблона «${tpl.name}»`))
        .catch((e: unknown) => toast.error(`Не удалось: ${(e as Error).message}`));
    } else {
      triggerInlineCreate(createRequest.status);
    }
    // create меняется вместе с useTasks; seq в request гарантирует один запуск клика.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createRequest, canEdit]);
  // Открытие глобального «Добавить задачу» (левая панель) шлёт событие — тоже закрываем.
  useEffect(() => {
    const onClose = (): void => closeComposer();
    window.addEventListener('pf:close-inline-composer', onClose);
    return () => window.removeEventListener('pf:close-inline-composer', onClose);
  }, [closeComposer]);

  const [searchParams, setSearchParams] = useSearchParams();
  // Deep-link: ?task=<id> открывает диалог задачи. Используется email-кнопками И блоком
  // «Недавнее» в сайдбаре. Трекаем последний обработанный taskId (а не one-shot-флаг):
  // клик по другой записи «Недавнего» на уже смонтированной доске меняет только query
  // (доска не перемонтируется) — реагируем на смену значения. Сброс ref при пустом query
  // позволяет переоткрыть ту же задачу повторным кликом.
  const deepLinkedTaskRef = useRef<string | null>(null);
  const confirm = useConfirm();
  useEffect(() => {
    if (loading) return;
    const taskId = searchParams.get('task');
    if (!taskId) {
      deepLinkedTaskRef.current = null;
      return;
    }
    if (deepLinkedTaskRef.current === taskId) return;
    deepLinkedTaskRef.current = taskId;
    const task = tasks.find((t) => t.id === taskId);
    // Ловим #comment-<id> из hash ДО очистки query (setSearchParams сбрасывает hash).
    const hashMatch = /^#comment-(.+)$/.exec(window.location.hash);
    const scrollToCommentId = hashMatch ? hashMatch[1] : undefined;
    // ?done=1 — «✓ Готово»-ссылка из дайджеста: переносим задачу в «Готово».
    // С подтверждением: защита от случайного клика и префетча почтовых сканеров
    // (действие идёт в уже авторизованной сессии, право write_project гейтит сервер).
    if (task && task.canEdit !== false && canEdit && searchParams.get('done') === '1') {
      const taskId = task.id;
      void confirm({ description: 'Перенести задачу в «Готово»?', confirmLabel: 'Перенести' }).then((ok) => {
        if (!ok) return;
        void move(taskId, { targetStatus: 'done', beforeTaskId: null, afterTaskId: null })
          .then(() => toast.success('Задача перенесена в «Готово»'))
          .catch((err) => toast.error(`Не удалось: ${(err as Error).message}`));
      });
    } else if (task) {
      setDialog({ mode: 'edit', task, scrollToCommentId });
    }
    // Чистим query, чтобы повторное открытие/refetch не дёргали диалог/перенос.
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    next.delete('done');
    setSearchParams(next, { replace: true });
  }, [loading, tasks, searchParams, setSearchParams, move, canEdit, confirm]);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Множество taskId с активной (running) LIVE-сессией — для 🔴 точки на карточке.
  // Обновляется по realtime-событию 'pf:live-changed' (debounce 100мс коалесцирует пачку).
  const [liveTaskIds, setLiveTaskIds] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Накапливаем дельты и применяем разом (debounce), чтобы пачка start/finish не дёргала рендер.
    const pending = new Map<string, boolean>();
    const flush = (): void => {
      timer = null;
      if (pending.size === 0) return;
      setLiveTaskIds((prev) => {
        const next = new Set(prev);
        for (const [taskId, running] of pending) {
          if (running) next.add(taskId);
          else next.delete(taskId);
        }
        pending.clear();
        return next;
      });
    };
    const onLive = (e: Event): void => {
      const detail = (e as CustomEvent<{ projectId?: string; taskId?: string; status?: string }>)
        .detail;
      if (detail?.projectId !== projectId || !detail.taskId) return;
      pending.set(detail.taskId, detail.status === 'running');
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, 100);
    };
    window.addEventListener(LIVE_CHANGED_EVENT, onLive);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener(LIVE_CHANGED_EVENT, onLive);
    };
  }, [projectId]);
  // Решение «вставка ПОСЛЕ over-карточки» вычисляется в коллизии (у неё есть точные
  // pointerCoordinates от dnd-kit) и читается в handleDragOver/End через этот ref.
  const dropAfterRef = useRef(false);
  // Коллизия доски: «over» — карточка, чей вертикальный ЦЕНТР ближе всего к КУРСОРУ
  // (а не по перекрытию перетаскиваемого блока). Полоска встаёт в зазор рядом с
  // курсором; зона каждого зазора = пол-карточки сверху + пол-карточки снизу (Notion).
  const boardCollision = useCallback<CollisionDetection>((args) => {
    const p = args.pointerCoordinates;
    if (!p) return rectIntersection(args);
    const containers = args.droppableContainers;
    const col = containers.find((c) => {
      const r = c.rect.current;
      // The manual shelf spans the entire board width. It only owns drops inside
      // its vertical bounds; otherwise it steals every drop into a column below.
      return c.data.current?.type === 'column' && r != null && p.x >= r.left && p.x <= r.right &&
        (c.data.current?.status !== 'manual' || (p.y >= r.top && p.y <= r.bottom));
    });
    if (!col) return rectIntersection(args);
    const colStatus = col.data.current?.status as TaskStatus | undefined;
    const cards = containers.filter((c) => {
      if (c.data.current?.type !== 'task' || c.rect.current == null) return false;
      const st = (c.data.current?.task as Task | undefined)?.status;
      return st != null && colStatus != null && toVisibleStatus(st) === toVisibleStatus(colStatus);
    });
    if (cards.length === 0) {
      dropAfterRef.current = false;
      return [{ id: col.id }];
    }
    let best = cards[0]!;
    let bestDist = Infinity;
    for (const c of cards) {
      const r = c.rect.current!;
      const d = Math.abs(p.y - (r.top + r.height / 2));
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    const br = best.rect.current!;
    dropAfterRef.current = p.y > br.top + br.height / 2;
    return [{ id: best.id }];
  }, []);
  // Позиция drop-индикатора: в какой колонке и над каким элементом находится курсор.
  // overId — id задачи (вставка перед ней) или 'column-{status}' (вставка в конец).
  const [dropTarget, setDropTarget] = useState<{
    status: TaskStatus;
    overId: string;
    // Вставка ПОСЛЕ over-карточки (курсор ниже её центра), иначе перед ней. Синяя
    // полоска рисуется снизу/сверху соответственно (Notion).
    after?: boolean;
  } | null>(null);
  // 'lifted' — карточка приподнята (rotate+scale), 'settled' — лерпит обратно к identity.
  // Меняем на 'settled' в момент drop'а и держим activeId до конца drop-анимации, чтобы
  // motion успел синхронно с position-lerp'ом dnd-kit'а распрямить наклон.
  const dropTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Мышь — drag почти мгновенный (порог 8px). Тач — drag только после удержания ~220мс
  // (long-press): обычный скролл колонок/доски пальцем больше не «хватает» карточку.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const { order: doneOrder, toggle: toggleDoneOrder } = useDoneSortOrder();
  // Личный фильтр колонок по типу задачи (баги/фичи). Не общий: настройки доски
  // видит вся команда, а этот выбор — только тот, кто его сделал.
  const { filterFor: typeFilterFor, setFilter: setTypeFilter } = useColumnTypeFilter(projectId);
  // Нижняя доска остаётся физическим представлением проекта и показывает все
  // его задачи независимо от того, кто сейчас ответственный.
  const boardTasks = useMemo(
    () =>
      applyViewSort(
        viewFilters ? tasks.filter((task) => matchesFilters(task, viewFilters)) : tasks,
        viewSort,
      ),
    [tasks, viewFilters, viewSort],
  );
  const grouped = useMemo(() => groupByStatus(boardTasks, doneOrder), [boardTasks, doneOrder]);
  // «На утверждении» — служебная колонка, появляется/пропадает вместе с наличием таких
  // задач (см. shownStatuses ниже). Раньше она выбрасывалась из ряда МГНОВЕННО, как только
  // grouped.pending_approval пустел — соседние колонки прыгали влево скачком. Держим её
  // смонтированной ещё EXIT_MS и схлопываем ширину CSS-ом (см. рендер ниже), а не
  // framer-layout (на тач отключён осознанно, KanbanCard.IS_COARSE_POINTER).
  const approvalColumnHasTasks = grouped.pending_approval.length > 0;
  const { mounted: approvalColumnMounted, collapsing: approvalColumnCollapsing } =
    useCollapsingPresence(approvalColumnHasTasks, EXIT_MS);
  const activeTask = activeId ? tasks.find((t) => t.id === activeId) ?? null : null;
  // Открытая в drawer'е задача — её карточку подсвечиваем синим бордером (E4).
  const openTaskId = dialog?.mode === 'edit' ? dialog.task.id : null;
  // Только что перемещённая drag'ом карточка остаётся выделенной синим, пока юзер куда-нибудь
  // не кликнет (E4). Сбрасываем по следующему pointerdown и при старте нового drag'а.
  const [recentlyMovedId, setRecentlyMovedId] = useState<string | null>(null);
  useEffect(() => {
    if (!recentlyMovedId) return;
    const clear = (): void => setRecentlyMovedId(null);
    // setTimeout(0) — не ловим тот pointerup/click, что завершил сам drop.
    const t = window.setTimeout(() => document.addEventListener('pointerdown', clear, { once: true }), 0);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('pointerdown', clear);
    };
  }, [recentlyMovedId]);

  // === Фильтры доски (клиентские, поверх grouped — drag-математика остаётся на полном списке) ===
  const [filterQuery, setFilterQuery] = useState('');
  const [filterPriority, setFilterPriority] = useState<TaskPriority | null>(null);
  const [filterDeadline, setFilterDeadline] = useState<'overdue' | 'week' | null>(null);
  const [filterAssignee, setFilterAssignee] = useState<string | null>(null);
  // «Только из групп»: задачи из рабочих Telegram-групп (groupOrigin, db/190).
  const [filterFromGroup, setFilterFromGroup] = useState(false);
  const hasGroupTasks = useMemo(() => tasks.some(isFromGroup), [tasks]);
  const assigneeOptions = useMemo(() => {
    const byId = new Map<string, string>();
    for (const task of tasks) byId.set(task.assignee.userId, task.assignee.displayName);
    return [...byId.entries()]
      .map(([id, displayName]) => ({ id, displayName }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'ru'));
  }, [tasks]);

  const filterActive =
    filterQuery.trim().length > 0 ||
    filterPriority !== null ||
    filterDeadline !== null ||
    filterAssignee !== null ||
    filterFromGroup;

  const filterTasks = useCallback(
    (list: Task[]): Task[] => {
      if (!filterActive) return list;
      const q = filterQuery.trim().toLocaleLowerCase('ru');
      const todayIso = localIsoDate(new Date());
      const weekIso = localIsoDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));
      return list.filter((t) => {
        if (q && !(t.description ?? '').toLocaleLowerCase('ru').includes(q)) return false;
        if (filterPriority !== null && t.priority !== filterPriority) return false;
        if (filterDeadline === 'overdue') {
          if (!t.deadline || t.deadline >= todayIso || t.status === 'done') return false;
        } else if (filterDeadline === 'week') {
          if (!t.deadline || t.deadline > weekIso) return false;
        }
        if (filterAssignee !== null && t.assignee.userId !== filterAssignee) return false;
        if (filterFromGroup && !isFromGroup(t)) return false;
        return true;
      });
    },
    [filterActive, filterQuery, filterPriority, filterDeadline, filterAssignee, filterFromGroup],
  );

  const resetFilters = (): void => {
    setFilterQuery('');
    setFilterPriority(null);
    setFilterDeadline(null);
    setFilterAssignee(null);
    setFilterFromGroup(false);
  };

  // Вспышка полки «В работе»: key перезапускает анимацию, id — какую карточку подсветить.
  const [workFlash, setWorkFlash] = useState<{ id: string | null; key: number }>({
    id: null,
    key: 0,
  });

  // Праздник при переносе карточки в «Готово» живёт в приложении, а не на доске: та же
  // анимация нужна чекбоксу в списке и в окне задачи, а счётчик «выполнено сегодня» —
  // один на всё приложение (CompletedTodayProvider).
  const { celebrate } = useCompletedToday();

  // === Мультивыделение (scoped к одной колонке) ===
  // selectionStatus — колонка в режиме выделения (null = режим выключен).
  const [selectionStatus, setSelectionStatus] = useState<KanbanColumnStatus | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null); // якорь для Shift-диапазона
  const bulk = useBulkTaskActions({ projectId, update, move, remove, refetch });
  // Видимые задачи каждой колонки (после общих фильтров, hideDone и фильтра по типу) —
  // считаем один раз за рендер вместо 3 повторных проходов (выделение, чипы, рендер колонок).
  const columnTasksByStatus = useMemo(() => {
    const map = new Map<TaskStatus, Task[]>();
    for (const status of TASK_STATUSES) {
      const base = hideDone && status === 'done' ? [] : grouped[status];
      const filtered = filterTasks(base);
      const tf = typeFilterFor(status);
      map.set(
        status,
        tf === 'all' ? filtered : filtered.filter((t) => matchesTypeFilter(t.taskType, tf)),
      );
    }
    return map;
  }, [grouped, hideDone, filterTasks, typeFilterFor]);
  const shownSelectionStatuses = boardStatuses.filter(
    (s) => !isColumnHidden(settings?.[s]),
  );
  const columnSelectionIds = useMemo(
    () =>
      new Map<KanbanColumnStatus, string[]>(
        shownSelectionStatuses.map((s) => [
          s,
          (columnTasksByStatus.get(s) ?? [])
            .filter((t) => t.canEdit !== false)
            .map((t) => t.id),
        ]),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columnTasksByStatus, settings, workerEnabled],
  );
  // Режим живёт внутри ОДНОЙ колонки: и диапазон, и «Все», и протяжка ограничены ею.
  const selectionOrderedIds = useMemo(
    () => (selectionStatus ? (columnSelectionIds.get(selectionStatus) ?? []) : []),
    [selectionStatus, columnSelectionIds],
  );
  const selectionOrderedIdsRef = useRef<string[]>(selectionOrderedIds);
  useEffect(() => {
    selectionOrderedIdsRef.current = selectionOrderedIds;
  }, [selectionOrderedIds]);

  const enterSelection = (status: KanbanColumnStatus): void => {
    setSelectionStatus(status);
    setSelectedIds(new Set());
    anchorRef.current = null;
  };
  const exitSelection = useCallback((): void => {
    setSelectionStatus(null);
    setSelectedIds(new Set());
    anchorRef.current = null;
  }, []);
  const handleSelectToggle = useCallback((taskId: string, mods: SelectModifiers): void => {
    // Валидируем якорь: после bulk-операций / внешних (SSE) изменений он мог указывать
    // на исчезнувшую карточку — тогда трактуем как «нет якоря» и начинаем диапазон
    // заново от кликнутой (иначе Shift молча деградировал бы в одиночный тогл навсегда).
    const orderedIds = selectionOrderedIdsRef.current;
    const anchor =
      anchorRef.current && orderedIds.includes(anchorRef.current)
        ? anchorRef.current
        : null;
    setSelectedIds((prev) => nextSelection(prev, taskId, mods, orderedIds, anchor));
    anchorRef.current = nextAnchor(taskId, mods, anchor);
  }, []);
  // «Все» / «Очистить» в шапке колонки. «Все» берёт только ВИДИМЫЕ карточки колонки
  // (после фильтров и hideDone) — скрытое фильтром в выбор не попадает.
  const handleSelectAll = (): void => {
    setSelectedIds(selectAll(selectionOrderedIds));
    anchorRef.current = null;
  };
  const handleSelectNone = (): void => {
    setSelectedIds(selectNone());
    anchorRef.current = null;
  };

  // Мультивыделение протяжкой: зажал на карточке и провёл — все пройденные попадают в
  // выбор. Живёт рядом с поштучным кликом (shift/ctrl не трогаем): пока указатель не
  // сдвинулся на порог, жест остаётся обычным кликом.
  const dragSelect = useDragSelect({
    enabled: selectionStatus !== null,
    orderedGroups: () => [selectionOrderedIds],
    getSelection: () => selectedIds,
    onPaint: (ids) => {
      // Режим пер-колоночный: протяжка, уехавшая в соседнюю колонку, не должна
      // затягивать её карточки в выбор.
      const allowed = new Set(selectionOrderedIds);
      const own = ids.filter((id) => allowed.has(id));
      const last = own[own.length - 1];
      if (last === undefined) return;
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of own) next.add(id);
        return next;
      });
      anchorRef.current = last;
    },
    onRestore: (snapshot) => setSelectedIds(new Set(snapshot)),
  });

  // Esc выходит из режима выделения (слушаем только пока режим активен).
  // defaultPrevented пропускаем: открытый Radix-дропдаун/диалог уже обработал Esc
  // (закрылся) и вызвал preventDefault — не хотим заодно гасить весь режим.
  // Протяжка в этот момент перехватывает Esc раньше (capture) и отменяет только жест.
  useEffect(() => {
    if (selectionStatus === null) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) exitSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectionStatus, exitSelection]);

  // hideDone скрывает done-колонку целиком — выходим из выделения, чтобы не оставлять
  // «подвисший» режим (счётчик и кнопки) на пустой невидимой колонке.
  useEffect(() => {
    if (hideDone && selectionStatus === 'done') exitSelection();
  }, [hideDone, selectionStatus, exitSelection]);
  // Последняя задача в backlog/todo — нужна footer-композеру в TaskDrawer'е для
  // beforeTaskId при move'е через переключатель «В черновики / Воркеру».
  const backlogTail = grouped.backlog[grouped.backlog.length - 1] ?? null;
  const todoTail = grouped.todo[grouped.todo.length - 1] ?? null;
  // Inbox-чекбокс: при ткании «done» кладём в конец done-колонки; «un-done» — в конец todo.
  // doneOrder влияет на отображение (newest сверху/снизу), но «последний по position»
  // — это для расчёта позиции на сервере; используем хвост по position среди done.
  const doneByPos = useMemo(() => [...boardTasks.filter((t) => t.status === 'done')].sort((a, b) => a.position - b.position), [boardTasks]);
  const lastDoneTaskId = doneByPos[doneByPos.length - 1]?.id ?? null;
  const lastTodoTaskId = todoTail?.id ?? null;

  const handleDragStart = (e: DragStartEvent): void => {
    if (!canEdit) return;
    // Если drop-таймер ещё висит от предыдущего перетаскивания — гасим, иначе он позже
    // обнулит activeId уже нового drag'а.
    if (dropTimerRef.current) {
      clearTimeout(dropTimerRef.current);
      dropTimerRef.current = null;
    }
    setActiveId(String(e.active.id));
    setRecentlyMovedId(null);
    setDropTarget(null);
    merge.finishDrag();
  };


  const handleDragOver = (e: DragOverEvent): void => {
    if (!canEdit) return;
    const { active, over } = e;
    if (!over || !active) {
      setDropTarget(null);
      return;
    }

    const overData = over.data.current as
      | { type?: 'task' | 'column'; status?: TaskStatus }
      | undefined;

    if (overData?.type === 'column' && overData.status) {
      setDropTarget({ status: overData.status, overId: `column-${overData.status}` });
    } else if (overData?.type === 'task') {
      const overTask = tasks.find((t) => t.id === over.id);
      if (!overTask) {
        setDropTarget(null);
        return;
      }
      setDropTarget({
        status: toVisibleStatus(overTask.status),
        overId: String(over.id),
        after: dropAfterRef.current,
      });
    } else {
      setDropTarget(null);
    }
  };

  // onDragOver в dnd-kit срабатывает ТОЛЬКО при смене over-контейнера. Пересечение
  // середины карточки остаётся над той же карточкой → onDragOver молчит и сторона
  // (before/after) замирает. Поэтому обновляем `after` на каждом движении: коллизия
  // уже пересчитала dropAfterRef, здесь лишь синхронизируем его в dropTarget.
  const handleDragMove = (e: DragMoveEvent): void => {
    if (canEdit) {
      const point = dropPoint(e.activatorEvent, e.delta);
      if (point) merge.trackDrag(String(e.active.id), point.x, point.y);
    }
    setDropTarget((prev) => {
      if (!prev || prev.overId.startsWith('column-')) return prev;
      if (prev.after === dropAfterRef.current) return prev;
      return { ...prev, after: dropAfterRef.current };
    });
  };

  const handleDragEnd = async (e: DragEndEvent): Promise<void> => {
    if (!canEdit) return;
    setDropTarget(null);
    // Телефон: долгое нажатие, отпущенное на месте, — это не перенос, а меню карточки.
    if (e.activatorEvent?.type.startsWith('touch') && Math.hypot(e.delta.x, e.delta.y) < 8) {
      const pressed = tasks.find((t) => t.id === e.active.id);
      if (pressed) {
        haptic('tap');
        setCardMenuTask(pressed);
      }
    }
    // activeId держим живым ровно до конца drop-таймера, чтобы source-карточка не
    // мигнула из opacity-30 в полную до применения move.
    dropTimerRef.current = setTimeout(() => {
      setActiveId(null);
      dropTimerRef.current = null;
    }, DROP_DURATION_MS);
    // Бросок на «раскрытую» карточку — не перестановка, а слияние (окно подтверждения).
    const mergeTargetId = merge.finishDrag();
    if (mergeTargetId && mergeTargetId !== String(e.active.id)) {
      const source = tasks.find((t) => t.id === e.active.id);
      const target = tasks.find((t) => t.id === mergeTargetId);
      if (source && target) {
        merge.request(toMergeInfo(source, projectName), toMergeInfo(target, projectName));
        return;
      }
    }
    const { active, over } = e;
    if (!over) return;
    // Дроп НА СЕБЯ (отпустил там же, не сдвинув) — no-op. Иначе over.id===active.id
    // не находится в targetList (он отфильтрован), insertIndex падает в конец, и
    // карточка «улетает в самый низ» (баг из фидбека).
    if (over.id === active.id) return;
    rememberDrop(String(active.id), dropPoint(e.activatorEvent, e.delta));

    const activeTask = tasks.find((t) => t.id === active.id);
    if (!activeTask) return;

    // Определяем целевой статус: либо это column drop zone, либо карточка из колонки.
    const overData = over.data.current as { type?: 'task' | 'column'; status?: TaskStatus } | undefined;
    let targetStatus: TaskStatus;
    if (overData?.type === 'column' && overData.status) {
      targetStatus = overData.status;
    } else {
      const overTask = tasks.find((t) => t.id === over.id);
      if (!overTask) return;
      // Visible-нормализация: если дропнули над in_progress/awaiting_clarification
      // карточкой (визуально лежит в TODO), целевая колонка — todo.
      targetStatus = toVisibleStatus(overTask.status);
    }

    // Если активная задача in_progress / awaiting_clarification дропается в TODO
    // (где она и так живёт визуально), её реальный статус сохраняем — это просто
    // реордер внутри визуальной колонки, а не возврат к todo.
    if (
      targetStatus === 'todo' &&
      (activeTask.status === 'in_progress' || activeTask.status === 'awaiting_clarification')
    ) {
      targetStatus = activeTask.status;
    }

    // Список карточек в визуальной колонке БЕЗ перетаскиваемой (для расчёта соседей).
    // Берём именно визуальную колонку, потому что in_progress / awaiting_clarification
    // карточки физически живут в grouped['todo'] (см. groupByStatus).
    const visibleColumn = toVisibleStatus(targetStatus);
    const targetList = grouped[visibleColumn].filter((t) => t.id !== activeTask.id);

    let insertIndex: number;
    if (overData?.type === 'column') {
      // Кинули в пустое место колонки — в конец.
      insertIndex = targetList.length;
    } else {
      insertIndex = targetList.findIndex((t) => t.id === over.id);
      if (insertIndex === -1) insertIndex = targetList.length;
      // Курсор ниже центра over-карточки → вставляем ПОСЛЕ неё (иначе перед). Это и
      // чинит «верхняя карточка не двигалась на одну ниже»: дроп на нижнюю половину
      // соседа теперь встаёт за него.
      else if (dropAfterRef.current) insertIndex += 1;
    }

    const beforeTask = insertIndex > 0 ? targetList[insertIndex - 1] : null;
    const afterTask = insertIndex < targetList.length ? targetList[insertIndex] : null;

    // Реордер ВНУТРИ «Готово» бессмысленен: колонка сортируется по updatedAt (см.
    // groupByStatus), а не по position. Любой move лишь обновил бы updatedAt — и
    // задача прыгнула бы наверх, «как будто её редактировали». Случайно вытащил и
    // вернул в done → просто игнорируем, карточка остаётся на месте.
    if (visibleColumn === 'done' && activeTask.status === 'done') return;

    // No-op: дропнули в ТОТ ЖЕ слот (соседи-до/после совпадают с текущими) — не
    // трогаем. Сравниваем по фактическим соседям, а не индексам (устойчиво к
    // before/after-логике).
    if (toVisibleStatus(activeTask.status) === visibleColumn) {
      const fullList = grouped[visibleColumn];
      const activePos = fullList.findIndex((t) => t.id === activeTask.id);
      const curPrev = activePos > 0 ? fullList[activePos - 1] : null;
      const curNext = activePos < fullList.length - 1 ? fullList[activePos + 1] : null;
      if (
        (beforeTask?.id ?? null) === (curPrev?.id ?? null) &&
        (afterTask?.id ?? null) === (curNext?.id ?? null)
      )
        return;
    }

    const movedId = activeTask.id;
    try {
      await moveWithUndo(activeTask, {
        targetStatus,
        beforeTaskId: beforeTask?.id ?? null,
        afterTaskId: afterTask?.id ?? null,
      });
      // Перемещённая карточка остаётся выделенной синим до следующего клика (E4).
      setRecentlyMovedId(movedId);
      // Взяли в работу — полка и карточка вспыхивают (как во «Входящих»).
      if (targetStatus === 'manual' && activeTask.status !== 'manual') {
        setWorkFlash((prev) => ({ id: movedId, key: prev.key + 1 }));
      }
      // Микро-праздник: дотащили в «Готово» (не реордер внутри done).
      if (targetStatus === 'done' && activeTask.status !== 'done') {
        celebrate(movedId);
      }
    } catch (err) {
      toast.error(`Не удалось переместить: ${(err as Error).message}`);
    }
  };

  const handleDialogSubmit = async (input: {
    description: string;
    ralphMode?: import('@/domain/task/Task').RalphMode;
    assigneeUserId?: string;
    deadline?: string | null;
    priority?: import('@/domain/task/Task').TaskPriority | null;
  }): Promise<Task> => {
    if (!dialog) throw new Error('Dialog state missing');
    if (dialog.mode === 'create') {
      const assigneeUserId = input.assigneeUserId ?? user?.id;
      if (!assigneeUserId) throw new Error('Не удалось определить ответственного');
      return create({ ...input, assigneeUserId, status: dialog.status });
    }
    // Ответственный в edit-mode меняется отдельным единым endpoint. Deadline/priority
    // меняются через TaskPriorityChip/TaskDeadlineChip
    // в шапке drawer'а (отдельные PATCH).
    return update(dialog.task.id, { description: input.description, ralphMode: input.ralphMode });
  };

  // Якорь вставки в НАЧАЛО целевой колонки: колонки обрезаны порцией «первых 4 +
  // Показать ещё», и вставка в конец (null/null → bounds.max) прятала бы карточку в
  // скрытом хвосте — «задача пропала». afterTaskId = первая карточка → встаём над ней.
  // «Готово» сортируется по updatedAt — свежеперенесённая всплывает сама, позицию не трогаем.
  const groupedRef = useRef(grouped);
  const updateRef = useRef(update);
  const moveWithUndoRef = useRef(moveWithUndo);
  useEffect(() => {
    groupedRef.current = grouped;
    updateRef.current = update;
    moveWithUndoRef.current = moveWithUndo;
  }, [grouped, update, moveWithUndo]);
  const topAnchorFor = useCallback(
    (status: TaskStatus): string | null =>
      status === 'done' ? null : (groupedRef.current[status][0]?.id ?? null),
    [],
  );

  const handleEdit = useCallback((task: Task): void => {
    setDialog({ mode: 'edit', task });
  }, [setDialog]);
  const handleTaskChanged = useCallback((): void => {
    void refetch();
  }, [refetch]);

  const handleQuickPromote = useCallback(
    async (task: Task, target?: TaskStatus, runMode?: RunMode): Promise<void> => {
      // «Шаг вперёд» по колонкам: Черновики→В работе→Воркер→Готово (quickPromoteNext).
      // Явный target — кнопка «Взять в работу» (→ 'manual') с любой колонки.
      const next = target ?? quickPromoteNext(task.status, workerEnabled);
      if (!next) return;
      try {
        // Режим из меню «Передать воркеру» сохраняем ДО очереди: диспетчер читает его из задачи.
        if (next === 'todo' && runMode && runMode !== task.runMode) {
          await updateRef.current(task.id, { runMode });
        }
        await moveWithUndoRef.current(task, {
          targetStatus: next,
          beforeTaskId: null,
          afterTaskId: topAnchorFor(next),
        });
      } catch (err) {
        toast.error(`Не удалось перенести: ${(err as Error).message}`);
      }
    },
    [workerEnabled, topAnchorFor],
  );

  // Свайп карточки полки вправо: сразу в «Готово», без промежуточных колонок. Полка — это
  // «делаю руками прямо сейчас», и единственный осмысленный следующий шаг у неё один.
  // Приёмка (db/150) не обходится: сервер сам переведёт задачу в pending_approval, если
  // в пространстве включено утверждение.
  const handleQuickComplete = async (task: Task): Promise<void> => {
    try {
      await moveWithUndo(task, {
        targetStatus: 'done',
        beforeTaskId: null,
        afterTaskId: topAnchorFor('done'),
      });
    } catch (err) {
      toast.error(`Не удалось перенести: ${(err as Error).message}`);
    }
  };

  // Отмена drag'а (Esc/потеря захвата): гасим индикатор и оверлей сразу, без drop-анимации.
  // Вынесено из JSX: в external-режиме этот же хендлер регистрируется в общем контексте.
  const handleDragCancel = (): void => {
    setDropTarget(null);
    setActiveId(null);
    merge.finishDrag();
  };

  // Удаление через стильный диалог (не нативный confirm): handleDelete лишь открывает
  // окно, реальное удаление — в confirmDelete по кнопке «Удалить».
  const handleDelete = useCallback((task: Task): void => {
    setDeleteTarget(task);
  }, []);
  const moveFromMenu = async (task: Task, targetStatus: TaskStatus): Promise<void> => {
    try {
      await moveWithUndo(task, { targetStatus, beforeTaskId: null, afterTaskId: null });
      setRecentlyMovedId(task.id);
      if (targetStatus === 'done' && task.status !== 'done') celebrate(task.id);
    } catch (err) {
      toast.error(`Не удалось переместить: ${(err as Error).message}`);
    }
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

  if (loading) return <BoardSkeleton />;

  if (error && tasks.length === 0) {
    return (
      <ViewLoadFeedback
        error={error}
        hasData={false}
        onRetry={refetch}
        label="доску"
      />
    );
  }

  // Скрытые колонки исключаем из рендера (задачи скрытых статусов остаются в `grouped`,
  // поэтому drag-математика в handleDragEnd не ломается). Скрытые перечисляем в меню доски.
  // 'manual' из колонок исключён: на доске он живёт полкой «В работе» над рядом (см.
  // BoardWorkShelf). Иначе одна и та же задача была бы видна в двух местах сразу.
  const visibleStatuses = boardStatuses.filter(
    (s) => s !== 'manual' && !isColumnHidden(settings?.[s]),
  );
  // Приёмка задач руководителем (db/150): колонка «На утверждении» появляется, когда есть
  // что утверждать. Показываем по данным, а не по флагу пространства — тогда доски команд
  // без приёмки выглядят ровно как раньше, а плюс колонка не требует настроек/цветов.
  // approvalColumnMounted (а не approvalColumnHasTasks напрямую) — колонка ещё видна EXIT_MS
  // после того, как opустела, чтобы успеть плавно схлопнуть ширину (см. рендер колонок ниже).
  const shownStatuses: TaskStatus[] = approvalColumnMounted
    ? visibleStatuses.flatMap((s) => (s === 'done' ? ['pending_approval' as TaskStatus, s] : [s]))
    : visibleStatuses;
  // Подпись колонки и её видимые задачи — общие для самой колонки и для навигации по
  // колонкам на телефоне (BoardColumnTabs): счётчик в чипе обязан совпадать с колонкой.
  const columnLabelFor = (status: TaskStatus): string => {
    const perColumn =
      status === 'pending_approval' ? undefined : settings?.[status as KanbanColumnStatus];
    return resolveColumnLabel(perColumn, resolveStatusLabel(settings, status));
  };
  const columnTasksFor = (status: TaskStatus): Task[] => columnTasksByStatus.get(status) ?? [];
  const columnTabs = shownStatuses.map((status) => ({
    status,
    label: columnLabelFor(status),
    count: columnTasksFor(status).length,
  }));
  // 'manual' исключён и здесь: колонки больше нет, и пункт «показать» в меню скрытых
  // колонок был бы мёртвым — вернуть её всё равно некуда.
  const hiddenColumns = boardStatuses.filter(
    (s) => s !== 'manual' && isColumnHidden(settings?.[s]),
  ).map(
    (s) => ({ status: s, label: resolveColumnLabel(settings?.[s], resolveStatusLabel(settings, s)) }),
  );

  // Пред/след задача для навигации в окне: соседи в той же колонке (в порядке отображения).
  const drawerSiblings = dialog?.mode === 'edit' ? grouped[dialog.task.status] ?? [] : [];
  const drawerIdx =
    dialog?.mode === 'edit' ? drawerSiblings.findIndex((t) => t.id === dialog.task.id) : -1;
  const drawerPrev = drawerIdx > 0 ? drawerSiblings[drawerIdx - 1] : null;
  const drawerNext =
    drawerIdx >= 0 && drawerIdx < drawerSiblings.length - 1 ? drawerSiblings[drawerIdx + 1] : null;

  return (
    // Single-scroll (Notion): доска НЕ ограничена высотой экрана и НЕ скроллится внутри себя —
    // растёт по контенту, а скроллится вся страница (родительский <main overflow-y-auto>).
    // Провайдер «идёт ресайз» = тяга сайдбара ИЛИ реколонка доски по любой причине.
    <SidebarResizingContext.Provider value={parentResizing || boardResizing}>
    {/* flex-[1_0_auto]: доска заполняет свободную высоту тела страницы при коротком контенте
        (тогда flex-1-спейсер ниже проталкивает закреплённый скролл к самому низу) И растёт по
        контенту при длинном (страница скроллится, sticky-скролл прилипает к низу вьюпорта). */}
    <div className="pf-content-reveal flex flex-[1_0_auto] flex-col">
      <ViewLoadFeedback error={error} hasData={tasks.length > 0} onRetry={refetch} label="доску" />

      {/* Тихий ряд фильтров: поиск по проекту + приоритет + срок (+ ответственный в совместных). */}
      {!viewFilters && <div className="flex flex-wrap items-center gap-1 pbe-2">
        <div className="relative">
          <Search className="pointer-events-none absolute start-2 inset-bs-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/60" />
          <input
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Фильтр по тексту…"
            aria-label="Фильтр задач по тексту"
            className="h-7 w-32 rounded-md bg-transparent ps-7 pe-2 text-xs outline-none transition-colors placeholder:text-muted-foreground/60 hover:bg-accent/60 focus:bg-accent/60 sm:w-44"
          />
        </div>
        <FilterDropdown
          icon={<Flag className="size-3.5" />}
          label={filterPriority !== null ? PRIORITY_META[filterPriority].label : 'Приоритет'}
          active={filterPriority !== null}
          options={[
            { key: 'all', label: 'Любой приоритет' },
            ...TASK_PRIORITIES.map((p) => ({
              key: String(p),
              label: PRIORITY_META[p].label,
              dotClass: PRIORITY_META[p].dotColor,
            })),
          ]}
          onSelect={(key) => setFilterPriority(key === 'all' ? null : (Number(key) as TaskPriority))}
        />
        <FilterDropdown
          icon={<CalendarClock className="size-3.5" />}
          label={
            filterDeadline === 'overdue'
              ? 'Просрочено'
              : filterDeadline === 'week'
                ? 'Эта неделя'
                : 'Срок'
          }
          active={filterDeadline !== null}
          options={[
            { key: 'all', label: 'Любой срок' },
            { key: 'overdue', label: 'Просрочено' },
            { key: 'week', label: 'Ближайшая неделя' },
          ]}
          onSelect={(key) => setFilterDeadline(key === 'all' ? null : (key as 'overdue' | 'week'))}
        />
        {assigneeOptions.length > 1 && (
          <FilterDropdown
            icon={<Users className="size-3.5" />}
            label={
              filterAssignee !== null
                ? assigneeOptions.find((member) => member.id === filterAssignee)?.displayName ??
                  'Ответственный'
                : 'Ответственный'
            }
            active={filterAssignee !== null}
            options={[
              { key: 'all', label: 'Все участники' },
              ...assigneeOptions.map((member) => ({
                key: member.id,
                label: member.displayName,
              })),
            ]}
            onSelect={(key) => setFilterAssignee(key === 'all' ? null : key)}
          />
        )}
        {(hasGroupTasks || filterFromGroup) && (
          <button
            type="button"
            aria-pressed={filterFromGroup}
            onClick={() => setFilterFromGroup((on) => !on)}
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-accent',
              filterFromGroup ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <MessagesSquare className="size-3.5" />
            Только из групп
          </button>
        )}
        {filterActive && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-3" />
            Сбросить
          </button>
        )}
      </div>}

      {/* Пустой проект: дружелюбный старт вместо четырёх голых колонок. */}
      {!loading && boardTasks.length === 0 && !filterActive && (
        <div className="mbe-3 flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-4 py-3">
          <p className="text-sm text-muted-foreground">
            {canEdit
              ? `Проект пуст — создайте первую задачу${canManageColumns && onOpenAutomation ? ' или включите автоматизацию' : ''}.`
              : 'В проекте пока нет задач.'}
          </p>
          <div className="flex items-center gap-1.5">
            {canEdit && <Button size="sm" className="h-9 gap-1.5 px-2.5 text-xs" onClick={() => triggerInlineCreate('backlog')}>
              <Plus className="size-3.5" />
              Создать задачу
            </Button>}
            {canManageColumns && onOpenAutomation && (
              <Button variant="ghost" size="sm" className="h-9 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground" onClick={onOpenAutomation}>
                <Bot className="size-3.5" />
                Автоматизация
              </Button>
            )}
          </div>
        </div>
      )}

      {(() => {
        const boardBody = (
          <>
        {/* На мобиле колонки занимают почти всю ширину и «прилипают» при свайпе
            (snap), на десктопе — обычный горизонтальный ряд. Drag между колонками
            работает в обоих режимах: все колонки в DOM, просто проскроллены.
            items-start — каждая колонка своей высоты по контенту (не тянется до самой длинной);
            высота ряда = самой длинной колонки, вертикально скроллит страница целиком. */}
        {/* Полка «В работе» — над колонками, вместо колонки «В работе». Дроп в неё
            обрабатывает общий handleDragEnd: droppable совпадает с колонкой по id и data. */}
        <BoardWorkShelf
          // Полка = колонка 'manual', поэтому и подпись у неё та же (переименование
          // колонки в настройках доски меняет и полку).
          label={resolveColumnLabel(settings?.manual, STATUS_LABEL.manual)}
          // Свайп карточки вправо на телефоне = «сделано». Тот же путь, что кнопка-стрелка
          // в мобильном ряду действий, только без прицеливания в мелкую иконку.
          {...(canEdit ? { onComplete: (t: Task) => handleQuickComplete(t) } : {})}
          tasks={filterTasks(grouped.manual)}
          renderCard={(t) => (
            <KanbanCard
              task={t}
              onEdit={handleEdit}
              onDelete={handleDelete}
              showShortId={showCommits}
              onQuickPromote={canEdit ? handleQuickPromote : undefined}
              onTaskChanged={handleTaskChanged}
              showCheckbox={canEdit}
              lastDoneTaskId={lastDoneTaskId}
              lastTodoTaskId={lastTodoTaskId}
              onMove={move}
              currentUserId={user?.id ?? null}
              liveRunning={liveTaskIds?.has(t.id) ?? false}
              open={t.id === openTaskId}
              recentlyMoved={t.id === recentlyMovedId}
              readOnly={!canEdit}
              canApproveWork={canApproveWork}
              workerEnabled={workerEnabled}
              unread={isUnread(t.id)}
              question={questionFor(t.id)}
              originLabel={getOriginLabel(t)}
              // В полке layout-анимация не нужна: карточка тут не переезжает между
              // колонками, а её «залипший» трансформ клал карточки друг на друга.
              disableLayoutAnimation
            />
          )}
          flashKey={workFlash.key}
          flashTaskId={workFlash.id}
          className="min-w-0 pbe-3"
        />

        {/* Телефон: чипы колонок над рядом — где ты сейчас и быстрый переход (см. компонент). */}
        <BoardColumnTabs columns={columnTabs} scrollerRef={boardScrollRef} className="min-w-0 sm:hidden" />

        <div
          ref={setBoardScrollRef}
          data-pf-kanban-scroll
          className={cn(
            // items-start + full-bleed: ряд колонок во всю ширину окна; первая колонка
            // отступает на bleedPadClass (уезжает при скролле), последняя доходит до края.
            'flex items-start snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-none pbe-20 sm:snap-none sm:pbe-28',
            // Родной горизонтальный скролл прячем — видимый и закреплённый снизу даёт
            // SyncedStickyScrollbar (иначе внизу доски появляется второй «раздвоенный» бар).
            '[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            bleedNegClass,
            bleedPadClass,
          )}
        >
          {shownStatuses.map((status) => {
            // «На утверждении» — служебная колонка: пер-проектных цвета/названия у неё нет
            // (её нет в VISIBLE_KANBAN_STATUSES и в настройках доски), поэтому фиксированные.
            const approvalColumn = status === 'pending_approval';
            const perColumn = approvalColumn ? undefined : settings?.[status as KanbanColumnStatus];
            const color = approvalColumn
              ? ('purple' as const)
              : resolveColumnColor(
                  perColumn,
                  // Персональные дефолт-цвета есть только у встроенных колонок; у
                  // кастомного слота здесь undefined — цвет берётся из настроек проекта.
                  defaults?.[status as VisibleKanbanStatus],
                  status as KanbanColumnStatus,
                );
            const label = columnLabelFor(status);
            const typeFilter = typeFilterFor(status);
            const columnTasks = columnTasksFor(status);
            // Без key здесь: key принадлежит ровно ОДНОМУ элементу массива — либо самой
            // колонке (ветка «без обёртки» ниже), либо схлопывающему врапперу поверх неё
            // (approval-ветка). Дублировать его на KanbanColumn и на обёртке одновременно
            // не нужно (ревью этапа 3, minor).
            const column = (
              <KanbanColumn
                status={status}
                label={label}
                stickyHeaderTop={stickyHeaderTop}
                tasks={columnTasks}
                headerBadge={
                  typeFilter === 'all' ? undefined : (
                    <button
                      type="button"
                      onClick={() => setTypeFilter(status, 'all')}
                      title="Показаны не все задачи. Нажмите, чтобы снять фильтр"
                      aria-label={`Фильтр: показаны только «${TYPE_FILTER_LABEL_PLURAL[typeFilter]}». Нажмите, чтобы снять фильтр и показать все задачи`}
                      className={cn(
                        'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-px text-2xs font-medium leading-4',
                        TASK_TYPE_META[typeFilter].badge,
                      )}
                    >
                      <Filter className="size-3" aria-hidden="true" />
                      {TYPE_FILTER_LABEL_PLURAL[typeFilter]}
                    </button>
                  )
                }
                // Создание в отфильтрованной колонке недоступно: свежесозданная задача без типа
                // считается фичей и при активном фильтре «только баги» тут же пропала бы с глаз
                // (находка 2), а пользователь потерял бы введённый текст.
                onCreate={
                  canEdit && typeFilter === 'all'
                    ? (s) => setDialog({ mode: 'create', status: s })
                    : undefined
                }
                onEdit={handleEdit}
                onDelete={handleDelete}
                showShortId={showCommits}
                onQuickPromote={canEdit ? handleQuickPromote : undefined}
                onTaskChanged={handleTaskChanged}
                showCheckbox={canEdit}
                showWorkerAction={!isInbox && !workerLocked}
                lastDoneTaskId={lastDoneTaskId}
                lastTodoTaskId={lastTodoTaskId}
                onMove={move}
                currentUserId={user?.id ?? null}
                activeId={activeId}
                openTaskId={openTaskId}
                recentlyMovedId={recentlyMovedId}
                dropTarget={dropTarget?.status === status ? dropTarget : null}
                liveTaskIds={liveTaskIds}
                blockedByTaskId={blockedByTaskId}
                canApproveWork={canApproveWork}
                workerEnabled={workerEnabled}
                isUnread={isUnread}
                questionFor={questionFor}
                getOriginLabel={getOriginLabel}
                colorClasses={KANBAN_COLOR_CLASSES[color]}
                onRename={
                  canManageColumns && !approvalColumn && label.length > 0
                    ? (l) => setLabel(status as KanbanColumnStatus, l)
                    : undefined
                }
                lockOffer={
                  status === 'todo' && workerLocked ? (
                    <WorkerLockOffer onUpgrade={openUpgrade} />
                  ) : undefined
                }
                onInlineCreate={
                  canEdit && !approvalColumn && typeFilter === 'all'
                    ? (input) => create({ ...input, status: input.status ?? status })
                    : undefined
                }
                creationDefaults={{
                  assigneeUserId: filterAssignee ?? user?.id,
                  deadline: getTaskCreationDeadline(filterDeadline ?? viewFilters?.due),
                  priority: filterPriority ?? (viewFilters?.priorities.length === 1 ? viewFilters.priorities[0] : null),
                }}
                readOnly={!canEdit}
                isInbox={isInbox}
                isShared={isShared}
                aiProjectId={isInbox ? null : projectId}
                composerStorageKey={composerKey(status as KanbanColumnStatus)}
                composing={!approvalColumn && composingStatus === status}
                onComposingChange={(open) =>
                  open ? openComposer(status as KanbanColumnStatus) : closeComposer()
                }
                openInlineSeq={inlineCreateReq?.status === status ? inlineCreateReq.nonce : 0}
                selectionMode={selectionStatus === status}
                selectedIds={selectionStatus === status ? selectedIds : undefined}
                selectedCount={
                  (columnSelectionIds.get(status as KanbanColumnStatus) ?? []).filter((id) =>
                    selectedIds.has(id),
                  ).length
                }
                onSelectToggle={handleSelectToggle}
                onSelectAll={handleSelectAll}
                onSelectNone={handleSelectNone}
                onExitSelection={exitSelection}
                onDragSelectStart={dragSelect.onPointerDown}
                onEnterSelection={
                  canEdit && !approvalColumn
                    ? () => enterSelection(status as KanbanColumnStatus)
                    : undefined
                }
                columnMenu={canManageColumns && !approvalColumn ? (
                  <KanbanColumnMenu
                    status={status as KanbanColumnStatus}
                    currentColor={color}
                    currentLabel={label}
                    onColor={(c) => setColor(status as KanbanColumnStatus, c)}
                    onLabel={(l) => setLabel(status as KanbanColumnStatus, l)}
                    onHide={() => setHidden(status as KanbanColumnStatus, true)}
                    onSelect={() => enterSelection(status as KanbanColumnStatus)}
                    typeFilter={typeFilter}
                    onTypeFilter={(mode) => setTypeFilter(status, mode)}
                    // Удалять можно только кастомные колонки (db/154): встроенные — часть
                    // модели статусов, их прячут через «Скрыть».
                    onDelete={
                      isCustomKanbanSlot(status)
                        ? () => void deleteColumn(status)
                        : undefined
                    }
                  />
                ) : undefined}
                headerExtra={
                  status === 'done' ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-6"
                      onClick={toggleDoneOrder}
                      aria-label={
                        doneOrder === 'newest'
                          ? 'Сейчас сверху новые. Показать сначала старые'
                          : 'Сейчас сверху старые. Показать сначала новые'
                      }
                      title={doneOrder === 'newest' ? 'Сверху новые' : 'Сверху старые'}
                    >
                      {doneOrder === 'newest' ? (
                        <ArrowDownNarrowWide className="size-4" />
                      ) : (
                        <ArrowUpNarrowWide className="size-4" />
                      )}
                    </Button>
                  ) : undefined
                }
              />
            );
            // «На утверждении» — единственная колонка, которая появляется/пропадает по
            // данным (см. approvalColumnMounted выше). Оборачиваем ТОЛЬКО её в схлопывающий
            // grid-враппер СНАРУЖИ колонки (droppable/sortable-узлы dnd-kit живут внутри
            // KanbanColumn — overflow:hidden их не задевает, только measure самого враппера,
            // который в drag-математике не участвует). Остальные колонки — БЕЗ обёртки,
            // как раньше (не трогаем их DOM/layout лишний раз).
            if (!approvalColumn) return <Fragment key={status}>{column}</Fragment>;
            return (
              <div
                key={status}
                data-pf-collapse
                className="grid shrink-0 motion-safe:transition-[grid-template-columns] motion-safe:duration-300 motion-safe:ease-out"
                style={{ gridTemplateColumns: approvalColumnCollapsing ? '0fr' : '1fr' }}
              >
                <div className={cn('min-w-0', approvalColumnCollapsing ? 'overflow-hidden' : 'overflow-visible')}>
                  {column}
                </div>
              </div>
            );
          })}
          <KanbanHiddenColumnsMenu
            hidden={hiddenColumns}
            onShow={(status) => setHidden(status, false)}
          />
          {/* Своя колонка проекта (db/154). В личных «Входящих» не нужна: там доска
              персональная и без командного процесса. */}
          {canManageColumns && !isInbox && (
            <KanbanAddColumnButton
              activeCount={activeCustomSlots(settings).length}
              onCreate={createColumn}
            />
          )}
          {/* Хвостовой спейсер (моб): пустота справа, чтобы ПОСЛЕДНЯЯ колонка вставала по
              ЦЕНТРУ. Ширина = «пипке» соседа (col = min(92vw,24rem) → peek = (100vw−col)/2):
              тогда центрирует и snap-center, И просто max-scroll (iOS капризен со snap на
              последнем элементе — так работает в обоих случаях). На десктопе скрыт. */}
          <div aria-hidden className="w-[max(4vw,calc(50vw_-_12rem))] shrink-0 sm:hidden" />
        </div>
        {/* Спейсер: при коротком контенте забирает свободную высоту и проталкивает
            закреплённый скролл к самому низу; при длинном — схлопывается в 0. */}
        <div className="min-h-0 flex-1" aria-hidden />
        {/* Закреплённый снизу вьюпорта горизонтальный скролл доски (см. компонент).
            bleedNegClass — во всю ширину окна (по краям обложки/плашки), как ряд колонок. */}
        <SyncedStickyScrollbar target={boardScrollTarget} className={bleedNegClass} />
          </>
        );
        return (
          <DndContext
            sensors={canEdit ? sensors : []}
            collisionDetection={boardCollision}
            measuring={MEASURING_CONFIG}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <TaskMergeLayer controller={merge}>{boardBody}</TaskMergeLayer>
        {/* Drag-оверлей — полупрозрачная однострочная пилюля (как в инбоксе): сквозь
            неё видно колонку, куда целишься. snapToCursor — пилюля центрируется на
            курсоре по вертикали (запрос: задача под курсором ровно по центру). */}
        <DragOverlay dropAnimation={null} modifiers={[snapToCursor]}>
          {activeTask ? <TaskDragPill title={plainTaskTitle(activeTask.description ?? '')} /> : null}
        </DragOverlay>
          </DndContext>
        );
      })()}

      <TaskDrawer
        state={dialog}
        onClose={() => setDialog(null)}
        onSubmit={handleDialogSubmit}
        onCommitsChange={() => void refetch()}
        canEdit={canEdit}
        projectName={projectName}
        backlogTail={backlogTail}
        todoTail={todoTail}
        isInbox={isInbox}
        isShared={isShared}
        aiProjectId={isInbox ? null : projectId}
        onPrev={drawerPrev ? () => setDialog({ mode: 'edit', task: drawerPrev }) : undefined}
        onNext={drawerNext ? () => setDialog({ mode: 'edit', task: drawerNext }) : undefined}
        onMove={async (taskId, targetStatus) => {
          let result: Task | undefined;
          await move(taskId, {
            targetStatus,
            beforeTaskId: null,
            // В начало целевой колонки — в видимую порцию (см. topAnchorFor).
            afterTaskId: topAnchorFor(targetStatus),
          }, (updated) => {
            result = updated;
            setDialog((prev) => prev?.mode === 'edit' && prev.task.id === taskId ? { mode: 'edit', task: updated } : prev);
          });
          return result;
        }}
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

      {/* Плавающий quick-add убран ВЕЗДЕ (и на досках проектов, и в инбоксе) по запросу —
          задачи добавляются кнопкой «+»/«Создать задачу» в колонке. */}

      {/* Панель массовых действий — поверх доски, когда выбрана хотя бы одна задача. */}
      {selectionStatus !== null && selectedIds.size > 0 && (
        <BulkActionBar
          snapshot={bulkSnapshotFrom([tasks])}
          selectedIds={selectionOrderedIds.filter((id) => selectedIds.has(id))}
          projectId={projectId}
          isInbox={isInbox}
          currentUserId={user?.id ?? null}
          moveTargets={shownStatuses.map((s) => ({
            status: s,
            label: resolveColumnLabel(
              s === 'pending_approval' ? undefined : settings?.[s as VisibleKanbanStatus],
              STATUS_LABEL[s],
            ),
          }))}
          bulk={bulk}
          onExit={exitSelection}
        />
      )}
      <CardActionsSheet
        task={cardMenuTask}
        canEdit={canEdit}
        targets={shownStatuses.map((s) => ({
          status: s,
          label: resolveColumnLabel(
            s === 'pending_approval' ? undefined : settings?.[s as VisibleKanbanStatus],
            STATUS_LABEL[s],
          ),
        }))}
        onOpenChange={(open) => {
          if (!open) setCardMenuTask(null);
        }}
        onOpenTask={(task) => setDialog({ mode: 'edit', task })}
        onMove={(task, status) => void moveFromMenu(task, status)}
        onDelete={handleDelete}
      />
    </div>
    </SidebarResizingContext.Provider>
  );
}
