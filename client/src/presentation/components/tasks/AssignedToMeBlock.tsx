import { selectInboxView } from './inbox/selectInboxView';
import { useHideOnScroll } from '@/presentation/hooks/useHideOnScroll';
import { EmptyState } from '@/presentation/components/empty/EmptyState';
import { isFromGroup } from '@/domain/task/groupOriginFilter';
import { useWorkerEnabled } from '@/presentation/hooks/useWorkerEnabled';
import { BoardSkeleton, InboxLoadingLayout } from '@/presentation/components/loading/LoadingLayouts';
import { useRememberSkeletonSize } from '@/presentation/hooks/useRememberSkeletonSize';
import { usePageRefresh } from '@/presentation/components/experience/usePageRefresh';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useNavigate } from 'react-router-dom';
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core';
import { canSendToWorker, canTakeToManual } from './statusLabels';
import { WorkerHandoffMenu } from './WorkerHandoffMenu';
import { useWorkerHandoffAvailable } from './workerHandoff';
import { applyPatches, settledPatchIds, withPatch, withoutPatches, type PatchMap } from './optimisticTaskPatches';
import { ChevronsLeft, AtSign, Flag, FolderKanban, Plus, RotateCcw, Search, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { DIALOG_CLOSE_MS, playTaskExit } from '@/lib/taskExitFx';
import { dropPoint, rememberDrop } from '@/lib/dropLanding';
import { TaskMergeLayer } from './merge/TaskMergeContext';
import { toMergeInfo, useTaskMerge } from '@/presentation/hooks/useTaskMerge';
import { swapIn } from '@/lib/liquidIndicator';
import { useLiquidIndicator } from '@/presentation/components/motion/useLiquidIndicator';
import { useContainer } from '@/infrastructure/di/container';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { useCompletedToday } from '@/presentation/hooks/CompletedTodayProvider';
import { EXIT_MS } from '@/presentation/hooks/useFlashExitPhase';
import { useExitingListItems } from '@/presentation/hooks/useExitingListItems';
import { useFocusedInbox } from '@/presentation/hooks/FocusedInboxProvider';
import { getTaskCreationDeadline } from '@/domain/task/defaultTaskDeadline';
import { useMotion } from '@/presentation/components/motion/MotionProvider';
import { useMediaQuery } from '@/presentation/hooks/useMediaQuery';
import { useSpotlightTask } from '@/presentation/hooks/useSpotlightTask';
import { useInboxRealtimeRefresh } from '@/presentation/hooks/useInboxRealtimeRefresh';
import { useReadRefreshed } from '@/presentation/hooks/useReadRefreshed';
import { useProjectsContext } from '@/presentation/hooks/ProjectsProvider';
import { useWorkspaces } from '@/presentation/hooks/useWorkspaces';
import type { Task, RalphMode, RunMode, TaskPriority, TaskStatus } from '@/domain/task/Task';
import type { MoveTaskInput } from '@/application/task/TaskRepository';
import type { AssignedTask } from '@/domain/task/AssignedTask';
import type { InboxOverview } from '@/domain/task/InboxOverview';
import { DEFAULT_ASSIGNED_GROUPING, type AssignedGrouping } from '@/domain/user/UiPrefs';
import { EdgeFadeScroller, SteppedRibbon } from '@/presentation/components/layout/EdgeFadeScroller';
import { shortUserLabels } from '@/domain/user/shortUserLabels';
import { userLabel } from '@/domain/user/userLabel';
import { peopleWorkload } from './peopleWorkload';
import type { SharedMember } from '@/application/project/ProjectRepository';
import { groupAssignedByTime, groupAssignedTasks, projectDropTarget, startOfDay, ymd, type DueKind } from './assignedGrouping';
import { DueFilterChips, InboxSearch, InboxSectionSwitch, QueueHeader, SwipeToAct, type InboxSection, type SwipeAction } from './inbox/InboxChrome';
import { useAddTaskDialog } from '@/presentation/components/forms/AddTaskDialogProvider';
import { CARD_STACK_GAP_CLASS, COLUMN_SCROLL_CLASS, ColumnPreviewList, UNREAD_GLOW_GUTTER_CLASS } from './ColumnPreview';
import { SyncedStickyScrollbar } from './SyncedStickyScrollbar';
import { InlineNewCard, type InlineTaskSettings } from './InlineNewCard';
import { matchesInboxQuery } from './inbox/searchTasks';
import { BulkActionBar } from './BulkActionBar';
import { bulkSnapshotFrom } from './bulkUndo';
import { nextAnchor, nextSelection, type SelectModifiers } from './selection/selectionReducer';
import { useDragSelect } from './selection/useDragSelect';
import { useCrossProjectBulkActions } from '@/presentation/hooks/useCrossProjectBulkActions';
import { plainTaskTitle } from '@/lib/taskTitleBody';
import { TaskActionButton, TaskActionIcon, taskActionClass } from './TaskActionButton';
import { useAwaitingReply } from '@/presentation/hooks/AwaitingReplyProvider';
import { TaskDrawer, type TaskDrawerState } from './TaskDrawer';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { asAssignedInboxBlockTask, buildToMeInboxBlockTasks, canOpenMemberBoard, canSendToApproval, isHandWork, selectApprovalTasks, selectBoardTasks, type InboxBlockTask } from './inboxBlockTasks';
import { onTabReturn } from '@/lib/tabReturn';
import { dndCollision, snapToCursor } from './assigned-to-me/dndModifiers';
import { usePersistentScrollLeft } from './assigned-to-me/usePersistentScrollLeft';
import { TAB_STORAGE_KEY, readStoredTab, NOW_COLLAPSED_KEY, MOBILE_SECTION_KEY, readStoredSection, COLLAPSED_COLUMNS_KEY, readStoredFlag, readStoredSet, HIDE_PERSONAL_STORAGE_KEY, readStoredHidePersonal } from './assigned-to-me/inboxStorage';
import type { AssigneeTab } from './assigned-to-me/inboxStorage';
import { INBOX_COLUMN_CLASS, COLLAPSED_COLUMN_CLASS, COLUMNS_ROW_CLASS, COLUMN_ACTION_CLASS, QUEUE_LABEL, groupToneClass } from './assigned-to-me/boardColumnStyles';
import { ColumnSelectionControls, ColumnHead, CollapsedColumnButton } from './assigned-to-me/ColumnHeader';
import type { ColumnSelection } from './assigned-to-me/ColumnHeader';
import { DoneDropBar, MobileQueueGroup, MobileDragDock } from './assigned-to-me/MobileQueue';
import { BUCKET_TONE, TimeBucketColumn, GroupDropColumn, PhantomDropColumn } from './assigned-to-me/DropColumns';
import { RejectApprovalDialog } from './assigned-to-me/RejectApprovalDialog';
import { ApprovalShelf } from './assigned-to-me/ApprovalShelf';
import { InProgressShelf } from './assigned-to-me/InProgressShelf';
import { AssignedDragPill } from './assigned-to-me/DragPills';
import { DraggableTask } from './assigned-to-me/DraggableTask';
import { SCOPE_CHIP_CLASS, SCOPE_CHIP_ON_CLASS, AssigneeTabs } from './assigned-to-me/AssigneeTabs';
import { UserCube, SelfDropTile } from './assigned-to-me/PeopleDropTiles';
import { formatShortDate, FutureDeadlineDialog, AssigneeConfirmDialog } from './assigned-to-me/AssigneeDialogs';
import { InboxFiltersPopover } from './assigned-to-me/InboxFiltersPopover';
import { GroupIcon, TimeBucketIcon } from './assigned-to-me/GroupIcons';
import { AcceptedCard } from './assigned-to-me/AcceptedCard';
export { dndCollision, snapToCursor } from './assigned-to-me/dndModifiers';
export { AssignedDragPill, TaskDragPill } from './assigned-to-me/DragPills';
export { draggableTaskId } from './assigned-to-me/DraggableTask';
export { FutureDeadlineDialog, AssigneeConfirmDialog } from './assigned-to-me/AssigneeDialogs';

type Props = {
  regionId?: string;
  initialTab?: 'toMe' | 'byMe';
  tabStorageKey?: string;
  // Снимок именно нижней inbox-доски. null = доска ещё не закончила первую загрузку.
  // Свои задачи виртуально зеркалятся в верхнюю личную колонку без дублирования в БД.
  boardTasks: readonly Task[] | null;
  inboxProjectId: string;
  // Колбэк после смены ответственного/toggle — InboxPage перефетчит личный инбокс, только
  // если изменение могло его затронуть (projectId совпал или не указан).
  onChanged?: (changedProjectId?: string) => void;
  // Заголовок страницы и её действия («Выделить») — блок ставит их в свою первую строку
  // рядом с вкладками, людьми и поиском (дизайн C4: одна строка управления над доской).
  heading?: React.ReactNode;
  actions?: React.ReactNode;
  // Скрыть выполненные (status='done'). Действует и на этот блок, и на доску ниже — один
  // тумблер на страницу (persist в localStorage у InboxPage). Тумблер живёт внутри кнопки
  // «Фильтры» этого блока, поэтому нужен и сеттер.
  hideDone?: boolean;
  onHideDoneChange?: (v: boolean) => void;
  // Режим мультивыделения СРАЗУ ВО ВСЕХ колонках блока: кнопка «Выделить» живёт в шапке
  // страницы «Входящие», поэтому состояние приходит снаружи. Выключение (Esc, крестик на
  // панели действий, полностью успешное массовое действие) блок сообщает обратно.
  selectionActive?: boolean;
  onSelectionActiveChange?: (active: boolean) => void;
  // Телефон: заголовок — это название страницы, его повторяют шапка приложения (пространство)
  // и нижняя навигация («Входящие»). Строку заголовка тогда не рисуем (h1 остаётся для
  // скринридеров), а фильтры и действия переезжают в липкую строку «Сейчас / Очередь».
  // На «Всех задачах» заголовок — имя пространства блока, он нужен.
  compactHeading?: boolean;
};

// done-задачи прячутся Eye-toggle'ом страницы; фильтр общий для обеих вкладок.
const notDone = (t: InboxBlockTask): boolean => t.status !== 'done';

// Все бакеты сортировки «по приоритету» (ключи groupByPriority): если какие-то из них
// не видны колонками, при drag'е с доски появляется фантом «Другой приоритет…».
const PRIORITY_BUCKET_KEYS = ['1', '2', '3', '4', 'none'] as const;

const MOBILE_BUCKET_ORDER: readonly string[] = ['today', 'future', 'none'];

// Minimum arrow scroll distance: two columns (256px each) including their gaps.
const MIN_COLUMN_SCROLL_STEP = 528;

export function AssignedToMeBlock({
  regionId = 'assigned-to-me',
  initialTab,
  tabStorageKey = TAB_STORAGE_KEY,
  boardTasks,
  inboxProjectId,
  onChanged,
  heading,
  actions,
  hideDone = false,
  onHideDoneChange,
  selectionActive = false,
  onSelectionActiveChange,
  compactHeading = false,
}: Props): React.ReactElement | null {
  const { taskAssigneeRepository, taskRepository, userRepository, projectRepository } =
    useContainer();
  // What an earlier visit (or the copy saved on this device) already knows: the first frame
  // shows it — no skeleton — and the mount read below refreshes it.
  const [known] = useState(() => ({
    overview: taskAssigneeRepository.peekInboxOverview({ excludeDone: hideDone }),
    prefs: userRepository.peekUiPrefs(),
    members: projectRepository.peekSharedMembers(),
  }));
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const { celebrate, forget } = useCompletedToday();
  // data — для фантомной колонки «Другой проект…» (условие «видны не все мои проекты»).
  const { data: allProjects } = useProjectsContext();
  // Принимает работу руководитель/владелец активного пространства. Нужно, чтобы показать
  // ему очередь приёмки даже пустой — иначе новую область попросту не находят. Остальным
  // пустую полку не показываем: это не их инструмент.
  const { data: workspaces } = useWorkspaces();
  const currentWorkspace = (workspaces ?? []).find((w) => w.isCurrent) ?? null;
  // Приёмка включена в пространстве вообще (независимо от роли смотрящего) — используется
  // отдельно от isApprover, чтобы решить, показывать ли полку рядовому исполнителю.
  const approvalEnabled = currentWorkspace?.requireTaskApproval === true;
  // Без воркера «В работе» ставят люди — такие задачи на полке «В работе» (isHandWork).
  const workerEnabled = useWorkerEnabled();
  // «Передать воркеру» на карточке очереди — те же условия, что у кнопки на доске проекта.
  const workerHandoffAvailable = useWorkerHandoffAvailable();
  const isApprover =
    approvalEnabled && (currentWorkspace?.role === 'lead' || currentWorkspace?.role === 'owner');
  // Руководитель пространства смотрит доску сотрудника: клик по кубику переводит блок на
  // ВСЕ его незавершённые задачи по пространству (личные входящие + проекты, включая те,
  // где сам руководитель не участник — BUG D). Это РАСШИРЕНИЕ доступа к данным (не просто
  // ярлык к уже видимому), поэтому гейт целиком на сервере — см. ListMemberTasksForLead
  // (lead/owner пространства + memberId обязан быть участником того же пространства).
  // canOpenMemberBoard дополнительно требует kind === 'team' — см. её комментарий в
  // inboxBlockTasks.ts (личный дефолт-хаб структурно несовместим с этим жестом).
  const isWorkspaceLead = canOpenMemberBoard(currentWorkspace);
  // Состояние общее с диалогом быстрого добавления: он подставляет этого сотрудника
  // ответственным, чтобы задача, созданная с его доски, создавалась для него.
  const { member: focusedMember, setMember: setFocusedMember, setAssigneeFilter, setCreationFilters } = useFocusedInbox();
  const focusedMemberId = focusedMember?.userId ?? null;
  // Shared with the repository (the same objects while the answer is unchanged): never mutated.
  const [tasks, setTasks] = useState<readonly AssignedTask[]>(known.overview?.mine ?? []); // «Для меня»
  const [byMeTasks, setByMeTasks] = useState<readonly AssignedTask[]>(known.overview?.others ?? []); // «Другим»
  // Личные (inbox) задачи коллег — отдельный источник, вливается во вкладку «Другим».
  // Сервер отдаёт их только по кругу общих рабочих пространств и всегда canModify: false.
  const [colleaguePersonalTasks, setColleaguePersonalTasks] = useState<readonly AssignedTask[]>(known.overview?.personal ?? []);
  // Очередь приёмки руководителя (ListApprovalQueue) — только для полки «На утверждении»:
  // задачи, которые он вправе принять, но не ставил сам. Во вкладки «Мне/Для всех» не вливается.
  const [approvalQueue, setApprovalQueue] = useState<readonly AssignedTask[]>(known.overview?.approvals ?? []);
  // Доска сотрудника (клик по кубику руководителем) — отдельный источник: ВСЕ его
  // незавершённые задачи по всем проектам пространства, включая те, где сам руководитель
  // не участник (см. BUG D). Личных инбоксов colleaguePersonalTasks для этого мало.
  const [focusedResult, setFocusedResult] = useState<{ memberId: string; items: AssignedTask[] } | null>(null);
  const focusedMemberTasks = useMemo(() => focusedResult?.memberId === focusedMemberId ? focusedResult.items : [], [focusedResult, focusedMemberId]);
  const [focusedError, setFocusedError] = useState<string | null>(null);
  const [focusRetry, setFocusRetry] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const focusedLoading = focusedMemberId !== null && focusedResult?.memberId !== focusedMemberId && !focusedError;
  const [tab, setTab] = useState<AssigneeTab>(() => initialTab ?? readStoredTab(tabStorageKey) ?? 'toMe');
  // Зафиксирован ли стартовый выбор вкладки: сохранённый выбор фиксирует его сразу,
  // иначе авто-переключение выполняется один раз после загрузки обоих источников.
  const tabSelectionResolvedRef = useRef(initialTab !== undefined || readStoredTab(tabStorageKey) !== null);
  // Явная смена вкладки юзером — персистим в localStorage и глушим авто-переключение.
  const handleTabChange = useCallback((next: AssigneeTab): void => {
    tabSelectionResolvedRef.current = true;
    try {
      localStorage.setItem(tabStorageKey, next);
    } catch {
      /* ignore */
    }
    setTab(next);
  }, [tabStorageKey]);
  // Фильтры вкладки «Другим»: ответственный и проект. null = все.
  const [filterTo, setFilterTo] = useState<string | null>(null);
  // Share the active person filter with the global creation dialog; clear it on navigation.
  useEffect(() => {
    setAssigneeFilter(tab === 'byMe' ? filterTo : null);
    return () => setAssigneeFilter(null);
  }, [tab, filterTo, setAssigneeFilter]);
  const [filterProject, setFilterProject] = useState<string | null>(null);
  // «Скрыть личные» — вкладка «Другим» может быть плотно забита личными досками коллег.
  // Персистим за браузером (как выбор вкладки), сервера это не касается.
  const [hidePersonal, setHidePersonal] = useState<boolean>(() => readStoredHidePersonal());
  const handleHidePersonalChange = useCallback((next: boolean): void => {
    try {
      localStorage.setItem(HIDE_PERSONAL_STORAGE_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    setHidePersonal(next);
  }, []);
  // Поиск и фильтр по сроку (дизайн C4). Действуют на «В работе» и очередь; полку приёмки
  // фильтрует только поиск — решение по сданной работе не прячется за сроком.
  const [query, setQuery] = useState('');
  const [due, setDue] = useState<DueKind | null>(null);
  // «Ответить»: вместо вкладок — задачи, где мне адресовали комментарий и я не ответил.
  const [replyOnly, setReplyOnly] = useState(false);
  // «Только из групп» (groupOrigin, db/190) — поверх вкладки, как поиск.
  const [groupOnly, setGroupOnly] = useState(false);
  const [filesOnly, setFilesOnly] = useState(false);
  useEffect(() => {
    setCreationFilters({ projectId: filterProject, due: due === 'today' || due === 'none' ? due : null });
    return () => setCreationFilters({ projectId: null, due: null });
  }, [filterProject, due, setCreationFilters]);
  const { animations } = useMotion();
  // Сворачивать колонки имеет смысл только на широком экране: на телефоне колонка и так
  // одна на экран, а полоска 38px только мешала бы листать.
  const canCollapse = useMediaQuery('(min-width: 768px)');
  // Широкий экран — доска «В работе + очередь» рядом; уже — разделы по одному (телефон).
  const isWide = canCollapse;
  // Раздел на телефоне: выбор пользователя (запоминаем) или null — решим по данным.
  const [mobileSection, setMobileSectionState] = useState<InboxSection | null>(() =>
    readStoredSection(),
  );
  // Метка прямо над липким переключателем разделов: по ней видно, что страницу уже
  // прокрутили ниже него.
  const sectionTopRef = useRef<HTMLDivElement>(null);
  // Переключение раздела отвечает сразу: нажатая кнопка и индикатор — мгновенно, а сам
  // раздел (в «Очереди» бывают сотни карточек) строится в фоне через transition. Раньше
  // нажатие «Очередь» замораживало экран на секунды без всякого отклика (жалоба 22.11).
  const [sectionPending, startSectionTransition] = useTransition();
  const fabHidden = useHideOnScroll(!isWide);
  const [sectionTarget, setSectionTarget] = useState<InboxSection | null>(null);
  const setMobileSection = useCallback((next: InboxSection): void => {
    try {
      localStorage.setItem(MOBILE_SECTION_KEY, next);
    } catch {
      /* ignore */
    }
    setSectionTarget(next);
    startSectionTransition(() => setMobileSectionState(next));
    // Переключились, пролистав раздел далеко вниз, — новый раздел открываем с начала, а не
    // с середины (или с пустоты под коротким списком). Пока переключатель на своём месте,
    // прокрутку не трогаем.
    const anchor = sectionTopRef.current;
    const scroller = anchor?.closest('[data-pf-main]');
    if (anchor && scroller && anchor.getBoundingClientRect().top < scroller.getBoundingClientRect().top) {
      anchor.scrollIntoView({ block: 'start' });
    }
  }, []);
  // Поле поиска на телефоне раскрывается по кнопке-лупе.
  const [searchOpen, setSearchOpen] = useState(false);
  const { open: openAddTask } = useAddTaskDialog();
  const [nowCollapsed, setNowCollapsed] = useState<boolean>(() => readStoredFlag(NOW_COLLAPSED_KEY));
  const toggleNowCollapsed = useCallback((): void => {
    setNowCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(NOW_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const [collapsedColumns, setCollapsedColumns] = useState<ReadonlySet<string>>(() =>
    readStoredSet(COLLAPSED_COLUMNS_KEY),
  );
  const toggleColumnCollapsed = useCallback((key: string): void => {
    setCollapsedColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        localStorage.setItem(COLLAPSED_COLUMNS_KEY, JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  // Подтверждение удаления карточки (кнопка-корзина в hover-панели).
  const [deleteTarget, setDeleteTarget] = useState<InboxBlockTask | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [grouping, setGrouping] = useState<AssignedGrouping>(known.prefs?.inboxAssignedGrouping ?? DEFAULT_ASSIGNED_GROUPING);
  // Персист гор. скролла ряда канбанов (по вкладке+группировке): старт слева, reload сохраняет.
  const { setRef: setHScrollRef, onScroll: onHScroll } = usePersistentScrollLeft(
    `pf:inbox-hscroll:${tab}:${grouping}`,
  );
  // Закреплённый снизу вьюпорта горизонтальный скролл-бар ряда верхних канбанов (как на
  // досках проектов): держим ref на сам скролл-контейнер, чтобы SyncedStickyScrollbar
  // зеркалил его scrollLeft. Комбинированный callback-ref — и persist-скролл, и sticky-бар.
  const hScrollElRef = useRef<HTMLDivElement>(null);
  // Сам ряд — в состоянии ради шапки очереди: края прокрутки (кнопки ‹ ›) она считает сама,
  // подписавшись на ряд. Меняется только при смене ряда, а не на каждой прокрутке: состояние
  // краёв здесь перерисовывало весь блок и подвешивало прокрутку вбок.
  const [rowEl, setRowEl] = useState<HTMLDivElement | null>(null);
  const setRowRef = useCallback(
    (el: HTMLDivElement | null): void => {
      hScrollElRef.current = el;
      setHScrollRef(el);
      setRowEl(el);
    },
    [setHScrollRef],
  );
  const scrollColumns = (direction: -1 | 1): void => {
    const row = hScrollElRef.current;
    if (!row) return;
    // Page through wide boards while keeping some context from the previous page.
    const step = Math.max(MIN_COLUMN_SCROLL_STEP, Math.round(row.clientWidth * 0.85));
    row.scrollBy({
      left: direction * step,
      behavior: animations ? 'smooth' : 'auto',
    });
  };
  // The block waits for the lists and the saved grouping together (no flash of the default
  // grouping) — unless both are already known.
  const [loading, setLoading] = useState(!(known.overview && known.prefs));
  const [drawerTask, setDrawerTask] = useState<InboxBlockTask | null>(null);
  // Something changed while the task window was open (edit, comment, status…): each change
  // already refreshed the lists; closing re-reads them once more only in that case — just
  // looking at a task sends no requests.
  const drawerChanged = useRef(false);
  // Зеркало hideDone для mount-эффекта: prop не в deps (иначе refetch на каждый
  // Eye-toggle), а стартовую вкладку надо решать по ВИДИМЫМ спискам — иначе блок
  // открывался бы на «Для меня», пустой из-за скрытых done-задач. Синхронизация — в
  // эффекте (запись в ref во время рендера запрещена react-hooks/refs).
  const hideDoneRef = useRef(hideDone);
  useEffect(() => {
    hideDoneRef.current = hideDone;
  }, [hideDone]);

  // Debounce realtime events until the current refresh settles; never discard them.
  const lastRefreshAtRef = useRef(0);

  // Зеркало focusedMemberId для refresh(): refresh не должен зависеть от него напрямую —
  // иначе его identity меняется при каждом открытии/закрытии доски сотрудника, а refresh
  // стоит в deps mount-эффекта ниже (перечитал бы обзор «Входящих»
  // + getUiPrefs и заново мигнул скелетоном на КАЖДЫЙ клик по кубику — не то, ради чего он
  // существует). Читаем актуальное значение через ref в момент вызова.
  const focusedMemberIdRef = useRef(focusedMemberId);
  const refreshGeneration = useRef(0);
  const latestRefreshInFlight = useRef(0);
  const focusedGeneration = useRef(0);
  useEffect(() => {
    focusedMemberIdRef.current = focusedMemberId;
  }, [focusedMemberId]);

  const applyOverview = useCallback((overview: InboxOverview): void => {
    // Unchanged lists come back as the same arrays: these setters then skip the re-render.
    setTasks(overview.mine);
    setByMeTasks(overview.others);
    setColleaguePersonalTasks(overview.personal);
    setApprovalQueue(overview.approvals);
  }, []);

  // latest (default) — after a change, an event or a gesture: wait for the current lists.
  // Otherwise (a newer answer was announced) take what is known.
  const refreshRef = useRef<() => Promise<void>>(async () => {});
  const merge = useTaskMerge({
    onMerged: async () => {
      await refreshRef.current();
    },
  });
  const refresh = useCallback(async (propagateError = false, latest = true): Promise<void> => {
    // Never let a background SWR re-read (useReadRefreshed) cancel or downgrade an in-flight
    // latest=true network refresh started after a mutation or realtime event.
    if (!latest && latestRefreshInFlight.current > 0) return;
    const generation = ++refreshGeneration.current;
    if (latest) latestRefreshInFlight.current += 1;
    lastRefreshAtRef.current = Date.now();
    // Снимок на момент старта запроса — сверяем с актуальным ПОСЛЕ await (см. ниже), а не
    // просто читаем ref второй раз: доска могла закрыться и открыться на ДРУГОГО сотрудника
    // за время в полёте, и тогда актуальный id формально снова совпал бы со снимком, но
    // ответ всё равно принадлежал бы уже не тому запросу. Доску сотрудника перечитываем
    // только за актуальным (latest): тихое перечтение известного не трогает её загрузку.
    const focusedAtStart = latest ? focusedMemberIdRef.current : null;
    const focusedRequest = latest ? ++focusedGeneration.current : focusedGeneration.current;
    try {
      const [overview, focused] = await Promise.all([
        taskAssigneeRepository.loadInboxOverview({ latest, excludeDone: hideDoneRef.current }),
        focusedAtStart
          ? taskAssigneeRepository.listMemberTasks(focusedAtStart)
          : Promise.resolve<AssignedTask[] | null>(null),
      ]);
      if (generation !== refreshGeneration.current) return;
      setLoadError(false);
      applyOverview(overview);
      // Пишем focusedMemberTasks только если доска всё ещё открыта на ТОГО ЖЕ сотрудника —
      // иначе устаревший ответ перезаписал бы уже актуальные данные другого/пустого фокуса.
      if (focused && focusedAtStart && focusedMemberIdRef.current === focusedAtStart && focusedRequest === focusedGeneration.current) {
        setFocusedResult({ memberId: focusedAtStart, items: focused });
      }
    } catch (e) {
      if (generation !== refreshGeneration.current) return;
      if (propagateError) throw e;
      setLoadError(true);
      toast.error('Не удалось загрузить задачи. Повторите попытку.');
    } finally {
      if (latest) latestRefreshInFlight.current -= 1;
      // Штампуем ещё раз ПОСЛЕ применения ответа, не только в начале запроса: на медленной
      // сети (ответ дольше 400мс) эхо этой же мутации от SSE прилетает уже за пределами
      // окна, отсчитанного от старта, и второй refetch всё равно проходит гвард ниже.
      // Отсчёт от конца — гвард действительно перекрывает момент, когда наши же данные
      // только-только легли в state.
      lastRefreshAtRef.current = Date.now();
    }
  }, [taskAssigneeRepository, applyOverview]);
  useEffect(() => {
    refreshRef.current = () => refresh();
  }, [refresh]);
  usePageRefresh(() => refresh(true));

  // Открыли доску сотрудника (клик по кубику) — подтягиваем его задачи сразу, не дожидаясь
  // следующей SSE-волны/фокуса. Закрыли доску — сбрасываем, чтобы старые карточки не мелькали
  // при повторном открытии другого сотрудника. Отдельный эффект (не refresh()): именно он
  // реагирует на смену focusedMemberId, а refresh остаётся стабильным между кликами.
  useEffect(() => {
    const generation = ++focusedGeneration.current;
    setFocusedError(null);
    if (!focusedMemberId) {
      setFocusedResult(null);
      return;
    }
    let cancelled = false;
    taskAssigneeRepository
      .listMemberTasks(focusedMemberId)
      .then((items) => {
        if (!cancelled && generation === focusedGeneration.current) setFocusedResult({ memberId: focusedMemberId, items });
      })
      .catch(() => {
        if (!cancelled && generation === focusedGeneration.current) {
          setFocusedError('Не удалось загрузить задачи сотрудника');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [focusedMemberId, taskAssigneeRepository, focusRetry]);

  // Пришли по ссылке из плашки «вам назначили задачу» — подсвечиваем карточку.
  useSpotlightTask(!loading && boardTasks !== null, refresh);

  useInboxRealtimeRefresh(refresh, lastRefreshAtRef);

  useEffect(() => {
    let cancelled = false;
    const generation = ++refreshGeneration.current;
    // Все списки «Входящих» одним запросом + сохранённая группировка: первый рендер гейтим на
    // всё — блок не «мигает» дефолтной группировкой/счётчиками. Уже известное показано сразу
    // (known выше): тогда это чтение лишь подтягивает свежее, без скелетона.
    Promise.all([taskAssigneeRepository.loadInboxOverview({ excludeDone: hideDoneRef.current }), userRepository.getUiPrefs()])
      .then(([overview, prefs]) => {
        if (cancelled) return;
        if (generation === refreshGeneration.current) applyOverview(overview);
        // Сортировка ПЕРСИСТИТСЯ за аккаунтом (users.ui_prefs) — при перезагрузке та же.
        // (Была session-only «точка 4» — юзер передумал 2026-07-11.)
        if (prefs.inboxAssignedGrouping) setGrouping(prefs.inboxAssignedGrouping);
      })
      .catch(() => {
        if (!cancelled) { setLoadError(true); toast.error('Не удалось загрузить задачи. Повторите попытку.'); }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    // Перефетч при возврате на вкладку — ловим новые назначения без ручного refresh.
    const stopTabReturn = onTabReturn(() => void refresh());
    return () => {
      cancelled = true;
      refreshGeneration.current += 1;
      focusedGeneration.current += 1;
      stopTabReturn();
    };
  }, [taskAssigneeRepository, userRepository, refresh, applyOverview]);

  // When the user switches «Скрыть выполненные» OFF, load the historical done tasks on demand
  // (they were skipped while hideDone=true to keep `/assignees/overview` fast and compact).
  const prevHideDoneRef = useRef(hideDone);
  useEffect(() => {
    const prev = prevHideDoneRef.current;
    prevHideDoneRef.current = hideDone;
    if (prev && !hideDone) void refresh(false, true);
  }, [hideDone, refresh]);

  const handleGroupingChange = (next: AssignedGrouping): void => {
    // Оптимистично: сортировка применяется мгновенно, сохранение летит в фоне.
    setGrouping(next);
    void userRepository.setUiPrefs({ inboxAssignedGrouping: next }).catch((e: unknown) => {
      toast.error(`Не удалось сохранить сортировку: ${(e as Error).message}`);
    });
  };

  const handleToggled = (changedProjectId?: string): void => {
    void refresh();
    onChanged?.(changedProjectId);
  };

  // Keep the inline composer in its project column. New tasks are drafts assigned
  // to the focused/filtered colleague, or to the current user when no one is selected.
  const [composingProject, setComposingProject] = useState<string | null>(null);
  // Publish the acknowledged task before refreshing, so a delayed GET cannot hide it.
  const createInProjectColumn = useCallback(
    async (projectId: string, name: string, icon: string | null, settings: InlineTaskSettings): Promise<Task | null> => {
      if (!user) return null;
      const { assigneeUserId } = settings;
      const created = await taskRepository.create(projectId, {
        description: name,
        status: 'backlog',
        icon,
        assigneeUserId,
        deadline: settings.deadline,
        priority: settings.priority,
      });
      // Show the acknowledged write immediately. A pre-save GET must never remove it.
      ++refreshGeneration.current;
      ++focusedGeneration.current;
      const projectName = allProjects?.find((p) => p.id === projectId)?.name
        ?? [...tasks, ...byMeTasks, ...focusedMemberTasks].find((t) => t.projectId === projectId)?.projectName
        ?? 'Проект';
      const saved: AssignedTask = { ...created, projectName, isInbox: false, canModify: true };
      const insert = (items: readonly AssignedTask[]): AssignedTask[] => [saved, ...items.filter((t) => t.id !== saved.id)];
      if (assigneeUserId === user.id) setTasks(insert);
      else setByMeTasks(insert);
      if (focusedMemberIdRef.current === assigneeUserId) setFocusedResult((prev) => ({ memberId: assigneeUserId, items: insert(prev?.memberId === assigneeUserId ? prev.items : []) }));
      // A new draft can fail a deadline/search filter or belong to «Мои» while the
      // composer was opened in «Для всех». Reveal its actual destination after save.
      setQuery('');
      setDue(null);
      if (assigneeUserId === user.id) {
        setFocusedMember(null);
        handleTabChange('toMe');
      } else if (focusedMemberId && focusedMemberId !== assigneeUserId) {
        setFocusedMember({ userId: assigneeUserId, displayName: created.assignee.displayName });
      } else if (!focusedMemberId) {
        setFilterTo(null);
        handleTabChange('byMe');
      }
      setMobileSection('queue');
      void refresh();
      onChanged?.(projectId);
      return created;
    },
    [user, focusedMemberId, taskRepository, allProjects, tasks, byMeTasks, focusedMemberTasks, handleTabChange, setFocusedMember, setMobileSection, refresh, onChanged],
  );

  // Удаление карточки блока — через тот же стильный диалог, что и на досках проектов
  // (не нативный confirm). handleDelete лишь открывает окно, удаляет confirmDelete.
  const handleDelete = (item: InboxBlockTask): void => {
    setDeleteTarget(item);
  };
  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    const target = deleteTarget;
    // Диалог закрывается сразу, карточка разлетается на осколки и её место схлопывается
    // (lib/taskExitFx), затем она уходит из данных — сеть догоняет фоном. Раньше здесь
    // ждали и ответ сервера, и следующий за ним refresh(): секунда с лишним, за которую
    // казалось, что удаление не сработало.
    setDeleteTarget(null);
    setDeleting(true);
    const fx = await playTaskExit(target.id, 'delete', { delay: DIALOG_CLOSE_MS });
    setPatches((prev) => withPatch(prev, target.id, { kind: 'hidden' }));
    try {
      // projectId берём у самой задачи: в блоке лежат задачи из РАЗНЫХ проектов,
      // а не только из инбокса.
      await taskRepository.delete(target.projectId, target.id);
      toast.success('Задача удалена');
      handleToggled(target.projectId);
    } catch (err) {
      // Сеть подвела уже ПОСЛЕ того, как карточка исчезла — возвращаем её на место.
      fx.restore();
      dropPatch(target.id);
      toast.error(`Не удалось удалить: ${(err as Error).message}`);
    } finally {
      setDeleting(false);
    }
  };

  const handleDrawerSubmit = async (input: {
    description: string;
    ralphMode?: RalphMode;
    deadline?: string | null;
    priority?: TaskPriority | null;
  }): Promise<Task> => {
    if (!drawerTask) throw new Error('Нет открытой задачи');
    const updated = await taskRepository.update(drawerTask.projectId, drawerTask.id, {
      description: input.description,
      ralphMode: input.ralphMode,
      deadline: input.deadline,
      priority: input.priority,
    });
    return updated;
  };

  // Фильтр hide-done — ДО группировок и счётчиков (зеркало TaskListView): done-задачи
  // остаются в data, скрытие только визуальное. Блок из одних выполненных исчезает
  // целиком; вернуть их — тем же Eye-toggle'ом, что и доску ниже.
  // Оптимистичные правки: удаление и перенос на полки показываем СРАЗУ, не дожидаясь
  // ответа сервера и следующего за ним refresh() (три GET'а). Накладываются на все три
  // источника ниже; снимаются, когда сервер подтвердил (settledPatchIds) или когда
  // действие упало — тогда вызывающий снимает правку сам и показывает тост.
  const [patches, setPatches] = useState<PatchMap>(() => new Map());
  const dropPatch = useCallback((id: string): void => {
    setPatches((prev) => withoutPatches(prev, [id]));
  }, []);

  const toMeRaw = useMemo(
    () =>
      buildToMeInboxBlockTasks({
        assignedTasks: tasks,
        boardTasks: boardTasks ?? [],
        inboxProjectId,
        owner: user ? { id: user.id, displayName: user.displayName } : null,
      }),
    [tasks, boardTasks, inboxProjectId, user],
  );
  const toMeTasks = useMemo(() => applyPatches(toMeRaw, patches), [toMeRaw, patches]);
  // Вкладка «Все» = мои задачи + задачи других участников + личные доски коллег. Свои
  // включены: «Все» без своих читалось как странный отдельный список. Дедуп по id: задача,
  // которую я делегировал коллеге в ЕГО инбокс, приезжает из двух источников.
  const byMeRaw = useMemo(() => {
    const seen = new Set(toMeRaw.map((t) => t.id));
    const others: InboxBlockTask[] = [];
    for (const t of [...byMeTasks, ...colleaguePersonalTasks]) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      others.push(asAssignedInboxBlockTask(t));
    }
    return [...toMeRaw, ...others];
  }, [toMeRaw, byMeTasks, colleaguePersonalTasks]);
  // «Скрыть личные» убирает личные доски коллег; свои личные задачи остаются.
  const isColleaguePersonal = useCallback(
    (t: InboxBlockTask): boolean => t.isInbox && t.assignee.userId !== user?.id,
    [user?.id],
  );
  const byMeDisplayTasks = useMemo(() => applyPatches(byMeRaw, patches), [byMeRaw, patches]);
  // Load includes both hand work and queued tasks, independently of the active section.
  const workload = useMemo(
    () => peopleWorkload(byMeDisplayTasks, ymd(startOfDay(new Date()))),
    [byMeDisplayTasks],
  );
  const toMeVisible = useMemo(
    () => (hideDone ? toMeTasks.filter(notDone) : toMeTasks),
    [toMeTasks, hideDone],
  );
  const byMeVisibleAll = useMemo(() => {
    const afterDone = hideDone ? byMeDisplayTasks.filter(notDone) : byMeDisplayTasks;
    return hidePersonal ? afterDone.filter((t) => !isColleaguePersonal(t)) : afterDone;
  }, [byMeDisplayTasks, hideDone, hidePersonal, isColleaguePersonal]);
  // Фильтры «ответственный / проект» — только вкладка «Другим», поверх hide-done.
  // Предикат вынесен: им же различаем причину пустоты (фильтры vs скрытые done).
  const matchesByMeFilters = useCallback(
    (t: InboxBlockTask): boolean =>
      (!filterTo || t.assignee.userId === filterTo) &&
      (!filterProject || t.projectId === filterProject),
    [filterTo, filterProject],
  );
  const byMeVisible = useMemo(
    () => byMeVisibleAll.filter(matchesByMeFilters),
    [byMeVisibleAll, matchesByMeFilters],
  );
  // Доска сотрудника: ВСЕ его незавершённые задачи по всем проектам пространства (личные
  // входящие + проектные — включая проекты, где сам руководитель не участник; см. BUG D).
  // groupAssignedTasks сам разложит по колонкам: «Личные · <имя>» + проектные.
  const focusedRaw = useMemo(() => {
    if (!focusedMemberId) return [];
    return focusedMemberTasks.map(asAssignedInboxBlockTask);
  }, [focusedMemberTasks, focusedMemberId]);
  const focusedTasks = useMemo(() => applyPatches(focusedRaw, patches), [focusedRaw, patches]);
  // Очередь приёмки руководителя — только для полки «На утверждении» (selectApprovalTasks).
  const approvalQueueRaw = useMemo(() => approvalQueue.map(asAssignedInboxBlockTask), [approvalQueue]);
  const approvalQueueTasks = useMemo(() => applyPatches(approvalQueueRaw, patches), [approvalQueueRaw, patches]);

  // Снимаем отработавшие правки, когда подъехали живые данные. Без этого оверрайд навсегда
  // затеняет реальный статус и прячет чужие изменения (ловушка InboxCheckbox.optimistic).
  useEffect(() => {
    setPatches((prev) => withoutPatches(prev, settledPatchIds(prev, [...toMeRaw, ...byMeRaw, ...focusedRaw, ...approvalQueueRaw])));
  }, [toMeRaw, byMeRaw, focusedRaw, approvalQueueRaw]);
  const focusedVisible = useMemo(
    () => (hideDone ? focusedTasks.filter(notDone) : focusedTasks),
    [focusedTasks, hideDone],
  );
  // Вопросы мне без ответа — свой источник: вопрос руководителю часто задают в чужой задаче,
  // которой нет ни в «Моих», ни в «Для всех».
  const { tasks: awaitingReplyList } = useAwaitingReply();
  const awaitingReplyTasks = useMemo(
    () => applyPatches(awaitingReplyList.map(asAssignedInboxBlockTask), patches),
    [awaitingReplyList, patches],
  );
  const replyFilterOn = replyOnly && !focusedMemberId;
  const visibleTasks = focusedMemberId
    ? focusedVisible
    : replyFilterOn
      ? awaitingReplyTasks
      : tab === 'toMe'
        ? toMeVisible
        : byMeVisible;
  // Ждём оба независимых источника (назначенные задачи + нижнюю доску), иначе быстрый endpoint
  // «Другим» успевал выбрать не ту стартовую вкладку до появления личных зеркал. Явный
  // сохранённый выбор пользователя при этом не перебиваем.
  useEffect(() => {
    if (loading || boardTasks === null || tabSelectionResolvedRef.current) return;
    // Дальнейшие обновления задач не должны самопроизвольно менять вкладку.
    tabSelectionResolvedRef.current = true;
    const mineShown = hideDoneRef.current ? toMeTasks.filter(notDone) : toMeTasks;
    const byMeShown = hideDoneRef.current
      ? byMeDisplayTasks.filter(notDone)
      : byMeDisplayTasks;
    setTab(mineShown.length === 0 && byMeShown.length > 0 ? 'byMe' : 'toMe');
  }, [loading, boardTasks, toMeTasks, byMeDisplayTasks]);
  const anyByMeFilter = filterTo !== null || filterProject !== null;
  // Опции фильтров — уникальные значения из СЫРОГО списка «Другим» (не из
  // отфильтрованного — иначе выбор значения выкидывал бы остальные из меню).
  const filterOptions = useMemo(() => {
    const to = new Map<string, string>();
    const projects = new Map<string, string>();
    // Берём объединённый список (делегированные + личные доски коллег), иначе коллеги,
    // у которых есть только личные задачи, не попадали бы в меню фильтров.
    for (const t of byMeDisplayTasks) {
      to.set(t.assignee.userId, t.assignee.displayName);
      // Подписываем ВЛАДЕЛЬЦЕМ входящих, а не ответственным: это разные люди, когда задача
      // из чужих личных назначена мне (раньше в меню светилось не то имя).
      projects.set(
        t.projectId,
        t.isInbox ? `Личные · ${t.inboxOwner?.displayName ?? '—'}` : t.projectName,
      );
    }
    const toArr = (m: Map<string, string>): { id: string; name: string }[] =>
      [...m.entries()]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    return { to: toArr(to), projects: toArr(projects) };
  }, [byMeDisplayTasks]);
  // Проект-фильтр сбрасываем, если проект исчез из данных (архив/удаление) — иначе вкладка
  // выглядела бы пустой без причины. Фильтр ответственного НЕ сбрасываем: клик по аватару
  // участника выставляет фильтр даже на того, у кого сейчас нет задач — держим выбор
  // активным и показываем пустое состояние. (Раньше сброс срабатывал сразу после клика по
  // участнику без задач → «фильтр сбрасывался, аватар не выделялся».)
  useEffect(() => {
    if (filterProject && !byMeDisplayTasks.some((t) => t.projectId === filterProject)) {
      setFilterProject(null);
    }
  }, [byMeDisplayTasks, filterProject]);
  // Группировку (проект/дата/дедлайн/приоритет) для СПИСКА делает чистый хелпер.
  // Направление = активная вкладка: влияет на подпись inbox-групп («Личные · кто/кому»).
  // Зона «В работе» — отдельная полка над колонками: то, чем человек занят сам.
  // Статус — 'manual' (ветка ВНЕ pipeline'а агента: Ralph такие задачи не берёт), а НЕ
  // 'in_progress': тот считается открытой работой диспетчера, и воркер выполнил бы задачу,
  // которую пользователь взял себе. Задачи полки ИСКЛЮЧЕНЫ из обычных групп, иначе одна
  // карточка висела бы в двух местах.
  // Поиск и срок — поверх вкладки/фильтров. Счётчики чипов считаем по задачам после поиска
  // (без учёта самого срока), иначе выбранный чип обнулял бы соседние.
  const today = ymd(startOfDay(new Date()));
  const normalizedQuery = query.trim().toLowerCase();
  const matchesContentFilters = useCallback(
    (task: InboxBlockTask) => matchesInboxQuery(task, normalizedQuery)
      && (!groupOnly || isFromGroup(task))
      && (!filesOnly || (task.attachmentCount ?? 0) > 0),
    [normalizedQuery, groupOnly, filesOnly],
  );
  const queriedTasks = useMemo(
    () => visibleTasks.filter(matchesContentFilters),
    [visibleTasks, matchesContentFilters],
  );
  // Приёмка руководителем (db/150). Состав полки зависит от роли, и это не косметика:
  //
  //  - ПРИНИМАЮЩИЙ видит очередь целиком — сумму обоих направлений, а не активной вкладки.
  //    Задачи на утверждении назначены исполнителям, поэтому на вкладке «Мои» их не бывает,
  //    и полка, привязанная к вкладке, оказывалась бы пустой ровно у того, кому она нужна.
  //  - ИСПОЛНИТЕЛЮ показываем ТОЛЬКО его собственные задачи. Раньше сюда попадали и чужие
  //    (из направления «Другим»): человек видел десятки карточек, которые не может ни
  //    принять, ни забрать — чужая очередь выдавалась за его собственную.
  //
  //  - НА ДОСКЕ СОТРУДНИКА полка показывает очередь ЭТОГО человека — источник и гейт см.
  //    в комментарии selectApprovalTasks (inboxBlockTasks.ts).
  //
  // Фильтры вкладок не применяем: очередь не должна прятаться за фильтром.
  const approvalTasksAll = useMemo(
    () =>
      selectApprovalTasks({ toMeTasks, byMeDisplayTasks, focusedTasks, queueTasks: approvalQueueTasks, focusedMemberId, isApprover }),
    [toMeTasks, byMeDisplayTasks, focusedTasks, approvalQueueTasks, focusedMemberId, isApprover],
  );
  const approvalQueried = useMemo(
    () => replyFilterOn
      ? awaitingReplyTasks.filter((task) => task.status === 'pending_approval' && matchesContentFilters(task))
      : approvalTasksAll.filter((task) => matchesContentFilters(task)
        && (focusedMemberId !== null || tab !== 'byMe' || (matchesByMeFilters(task) && (!hidePersonal || !isColleaguePersonal(task))))),
    [replyFilterOn, awaitingReplyTasks, approvalTasksAll, matchesContentFilters, focusedMemberId, tab, matchesByMeFilters, hidePersonal, isColleaguePersonal],
  );
  const { section, dueCounts, manual: inProgressTasks, approvals: approvalTasks, queue: groupedTasks } = useMemo(
    () => selectInboxView({ tasks: queriedTasks, approvals: approvalQueried, today, due, section: mobileSection, wide: isWide, workerEnabled }),
    [queriedTasks, approvalQueried, today, due, mobileSection, isWide, workerEnabled],
  );
  // У кого из людей есть сданная работа — фиолетовая точка на их аватаре (только тому,
  // кто принимает: исполнителю чужая очередь ни о чём не говорит).
  const peopleWithApproval = useMemo(
    () => new Set(isApprover ? approvalTasksAll.map((t) => t.assignee.userId) : []),
    [approvalTasksAll, isApprover],
  );
  // Канонический порядок проектов (как в сайдбаре) — чтобы колонки project-группировки
  // стояли на месте и не переезжали, когда задача уходит с доски.
  const projectOrder = useMemo(() => (allProjects ?? []).map((p) => p.id), [allProjects]);
  const groups = useMemo(
    // На чужой доске подписываем «Личные · <имя>» (направление 'byMe') — иначе колонка
    // называлась бы «Личные» и читалась как свои.
    () =>
      groupAssignedTasks(
        groupedTasks,
        grouping,
        new Date(),
        focusedMemberId ? 'byMe' : tab,
        projectOrder,
      ),
    [groupedTasks, grouping, tab, projectOrder, focusedMemberId],
  );
  // group/priority/created/taskType-группировки (buildFixed/groupByProject в
  // assignedGrouping.ts) выбрасывают опустевшую группу из массива сразу — колонка исчезала
  // скачком, соседние колонки прыгали влево. Держим её ещё EXIT_MS с exiting:true, схлопывая
  // CSS-ом (см. рендер ниже), а не framer-layout (на тач отключён осознанно).
  const displayGroups = useExitingListItems(groups, (g) => g.key, EXIT_MS, `${tab}:${focusedMemberId ?? ''}:${grouping}`);
  // Канбан блока — всегда РОВНО 3 колонки по времени (Без срока / На сегодня /
  // Будущее), независимо от выбранной группировки. Колонки всегда все три, даже пустые.
  const kanbanGroups = useMemo(
    () => groupAssignedByTime(groupedTasks, new Date()),
    [groupedTasks],
  );

  // === Мультивыделение по ВСЕМУ блоку (кнопка «Выделить» в шапке страницы) ===
  // Колонки блока — это либо 3 временных бакета (сортировка «по дедлайну»), либо группы
  // выбранной сортировки. Выделение работает одинаково в обоих раскладах.
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const anchorRef = useRef<string | null>(null); // якорь Shift-диапазона
  const selectionColumns = grouping === 'deadline' ? kanbanGroups : groups;
  // Bulk management uses the same server capability as individual controls.
  const columnSelectableGroups = selectionColumns.map((g) => g.items.filter((t) => t.canModify).map((t) => t.id));
  // Полки «На утверждении» и «В работе» — такие же участники выделения, как колонки: раньше
  // при включении режима они просто пропадали с экрана, и до этих задач массовые действия
  // было не достать вовсе. Идут первыми, потому что первыми же и нарисованы — порядок
  // важен для Shift-диапазона и протяжки мышью, которые считают по этому же списку.
  const selectableGroups = [
    approvalTasks.filter((t) => t.canModify).map((t) => t.id),
    inProgressTasks.filter((t) => t.canModify).map((t) => t.id),
    ...columnSelectableGroups,
  ];
  const selectionOrderedIds = selectableGroups.flat();
  const selectableIds = new Set(selectionOrderedIds);
  const taskById = useMemo(() => new Map(visibleTasks.map((t) => [t.id, t])), [visibleTasks]);
  // Выбранные в визуальном порядке колонок — их же получает панель действий.
  const orderedSelectedIds = selectionOrderedIds.filter((id) => selectedIds.has(id));

  const exitSelection = useCallback((): void => {
    onSelectionActiveChange?.(false);
  }, [onSelectionActiveChange]);
  // Режим выключили снаружи — выбор уходит вместе с ним.
  useEffect(() => {
    if (selectionActive) return;
    setSelectedIds((prev) => (prev.size === 0 ? prev : new Set()));
    anchorRef.current = null;
  }, [selectionActive]);

  const handleSelectToggle = (taskId: string, mods: SelectModifiers): void => {
    if (!selectableIds.has(taskId)) return;
    // Якорь мог указать на исчезнувшую карточку (refetch/SSE) — тогда начинаем диапазон
    // заново от кликнутой, иначе Shift навсегда деградировал бы в одиночный тогл.
    const anchor =
      anchorRef.current && selectableIds.has(anchorRef.current) ? anchorRef.current : null;
    setSelectedIds((prev) => nextSelection(prev, taskId, mods, selectionOrderedIds, anchor));
    anchorRef.current = nextAnchor(taskId, mods, anchor);
  };
  // «Все» / «Очистить» в шапке колонки — по СВОЕЙ колонке: объединяем/вычитаем, чтобы
  // не сносить выбор, набранный в соседних.
  const handleSelectAllIn = (ids: readonly string[]): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.add(id);
      return next;
    });
    anchorRef.current = null;
  };
  const handleSelectNoneIn = (ids: readonly string[]): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
    anchorRef.current = null;
  };

  // Данные шапки колонки по её порядковому номеру (selectableGroups идёт в том же
  // порядке, что и selectionColumns). null — режим выделения выключен. Возвращаем ЧИСТЫЕ
  // данные, без колбэков: замыкания, пишущие anchorRef, нельзя создавать в рендере
  // (react-hooks/refs) — сами обработчики передаются в JSX ссылками.
  const columnSelectionAt = (index: number): ColumnSelection | null => {
    if (!selectionActive) return null;
    // Индекс приходит от колонки, поэтому берём из колоночного списка, а не из общего
    // selectableGroups (там впереди ещё две полки).
    const ids = columnSelectableGroups[index] ?? [];
    return { count: ids.filter((id) => selectedIds.has(id)).length, ids };
  };

  // Протяжка мышью — тот же хук, что и на доске проекта (прокрас карточек под указателем).
  // В режиме выделения карточки блока не таскаются (см. DraggableTask), сенсоров на них
  // нет — жест наш целиком.
  const dragSelect = useDragSelect({
    enabled: selectionActive,
    orderedGroups: () => selectableGroups,
    getSelection: () => selectedIds,
    onPaint: (ids) => {
      const own = ids.filter((id) => selectableIds.has(id));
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

  // Esc выходит из режима. defaultPrevented пропускаем: открытый Radix-дропдаун/диалог
  // уже обработал Esc. Протяжка перехватывает Esc раньше (capture) и гасит только жест.
  useEffect(() => {
    if (!selectionActive) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) exitSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectionActive, exitSelection]);

  // Массовые действия веером по проектам (задачи блока — из разных проектов).
  const selectedRefs = orderedSelectedIds.flatMap((id) => {
    const t = taskById.get(id);
    return t ? [{ id, projectId: t.projectId }] : [];
  });
  // Плоская функция, не useCallback: чтение реестра DnD (ref) внутри мемоизации ловит
  // react-hooks/preserve-manual-memoization — так же устроены соседние handleToggled/
  // confirmDelete. Мемоизацию берёт на себя React Compiler.
  const refreshAfterBulk = async (): Promise<void> => {
    await refresh();
    onChanged?.();
  };
  const crossProjectBulk = useCrossProjectBulkActions({
    refs: selectedRefs,
    onAfter: refreshAfterBulk,
  });
  // Проект набора: одно значение — экспорт-дайджест (project-scoped) доступен;
  // несколько — панель его гасит.
  const selectedProjectIds = new Set(selectedRefs.map((r) => r.projectId));
  const bulkProjectId = selectedProjectIds.size === 1 ? [...selectedProjectIds][0] ?? null : null;

  // === Drag'ом между временными колонками меняем ДЕДЛАЙН (не статус). ===
  // Карточку тащит только тот, у кого есть права (`canModify`). 8px-порог у мыши — клик по
  // карточке (открыть drawer) и чекбоксу не превращается в драг. Touch с задержкой 220 мс —
  // на мобиле скролл ленты колонок остаётся, драг стартует по долгому тапу.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const [activeDrag, setActiveDrag] = useState<InboxBlockTask | null>(null);
  // Идёт ЛЮБОЙ drag общего контекста (в external-режиме — и карточки доски снизу):
  // кубики людей подсвечиваются как цели для обоих происхождений. activeDrag при этом
  // остаётся только для СВОИХ карточек (оверлей-пилюля и родная end-логика).
  const [dragActive, setDragActive] = useState(false);
  // Дроп в «Будущее» не применяет срок сразу — открывает всплывашку выбора (неделя / конец
  // месяца / конкретный день). null = закрыта.
  const [futureDrop, setFutureDrop] = useState<InboxBlockTask | null>(null);
  // Карточка, которую отложили свайпом влево: ждёт выбора нового срока.
  const [snoozeItem, setSnoozeItem] = useState<InboxBlockTask | null>(null);
  // Дроп на кубик ДРУГОГО участника не переназначает сразу — открывает подтверждение
  // В подтверждении видны текущий и новый ответственные. null = диалог закрыт.
  const [pendingReassign, setPendingReassign] = useState<{
    item: InboxBlockTask;
    member: SharedMember;
  } | null>(null);

  // Оптимистично проставить дедлайн задачи в обоих endpoint-списках.
  // Личное зеркало обновляется через useTasks нижней доски.
  const patchDeadlineLocal = useCallback((id: string, deadline: string | null): void => {
    const patch = (arr: readonly AssignedTask[]): AssignedTask[] =>
      arr.map((t) => (t.id === id ? { ...t, deadline } : t));
    setTasks(patch);
    setByMeTasks(patch);
  }, []);

  const applyDeadline = useCallback(
    async (item: InboxBlockTask, deadline: string | null): Promise<void> => {
      const prev = item.deadline ?? null;
      if (prev === deadline) return;
      patchDeadlineLocal(item.id, deadline); // оптимистично — карточка сразу переезжает
      try {
        await taskRepository.update(item.projectId, item.id, { deadline });
      } catch (e) {
        patchDeadlineLocal(item.id, prev); // откат при ошибке
        toast.error(`Не удалось изменить срок: ${(e as Error).message}`);
      }
    },
    [patchDeadlineLocal, taskRepository],
  );
  // Срок сменили жестом (бросок в колонку срока, «Будущее», «Отложить») — в тосте «Отменить».
  const applyDeadlineWithUndo = useCallback(
    async (item: InboxBlockTask, deadline: string | null, message: string): Promise<void> => {
      const prev = item.deadline ?? null;
      if (prev === deadline) return;
      await applyDeadline(item, deadline);
      toast(message, {
        action: { label: 'Отменить', onClick: () => void applyDeadline({ ...item, deadline }, prev) },
      });
    },
    [applyDeadline],
  );

  // Кубики людей: все участники проектов пространства (shared-members) — цель для
  // drag-назначения. Грузим один раз; себя список уже не содержит (сервер исключает).
  const [members, setMembers] = useState<readonly SharedMember[]>(known.members ?? []);
  const [membersLoading, setMembersLoading] = useState(known.members === null);
  // Имя на чипе человека: одного имени хватает, пока в пространстве нет тёзок.
  const shortLabels = useMemo(
    () => shortUserLabels(members.map((m) => ({ id: m.id, label: userLabel(m) }))),
    [members],
  );
  const loadMembers = useCallback(async (): Promise<void> => {
    try {
      setMembers(await projectRepository.listSharedMembersForScreen());
    } catch {
      /* The task list remains usable when members are unavailable. */
    } finally {
      setMembersLoading(false);
    }
  }, [projectRepository]);
  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);
  // A newer answer than the one shown arrived in the background (lists, people): re-read —
  // from memory now; only what changed re-renders. Scoped by topic so unrelated refreshes
  // (e.g. sidebar project list) don't churn the inbox board.
  useReadRefreshed(() => {
    if (latestRefreshInFlight.current === 0) void refresh(false, false);
  }, ['inbox']);
  useReadRefreshed(() => {
    const knownMembers = projectRepository.peekSharedMembers();
    if (knownMembers) setMembers(knownMembers);
  }, ['members']);
  // Сотрудник выпал из пространства (или роль перестала быть руководящей) — возвращаемся
  // к своим входящим, иначе блок завис бы на пустой чужой доске без выхода.
  useEffect(() => {
    if (focusedMemberId === null) return;
    if (!isWorkspaceLead || (!membersLoading && !members.some((m) => m.id === focusedMemberId))) {
      setFocusedMember(null);
    }
  }, [focusedMemberId, isWorkspaceLead, members, membersLoading, setFocusedMember]);

  // === Дроп карточек ДОСКИ в колонки-группы (план inbox-grouped-dnd) ===
  // Идёт drag именно с нижней доски: общий контекст активен, а карточка не наша.
  // Этим гейтятся фантомные колонки и подсветка колонок-групп как целей.
  const boardDragActive = dragActive && activeDrag === null;
  // Мои проекты — цели переноса (кроме инбокса и архивных). Для условия фантомной
  // колонки «Другой проект…»: она нужна, только если колонками видны не все проекты.
  const myProjects = useMemo(
    () => (allProjects ?? []).filter((p) => !p.isInbox && p.status !== 'archived'),
    [allProjects],
  );
  const phantomProjectNeeded =
    grouping === 'project' &&
    myProjects.some((p) => !groups.some((g) => !g.isInbox && g.key === p.id));
  // «Другой приоритет…» — только если из 5 бакетов (Срочно…Без приоритета) видны не все.
  const phantomPriorityNeeded =
    grouping === 'priority' &&
    PRIORITY_BUCKET_KEYS.some((k) => !groups.some((g) => g.key === k));

  // «Отменить» после смены ответственного — вернуть прежнего.
  const undoAssign = useCallback(
    async (item: InboxBlockTask, prevAssigneeId: string): Promise<void> => {
      try {
        await taskRepository.assign(item.projectId, item.id, prevAssigneeId);
        toast.success('Ответственный возвращён');
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        toast.error(`Не удалось вернуть ответственного: ${(e as Error).message}`);
      }
    },
    [taskRepository, refresh, onChanged],
  );

  // Назначить ответственного дропом на участника. Операция одна для любого
  // предыдущего ответственного и идемпотентна.
  const reassignTo = useCallback(
    async (item: InboxBlockTask, member: SharedMember): Promise<void> => {
      if (member.id === item.assignee.userId) return;
      const prevAssignee = item.assignee.userId;
      try {
        await taskRepository.assign(item.projectId, item.id, member.id);
        toast.success(`Ответственный — ${member.displayName}`, {
          action: { label: 'Отменить', onClick: () => void undoAssign(item, prevAssignee) },
        });
        // Не await: перерисовка списков не должна удерживать жест (см. setWorkStatus).
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        toast.error(`Не удалось переназначить: ${(e as Error).message}`);
      }
    },
    [taskRepository, refresh, onChanged, undoAssign],
  );

  // Забрать задачу себе — та же смена ответственного. В именованном проекте это
  // может сделать любой участник; Inbox дополнительно проверяет сервер.
  const reclaimToSelf = useCallback(
    async (item: InboxBlockTask): Promise<void> => {
      if (!user) return;
      if (item.assignee.userId === user.id) {
        toast.info('Задача уже назначена вам');
        return;
      }
      const prevAssignee = item.assignee.userId;
      try {
        await taskRepository.assign(item.projectId, item.id, user.id);
        toast.success('Теперь вы ответственный', {
          action: { label: 'Отменить', onClick: () => void undoAssign(item, prevAssignee) },
        });
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        toast.error(`Не удалось забрать: ${(e as Error).message}`);
      }
    },
    [user, taskRepository, refresh, onChanged, undoAssign],
  );

  // Отзыв задачи с утверждения самим исполнителем: «случайно нажал выполнено». Он же —
  // «Отменить» в тосте после сдачи работы. Оптимистичную правку снимаем сразу: иначе
  // карточка, сданная секунду назад, так и висела бы на полке приёмки.
  const withdrawApproval = useCallback(
    async (item: InboxBlockTask): Promise<void> => {
      dropPatch(item.id);
      try {
        await taskRepository.withdrawApproval(item.projectId, item.id);
        forget(item.id);
        toast.success('Задача снова в работе');
        await refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        toast.error(`Не удалось забрать: ${(e as Error).message}`);
      }
    },
    [taskRepository, forget, refresh, onChanged, dropPatch],
  );

  // Вернуть задаче прежний статус — действие «Отменить» в тосте после жеста.
  const restoreStatus = useCallback(
    async (item: InboxBlockTask, status: TaskStatus): Promise<void> => {
      setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status }));
      try {
        await taskRepository.move(item.projectId, item.id, {
          targetStatus: status,
          beforeTaskId: null,
          afterTaskId: null,
        });
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        dropPatch(item.id);
        toast.error(`Не удалось отменить: ${(e as Error).message}`);
      }
    },
    [taskRepository, refresh, onChanged, dropPatch],
  );

  // Отметка «готово» с кнопки/чекбокса/ПКМ на карточке: оптимистично патчим статус СРАЗУ,
  // чтобы карточка исчезла из списка в React-состоянии сразу после анимации (не дожидаясь
  // полного refresh() и не позволяя параллельному refresh() или таймеру playTaskExit вернуть её).
  // После ответа сервера сверяем статус с фактическим (для общих проектов правило приёмки
  // может отличаться от текущего пространства).
  const moveTaskDone = useCallback(
    async (item: InboxBlockTask, input: MoveTaskInput): Promise<Task> => {
      const optimisticStatus: TaskStatus =
        input.targetStatus === 'done'
          ? approvalEnabled && !isApprover
            ? 'pending_approval'
            : 'done'
          : input.targetStatus;
      setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: optimisticStatus }));
      try {
        const updated = await taskRepository.move(item.projectId, item.id, input);
        if (updated.status !== optimisticStatus) {
          setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: updated.status }));
        }
        return updated;
      } catch (e) {
        dropPatch(item.id);
        throw e;
      }
    },
    [approvalEnabled, isApprover, taskRepository, dropPatch],
  );

  // «Готово» броском на нижнюю полосу. Там, где работу принимает руководитель, сервер
  // переводит 'done' исполнителя в 'pending_approval' — показываем сразу итоговый статус,
  // иначе оптимистичная правка разошлась бы с ответом сервера и не снялась.
  const completeTask = useCallback(
    async (item: InboxBlockTask): Promise<void> => {
      if (!item.canModify || item.status === 'done') return;
      const shownStatus: TaskStatus = approvalEnabled && !isApprover ? 'pending_approval' : 'done';
      setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: shownStatus }));
      try {
        const updated = await taskRepository.move(item.projectId, item.id, {
          targetStatus: 'done',
          beforeTaskId: null,
          afterTaskId: null,
        });
        const actualStatus = updated.status;
        if (actualStatus !== shownStatus) {
          setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: actualStatus }));
        }
        celebrate(item.id);
        toast.success(actualStatus === 'done' ? 'Готово' : 'Отправлена на утверждение', {
          description: plainTaskTitle(item.description ?? '') || undefined,
          duration: 8000,
          action: {
            label: 'Отменить',
            onClick: () => {
              forget(item.id);
              void (actualStatus === 'done'
                ? taskRepository
                    .move(item.projectId, item.id, {
                      targetStatus: item.status,
                      beforeTaskId: null,
                      afterTaskId: null,
                      restore: true,
                    })
                    .then(() => {
                      dropPatch(item.id);
                      void refresh();
                      onChanged?.(item.projectId);
                    })
                    .catch((err: unknown) => {
                      toast.error(`Не удалось отменить: ${(err as Error).message}`);
                    })
                : withdrawApproval(item));
            },
          },
        });
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        dropPatch(item.id);
        toast.error(`Не удалось: ${(e as Error).message}`);
      }
    },
    [approvalEnabled, isApprover, taskRepository, celebrate, forget, dropPatch, refresh, onChanged, withdrawApproval],
  );

  // Перенос задачи в другой проект — бросок карточки на колонку проекта. Права проверяет
  // сервер (из личных — только владелец, из проекта — право переноса).
  const moveToProject = useCallback(
    async (item: InboxBlockTask, targetProjectId: string): Promise<void> => {
      const target = (allProjects ?? []).find((p) => p.id === targetProjectId);
      try {
        await taskRepository.assignToProject(item.projectId, item.id, targetProjectId);
        toast.success(target?.isInbox ? 'Перенесли в «Личные»' : `Перенесли в «${target?.name ?? 'проект'}»`, {
          description: plainTaskTitle(item.description ?? '') || undefined,
        });
        void refresh();
        onChanged?.(item.projectId === inboxProjectId || targetProjectId === inboxProjectId ? inboxProjectId : item.projectId);
      } catch (e) {
        toast.error(`Не удалось перенести: ${(e as Error).message}`);
      }
    },
    [allProjects, inboxProjectId, taskRepository, refresh, onChanged],
  );

  // Вспышка полки «В работе»: `key` растёт на каждое взятие задачи (булев флаг не дал бы
  // перезапустить анимацию на второй задаче подряд), `id` — какую карточку подсветить.
  const [workFlash, setWorkFlash] = useState<{ id: string; key: number } | null>(null);

  // Взять в работу / убрать из работы. 'manual' — «делаю руками», агент такие задачи
  // никогда не подхватывает; backlog — «Черновики», нейтральное «не занимаюсь сейчас».
  // Возврат НЕ в todo: в личных входящих это колонка «Воркер», задачу забрал бы Ralph.
  // 'todo' — только явная кнопка «Передать воркеру» на проектной карточке очереди.
  const setWorkStatus = useCallback(
    async (item: InboxBlockTask, next: 'manual' | 'backlog' | 'todo', runMode?: RunMode): Promise<void> => {
      if (item.status === next) return;
      // Карточка переезжает на полку сразу, ещё до ответа сервера — иначе после дропа она
      // секунду висит на старом месте и жест читается как неудавшийся.
      setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: next }));
      // Вспышка полки — тоже сразу: она подтверждает жест, а не ответ сервера.
      if (next === 'manual') setWorkFlash((prev) => ({ id: item.id, key: (prev?.key ?? 0) + 1 }));
      try {
        // Режим из меню «Передать воркеру» — до постановки в очередь (диспетчер читает задачу).
        if (next === 'todo' && runMode && runMode !== item.runMode) {
          await taskRepository.update(item.projectId, item.id, { runMode });
        }
        await taskRepository.move(item.projectId, item.id, {
          targetStatus: next,
          beforeTaskId: null,
          afterTaskId: null,
        });
        // Отмена из тоста возвращает прежний статус: жест мог быть промахом.
        const prev = item.status;
        const message = next === 'manual' ? 'Взята в работу' : next === 'todo' ? 'Передана воркеру' : 'Вернули в очередь';
        toast.success(message, {
          description: plainTaskTitle(item.description ?? '') || undefined,
          duration: 8000,
          action: { label: 'Отменить', onClick: () => void restoreStatus(item, prev) },
        });
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        dropPatch(item.id);
        toast.error(`Не удалось: ${(e as Error).message}`);
      }
    },
    [taskRepository, refresh, onChanged, dropPatch, restoreStatus],
  );

  // Отправить свою задачу на приёмку жестом. Явный 'pending_approval' сервер пропускает
  // без подмены (подмена срабатывает только на 'done'), а уведомление принимающему шлёт
  // сам MoveTask — отдельного вызова не нужно.
  const sendToApproval = useCallback(
    async (item: InboxBlockTask): Promise<void> => {
      // Как и на остальных полках: карточка на месте назначения сразу, сеть — фоном.
      setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: 'pending_approval' }));
      // Сдать работу жестом — то же закрытие, что и кнопкой «готово»: обе ведут в
      // 'pending_approval', и сервер считает этот статус выполненным наравне с 'done'
      // (countTasksCompletedByActorSince). Значит и пилюля «выполнено сегодня» обязана
      // расти одинаково — раньше у дропа она молчала до ближайшего обновления.
      celebrate(item.id);
      try {
        await taskRepository.move(item.projectId, item.id, {
          targetStatus: 'pending_approval',
          beforeTaskId: null,
          afterTaskId: null,
        });
        toast.success('Отправлена на утверждение', {
          description: plainTaskTitle(item.description ?? '') || undefined,
          duration: 8000,
          action: { label: 'Отменить', onClick: () => void withdrawApproval(item) },
        });
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        // Оптимистичный celebrate обязателен к откату на ошибке — иначе локальная цифра
        // навсегда разъедется с серверной (контракт useCompletedToday).
        forget(item.id);
        dropPatch(item.id);
        toast.error(`Не удалось отправить на утверждение: ${(e as Error).message}`);
      }
    },
    [taskRepository, refresh, onChanged, dropPatch, celebrate, forget, withdrawApproval],
  );

  // Приёмка: принять работу (→ done) или вернуть исполнителю (→ in_progress). Сервер
  // пустит в done только руководителя/владельца — кнопки видит тот, кому это доступно,
  // но окончательное слово всё равно за гейтом в MoveTask.
  // Возврат работы требует объяснения (сервер отклонит пустое) — держим цель в состоянии
  // и открываем диалог, вместо мгновенного переноса.
  const [rejectTarget, setRejectTarget] = useState<InboxBlockTask | null>(null);

  // Сама сетевая мутация, БЕЗ конфетти/анимации — их ведёт ApprovalItemCard (уход карточки
  // через lib/taskExitFx, тот же, что у «выполнено» на AcceptedCard). Раньше конфетти и тост стреляли
  // сразу по ответу сервера, а карточка ждала ещё refresh() (3 GET) + onChanged() (ещё
  // GET) — ощущалось как «нажал, и ничего не произошло». Теперь карточка скрывается
  // локально ДО того, как эта функция вообще вызвана (после 500мс анимации), а refresh()
  // здесь — фоновая сверка снимка, её не ждём.
  const acceptApproval = useCallback(
    async (item: InboxBlockTask): Promise<void> => {
      setPatches((prev) => withPatch(prev, item.id, { kind: 'status', status: 'done' }));
      try {
        await taskRepository.move(item.projectId, item.id, {
          targetStatus: 'done',
          beforeTaskId: null,
          afterTaskId: null,
        });
        toast.success('Задача принята');
        void refresh();
        onChanged?.(item.projectId);
      } catch (e) {
        dropPatch(item.id);
        throw e;
      }
    },
    [taskRepository, dropPatch, refresh, onChanged],
  );

  // Без useCallback: колбэк закрывает диалог через сеттер, а мемоизировать его незачем —
  // он уходит в один диалог, а не в мемоизированный список карточек.
  const rejectApproval = async (
    item: InboxBlockTask,
    comment: string,
    files: readonly File[],
    replyToCommentId: string | null,
  ): Promise<void> => {
    try {
      const result = await taskRepository.rejectApproval(item.projectId, item.id, comment, { replyToCommentId });
      // Вложения — в ТОТ ЖЕ комментарий, что создал возврат: причина и скриншот приходят
      // исполнителю одним сообщением. Падение загрузки не откатывает сам возврат — задача
      // уже вернулась в работу, и молча «отменить» это было бы хуже, чем сказать про файл.
      for (const file of files) {
        try {
          await taskRepository.uploadCommentAttachment(item.projectId, item.id, result.comment.id, file);
        } catch (err) {
          toast.error(`Не удалось приложить ${file.name}: ${(err as Error).message}`);
        }
      }
      if (result.returned) {
        forget(item.id);
        toast.success('Задача возвращена исполнителю');
      } else {
        toast.error('Комментарий отправлен, но задачу вернуть не удалось');
      }
      setRejectTarget(null);
      await refresh();
      onChanged?.(item.projectId);
    } catch (e) {
      toast.error(`Не удалось: ${(e as Error).message}`);
    }
  };

  const handleDragStart = (e: DragStartEvent): void => {
    merge.finishDrag();
    setDragActive(true);
    const it = e.active.data.current?.item as InboxBlockTask | undefined;
    if (it) setActiveDrag(it);
  };
  // Слияние задач-дублей: какую карточку держат над серединой другой (≥500 мс).
  const handleDragMove = (e: DragMoveEvent): void => {
    const moving = e.active.data.current?.item as InboxBlockTask | undefined;
    const point = dropPoint(e.activatorEvent, e.delta);
    if (moving && point) merge.trackDrag(moving.id, point.x, point.y);
  };
  const handleDragEnd = (e: DragEndEvent): void => {
    setActiveDrag(null);
    setDragActive(false);
    // Бросок на «раскрытую» карточку — слияние (окно подтверждения), а не дроп в колонку.
    const mergeTargetId = merge.finishDrag();
    const dragged = e.active.data.current?.item as InboxBlockTask | undefined;
    if (mergeTargetId && dragged && mergeTargetId !== dragged.id) {
      const target = byMeDisplayTasks.find((t) => t.id === mergeTargetId);
      if (target) {
        merge.request(toMergeInfo(dragged, dragged.projectName), toMergeInfo(target, target.projectName));
        return;
      }
    }
    const over = e.over;
    const data = over?.data.current as
      | {
          type?: string;
          bucket?: string;
          member?: SharedMember;
          status?: 'manual' | 'backlog';
          grouping?: string;
          projectId?: string;
        }
      | undefined;
    const item = e.active.data.current?.item as InboxBlockTask | undefined;
    if (!over || !item || !data) return;
    // Бросок на полосу «Готово» внизу экрана — закрыть задачу.
    if (data.type === 'done') {
      void completeTask(item);
      return;
    }
    // Карточка прилетит в новое место из точки, где её отпустили (lib/dropLanding).
    rememberDrop(item.id, dropPoint(e.activatorEvent, e.delta));
    // Бросок на колонку другого проекта — перенести задачу в этот проект.
    if (data.type === 'group' && data.grouping === 'project' && data.projectId) {
      if (item.canModify && item.projectId !== data.projectId) {
        void moveToProject(item, data.projectId);
      }
      return;
    }
    // Дроп в полку «В работе» (и обратно в колонки — тем же типом).
    if (data.type === 'work' && data.status) {
      void setWorkStatus(item, data.status);
      return;
    }
    // Дроп в полку «На утверждении»: сдать свою работу. Предикат повторяем и здесь —
    // disabled на цели защищает от промаха мышью, но не от гонки состояний.
    if (data.type === 'approval') {
      if (canSendToApproval(item, user?.id ?? null)) void sendToApproval(item);
      return;
    }
    // Дроп на кубик человека → сменить ответственного с подтверждением. Дроп на СВОЙ
    // кубик → забрать себе сразу.
    if (data.type === 'user' && data.member) {
      if (user && data.member.id === user.id) void reclaimToSelf(item);
      // Дроп на кубик текущего ответственного — менять не на кого, но тихо не проглатываем:
      // сообщаем тостом, что задача уже у него (не открываем зря подтверждение).
      else if (data.member.id === item.assignee.userId)
        toast.info(`Задача уже у ${data.member.displayName}`);
      else setPendingReassign({ item, member: data.member });
      return;
    }
    if (data.type !== 'bucket') return;
    // Дроп в свою же колонку — no-op (не дёргаем сервер и не открываем зря всплывашку).
    const today = ymd(startOfDay(new Date()));
    const cur = item.deadline == null ? 'none' : item.deadline <= today ? 'today' : 'future';
    if (cur === data.bucket) return;
    if (data.bucket === 'none') void applyDeadlineWithUndo(item, null, 'Срок снят');
    else if (data.bucket === 'today') void applyDeadlineWithUndo(item, today, 'Срок — сегодня');
    else if (data.bucket === 'future') setFutureDrop(item); // всплывашка выбора срока
  };
  // Отмена drag'а (Esc/потеря захвата): гасим оверлей и подсветку кубиков.
  const handleDragCancel = (): void => {
    setActiveDrag(null);
    setDragActive(false);
    merge.finishDrag();
  };

  // Высота строки людей (их число и перенос имён) — для скелетона следующей загрузки.
  const inboxHeadRef = useRef<HTMLDivElement>(null);
  const inboxReady = !(loading || membersLoading || boardTasks === null);
  useRememberSkeletonSize('inbox', 'inbox-head', [inboxHeadRef], [isWide, inboxReady, loadError]);
  // Телефон: при смене вкладки «Мои / Все / человек» папка перелетает от прежней вкладки к
  // новой на двух пружинах (передний край убегает, задний догоняет) и срастается с панелью;
  // у вкладок своя подложка — индикатор виден только в полёте (glide).
  const folderGlideRef = useRef<HTMLSpanElement>(null);
  const whoKey = [inboxReady, isWide, tab, focusedMemberId ?? '', filterTo ?? ''].join('|');
  useLiquidIndicator({
    containerRef: inboxHeadRef,
    indicatorRef: folderGlideRef,
    activeSelector: '.pf-folder-tab[data-active]',
    activeKey: whoKey,
    glide: true,
  });
  // Содержимое под лентой при смене вкладки или раздела входит с коротким размытием и
  // сдвигом по ходу переключения (влево/вправо — куда ушла вкладка).
  const phoneContentRef = useRef<HTMLDivElement>(null);
  const swapOrderRef = useRef<{ who: number; section: string } | null>(null);
  const personId = focusedMemberId ?? (tab === 'byMe' ? filterTo : null);
  const whoIndex = personId ? 2 + Math.max(0, members.findIndex((m) => m.id === personId)) : tab === 'byMe' ? 1 : 0;
  useLayoutEffect(() => {
    if (isWide || !inboxReady) {
      swapOrderRef.current = null;
      return;
    }
    const previous = swapOrderRef.current;
    swapOrderRef.current = { who: whoIndex, section };
    if (!previous) return;
    if (previous.who !== whoIndex) swapIn(phoneContentRef.current, whoIndex > previous.who ? 1 : -1);
    else if (previous.section !== section) swapIn(phoneContentRef.current, section === 'queue' ? 1 : -1);
  }, [isWide, inboxReady, whoIndex, section]);

  // Пока грузится — заголовок страницы уже на месте, под ним скелетон доски: при появлении
  // данных строка заголовка не «прыгает».
  if (!inboxReady) {
    return (
      <section id={regionId} className="flex flex-col gap-3">
        <InboxLoadingLayout heading={heading} compactHeading={compactHeading} />
      </section>
    );
  }

  // Быстрое действие карточки очереди: «Взять в работу» — то же, что перетащить её в
  // «В работе» (статус 'manual', агент такие не берёт). Не предлагаем там, где задачей уже
  // занят воркер (в работе / ждёт уточнения), и для закрытой или сданной.
  if (loadError) return <section className="space-y-4">{heading}
    <p className="text-sm text-muted-foreground">Не удалось загрузить задачи этого пространства.</p>
    <Button variant="outline" onClick={() => { setLoading(true); void refresh().finally(() => setLoading(false)); }}>Повторить</Button>
  </section>;

  const canTake = (item: InboxBlockTask): boolean => item.canModify && canTakeToManual(item.status);
  const takeToWorkAction = (item: InboxBlockTask): React.ReactNode =>
    canTake(item) ? (
      <TaskActionButton
        icon="play"
        tone="manual"
        label="Взять в работу"
        onClick={() => void setWorkStatus(item, 'manual')}
      />
    ) : null;
  // «Передать воркеру» — только проектные задачи очереди: полки «В работе»/«На утверждении»
  // рендерят свои действия, а в «Личных» колонка «Воркер» не для этого.
  const canHandOff = (item: InboxBlockTask): boolean =>
    workerHandoffAvailable && item.canModify && !item.isInbox && canSendToWorker(item.status);
  const workerHandoffAction = (item: InboxBlockTask): React.ReactNode =>
    canHandOff(item) ? (
      <WorkerHandoffMenu
        runMode={item.runMode}
        className={taskActionClass()}
        tone="primary"
        onPick={(mode) => void setWorkStatus(item, 'todo', mode)}
      >
        <TaskActionIcon name="worker" />
      </WorkerHandoffMenu>
    ) : null;
  // Свайп вправо на тач-экране — «дальше по процессу»: карточка очереди → в работу; карточка
  // «В работе» → на утверждение (своя, где работу принимает руководитель) или в готово.
  const queueSwipe = (item: InboxBlockTask): SwipeAction | null =>
    !selectionActive && canTake(item)
      ? { label: 'Взять в работу', tone: 'manual', onCommit: () => void setWorkStatus(item, 'manual') }
      : null;
  // Свайп влево по карточке очереди — «Отложить»: выбор нового срока (завтра / неделя /
  // месяц / день), карточка переезжает в свою колонку срока, в тосте — «Отменить».
  const queueSnooze = (item: InboxBlockTask): SwipeAction | null =>
    !selectionActive && item.canModify && item.status !== 'done'
      ? { label: 'Отложить', tone: 'snooze', onCommit: () => setSnoozeItem(item) }
      : null;
  const manualSwipe = (item: InboxBlockTask): SwipeAction | null => {
    if (selectionActive || !item.canModify) return null;
    // Карточка уходит с полки «В работе»: та же анимация ухода, что у кнопки «готово».
    if (approvalEnabled && canSendToApproval(item, user?.id ?? null)) {
      return {
        label: 'На утверждение',
        tone: 'approval',
        onCommit: () => void playTaskExit(item.id, 'complete').then(() => sendToApproval(item)),
      };
    }
    return {
      label: 'Готово',
      tone: 'done',
      onCommit: () => void playTaskExit(item.id, 'complete').then(() => completeTask(item)),
    };
  };
  // Карточка очереди — одна разметка для колонок на десктопе и групп на телефоне.
  const renderQueueCard = (
    item: InboxBlockTask,
    ghost: boolean,
    opts: { showCreatedAt?: boolean; hideProjectLabel?: boolean } = {},
  ): React.ReactNode => {
    const swipe = ghost ? null : queueSwipe(item);
    const snooze = ghost ? null : queueSnooze(item);
    const card = (
      <AcceptedCard
        item={item}
        open={!ghost && drawerTask?.id === item.id}
        onOpen={() => setDrawerTask(item)}
        onChanged={() => handleToggled(item.projectId)}
        onMoveDone={(input) => moveTaskDone(item, input)}
        onDelete={() => handleDelete(item)}
        extraActions={
          <>
            {takeToWorkAction(item)}
            {workerHandoffAction(item)}
          </>
        }
        showCreatedAt={opts.showCreatedAt ?? false}
        hideProjectLabel={opts.hideProjectLabel ?? false}
        selecting={selectionActive}
        selected={selectedIds.has(item.id)}
        onSelectToggle={handleSelectToggle}
      />
    );
    return (
      <DraggableTask
        key={item.id}
        item={item}
        disabled={!item.canModify || ghost}
        selecting={selectionActive}
        // Призрак (useExitingListItems) держит старый снимок карточки, пока доигрывает
        // схлопывание, — dnd-id суффиксуется, чтобы не затереть живую (см. draggableTaskId).
        ghost={ghost}
      >
        {swipe || snooze ? (
          <SwipeToAct action={swipe} back={snooze} disabled={dragActive}>
            {card}
          </SwipeToAct>
        ) : (
          card
        )}
      </DraggableTask>
    );
  };

  // Блок пуст, когда пусто В ОБЕИХ вкладках (с учётом hide-done). Открытая доска сотрудника
  // держит блок на экране, даже если своих задач нет вовсе, — иначе руководитель кликнул бы
  // по кубику и зона исчезла бы у него из-под рук. По той же причине руководителю с пустыми
  // входящими зона показывается ради самих людей: без них инструмент «открыть входящие
  // сотрудника» ему просто негде взять (тот же приём, что и с полкой приёмки).
  const hasAny =
    toMeVisible.length > 0 ||
    byMeVisibleAll.length > 0 ||
    focusedMemberId !== null ||
    (isWorkspaceLead && members.length > 0);
  // Единая кнопка «Фильтры»: сортировка (когда есть задачи) + скрыть-выполненные (всегда) +
  // фильтры ответственного/проекта (только вкладка «Для всех»).
  const hasLocalFilters =
    normalizedQuery !== '' || due !== null || filterTo !== null || filterProject !== null || replyFilterOn || groupOnly || filesOnly;
  // «Требуют ответа» сбрасывает срок и открывает раздел, где лежат эти задачи.
  const toggleReplyOnly = (): void => {
    if (replyOnly) {
      setReplyOnly(false);
      return;
    }
    setReplyOnly(true);
    setDue(null);
    if (isWide) return;
    const matchingReplies = awaitingReplyTasks.filter(matchesContentFilters);
    const inNow = matchingReplies.some((t) => t.status === 'pending_approval' || isHandWork(t, workerEnabled));
    const inQueue = matchingReplies.some((t) => t.status !== 'pending_approval' && !isHandWork(t, workerEnabled));
    if (section === 'now' && !inNow && inQueue) setMobileSection('queue');
    else if (section === 'queue' && !inQueue && inNow) setMobileSection('now');
  };
  const changeDue = (next: DueKind | null): void => {
    setDue(next);
    if (next !== null) setReplyOnly(false);
  };
  const resetFilters = (): void => {
    setQuery('');
    setSearchOpen(false);
    setDue(null);
    setReplyOnly(false);
    setGroupOnly(false);
    setFilesOnly(false);
    setFilterTo(null);
    setFilterProject(null);
  };
  // Колонка «В работе» = полка приёмки + «В работе». Приёмку видит и рядовой исполнитель:
  // это единственная цель дропа для «сдать первую задачу» жестом. В режиме выделения пустые
  // полки прячем: тащить в них нечего, а подсказка «перетащите сюда» врала бы.
  const filtersPopover = (
    <InboxFiltersPopover
      showSort={hasAny}
      // Фильтры «кому/проект» — про вкладку «Для всех»; на чужой доске фильтровать нечего.
      showFilters={hasAny && !focusedMemberId && tab === 'byMe' && byMeDisplayTasks.length > 0}
      grouping={grouping}
      onGroupingChange={handleGroupingChange}
      hideDone={hideDone}
      onHideDoneChange={onHideDoneChange}
      // «Скрыть личные» — только там, где личные доски коллег реально мешают.
      showHidePersonal={!focusedMemberId && tab === 'byMe'}
      hidePersonal={hidePersonal}
      onHidePersonalChange={handleHidePersonalChange}
      options={filterOptions}
      to={filterTo}
      project={filterProject}
      onTo={setFilterTo}
      onProject={setFilterProject}
      taskFilters={[
        { label: 'Из групп Telegram', active: groupOnly, onToggle: () => setGroupOnly((on) => !on) },
        { label: 'С файлами', active: filesOnly, onToggle: () => setFilesOnly((on) => !on) },
      ]}
      onResetFilters={() => {
        setFilterTo(null);
        setFilterProject(null);
      }}
    />
  );

  const subtitleBase = focusedMember
    ? 'Все задачи сотрудника по пространству — открыты вам как руководителю'
    : tab === 'toMe'
      ? 'Ваши задачи и то, что ждёт вашего решения'
      : 'Задачи других участников';
  // Пустая видимая вкладка: сначала честно про фильтры, затем про скрытые done
  // (непустой СЫРОЙ список без фильтров = всё выполнено и скрыто Eye-toggle'ом),
  // и только при реально пустых данных — «ничего нет».
  const emptyText = focusedMember
    ? // Сервер (ListMemberTasksForLead) уже не отдаёт done — ветки «выполнены и скрыты»
      // здесь быть не может, hideDone/notDone на этом списке всегда no-op.
      'У сотрудника пока нет незавершённых задач'
    : tab === 'toMe'
      ? toMeTasks.length > 0
        ? 'Все задачи выполнены и скрыты («Скрыть выполненные»)'
        : 'Назначенных вам задач пока нет'
      : byMeDisplayTasks.length === 0
        ? 'Задач пока нет'
        : anyByMeFilter && !byMeDisplayTasks.some(matchesByMeFilters)
          ? 'Под выбранные фильтры ничего не попадает'
          : // Фильтрам (если есть) в СЫРОМ списке что-то соответствует, но видимых нет —
            // значит, спрятал Eye-toggle, и говорим про него, а не виним фильтры.
            'Все подходящие задачи выполнены и скрыты («Скрыть выполненные»)';

  // «Мои / Все» или заголовок чужой доски (режим руководителя).
  // Телефон: «Мои / Все» — плитки той же геометрии, что аватары людей (44px и подпись под
  // ними), и стоят на месте всегда. Выбранный человек отмечается обводкой своего аватара;
  // широкий чип «Задачи · Имя ×» на месте вкладок сдвигал всю ленту (жалоба владельца 22.11).
  // Вернуться к своим — нажать «Мои» или «Все».
  // Папка на телефоне — одна выбранная вкладка: открыт человек (доска сотрудника или фильтр
  // «кому» на «Все») — выбрана его вкладка, а не «Мои / Все»; нажатие «Мои / Все» его снимает.
  const personFolder = focusedMember !== null || (tab === 'byMe' && filterTo !== null);
  const tabsOrFocus = !isWide ? (
    <AssigneeTabs
      className="shrink-0"
      compact
      memberBoard={focusedMember !== null}
      tab={personFolder ? null : tab}
      onChange={(next) => {
        if (focusedMember) setFocusedMember(null);
        if (filterTo !== null) setFilterTo(null);
        handleTabChange(next);
      }}
      toMeCount={toMeVisible.length}
      byMeCount={byMeVisible.length}
    />
  ) : focusedMember ? (
    // Режим чужой доски заменяет вкладки заголовком с именем: вкладки «Мои/Для всех»
    // тут не про что — показывается одна конкретная доска. Возврат — ×.
    <div className={cn(SCOPE_CHIP_CLASS, SCOPE_CHIP_ON_CLASS, 'max-w-full gap-1 pe-0 md:pe-0.5')}>
      <span className="min-w-0 truncate">Задачи · {focusedMember.displayName}</span>
      <span className="shrink-0 font-medium tabular-nums opacity-70">{focusedVisible.length}</span>
      <button
        type="button"
        onClick={() => setFocusedMember(null)}
        aria-label="Вернуться к своим входящим"
        title="Вернуться к своим входящим"
        className="grid size-11 shrink-0 place-items-center rounded-md opacity-80 transition-opacity hover:opacity-100 md:size-6"
      >
        <X className="size-3.5" />
      </button>
    </div>
  ) : (
    <AssigneeTabs
      className="shrink-0"
      tab={tab}
      onChange={handleTabChange}
      toMeCount={toMeVisible.length}
      // #3: счётчик «Все» = РЕАЛЬНО отрисованный список (с учётом фильтров от/кому/
      // проект), а не сырой byMeVisibleAll — иначе при активном фильтре число на вкладке
      // расходилось с количеством видимых карточек («неверное количество»).
      byMeCount={byMeVisible.length}
    />
  );
  // Люди — участники пространства: бросить задачу — назначить, клик — их задачи. В покое —
  // ровный ряд чипов той же высоты, что «Мои / Все» (десктоп: аватар с именем; телефон:
  // аватар, имя раскрывается у выбранного), во время перетаскивания — крупные плитки с
  // именем: в маленький аватар трудно попасть (задача 3a36e7e8). Своя плитка «Себе»
  // (бросить — забрать себе) нужна только как цель броска, поэтому в покое её нет: «мои
  // задачи» — это чип «Мои» слева.
  const people =
    members.length > 0 || (user && dragActive) ? (
      // Phone at rest: one ribbon that scrolls sideways. While dragging, tiles wrap so every
      // drop target is visible.
      <div
        role="group"
        aria-label="Люди"
        className={cn(
          'flex items-center',
          dragActive ? 'max-w-full flex-wrap gap-2' : isWide ? 'w-max gap-1.5' : 'w-max items-start gap-0.5',
        )}
      >
        {user && dragActive && <SelfDropTile user={user} />}
        {members.map((m) => (
          <UserCube
            key={m.id}
            member={m}
            workload={workload.get(m.id)}
            shortLabel={shortLabels.get(m.id) ?? userLabel(m)}
            compact={!isWide}
            dragging={dragActive}
            hasApproval={peopleWithApproval.has(m.id)}
            // Руководитель/владелец: клик открывает личные входящие сотрудника (на любой
            // вкладке). Остальным остаётся прежний клик-фильтр «кому» на «Для всех»
            // (спека 2026-07-13); руководителю тот же фильтр доступен в меню «Фильтры».
            // На «Мои» без обеих ролей пропы не передаём — аватар только drop-цель.
            {...(isWorkspaceLead
              ? {
                  filterActive: focusedMemberId === m.id,
                  onToggleFilter: () =>
                    setFocusedMember(
                      focusedMemberId === m.id ? null : { userId: m.id, displayName: userLabel(m) },
                    ),
                  hint: 'нажмите, чтобы открыть его входящие',
                }
              : tab === 'byMe'
                ? {
                    filterActive: filterTo === m.id,
                    onToggleFilter: () => setFilterTo((prev) => (prev === m.id ? null : m.id)),
                    hint: 'нажмите, чтобы показать его задачи',
                  }
                : {})}
          />
        ))}
      </div>
    ) : null;

  // Строка управления (дизайн C4): заголовок, «Мои / Все», люди, поиск, фильтры и действия
  // страницы — одной строкой над доской; чьи задачи и люди читаются как одна лента «кто».
  // Телефон: заголовок с иконками (фильтры, выделение) — первой строкой; под ней лента
  // «кто»: чипы «Мои / Все» стоят на месте, люди листаются вбок и растворяются у края.
  // Поле поиска появляется по лупе (и остаётся, пока в нём есть текст).
  const searchVisible = searchOpen || query !== '';
  // Поиск и действия страницы — одна группа у правого края строки сроков (десктоп): первая
  // строка целиком отдана «кто» (заголовок, «Мои / Все», люди). Раньше группа стояла в первой
  // строке и при команде из 5+ человек уезжала отдельной строкой — шапка росла до трёх строк.
  const searchGroup = (
    <div className="ms-auto flex shrink-0 items-center gap-1">
      {hasAny && <InboxSearch value={query} onChange={setQuery} className="me-1 w-44 2xl:w-60" />}
      <div className="flex shrink-0 items-center gap-1">
        {filtersPopover}
        {actions}
      </div>
    </div>
  );
  // Телефон: сброс фильтров, «Фильтры» и действия страницы — значками.
  const phoneTools = (
    <>
      {hasLocalFilters && <button type="button" onClick={resetFilters} aria-label="Сбросить фильтры" title="Сбросить фильтры"
        className="grid size-11 shrink-0 place-items-center rounded-lg text-primary-ink transition-colors hover:bg-hover active:bg-active">
        <RotateCcw className="size-4" />
      </button>}
      {filtersPopover}
      {actions}
    </>
  );
  const toolsInSticky = !isWide && compactHeading && hasAny;
  const headRow = isWide ? (
    <div ref={inboxHeadRef} className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {heading}
      {hasAny && tabsOrFocus}
      {/* Уже 1024px лента людей может уйти на свою строку — разделитель повис бы в конце. */}
      {hasAny && people && <span aria-hidden className="h-5 w-px shrink-0 bg-border max-lg:hidden" />}
      {/* Люди — одной лентой на всё свободное место строки (flex-basis 0: лента не
          переносится второй строкой чипов). Не влезли — «+N ›» у края, как на телефоне. */}
      {hasAny && people && <SteppedRibbon className="min-w-40 flex-[1_1_0%]">{people}</SteppedRibbon>}
      {!hasAny && searchGroup}
    </div>
  ) : (
    <div className="flex flex-col gap-3">
      {toolsInSticky ? (
        <div className="sr-only">{heading}</div>
      ) : (
        <div className="flex min-h-11 items-center gap-1">
          {heading}
          <span className="flex-1" />
          {phoneTools}
        </div>
      )}
      {hasAny && (
        // Имена висят под аватарами: «Мои / Все» и аватары — по верхнему краю, на одной оси.
        <div ref={inboxHeadRef} className="relative isolate flex min-h-11 min-w-0 items-start gap-0.5">
          <span ref={folderGlideRef} aria-hidden className="pf-folder-glide" />
          <div className="shrink-0">{tabsOrFocus}</div>
          {/* Без разделителя: заливка «Мои / Все» и аватары и так читаются как две группы, а
              8px на 393px — это ещё один человек с именем в ленте. */}
          {/* «+N ›» at the cut edge: a fade alone did not read as «swipe for more». */}
          {people && (
            <SteppedRibbon className="flex-1" controlsClassName={dragActive ? undefined : 'h-11'}>
              {people}
            </SteppedRibbon>
          )}
        </div>
      )}
    </div>
  );

  if (!hasAny) {
    return (
      <section id={regionId} className="flex flex-col gap-3">
        {headRow}
        <EmptyState
          title={emptyText}
          hint={tab === 'toMe' && !focusedMember && toMeTasks.length === 0 ? 'Новые задачи и то, что ждёт вашего решения, появятся здесь.' : undefined}
          actions={[{ label: 'Спросить ИИ, с чего начать', icon: Sparkles, onClick: () => window.dispatchEvent(new CustomEvent('pf:open-help')) }]}
        />
      </section>
    );
  }

  const showApprovalZone = approvalTasks.length > 0 || (approvalEnabled && !selectionActive);
  const showManualZone = inProgressTasks.length > 0 || !selectionActive;
  const showNow = showApprovalZone || showManualZone;
  // Свёрнутая «В работе» раскрывается сама на время перетаскивания — иначе некуда бросить.
  const nowExpanded = !nowCollapsed || dragActive || !canCollapse;
  const collapseNowButton = canCollapse ? (
    <button
      type="button"
      onClick={toggleNowCollapsed}
      aria-label="Свернуть «Сейчас»"
      title="Свернуть «Сейчас»"
      className={cn(COLUMN_ACTION_CLASS, 'ms-auto')}
    >
      <ChevronsLeft className="size-3.5" />
    </button>
  ) : null;
  // Сколько карточек в очереди: «N» или «N из M», когда поиск/срок что-то спрятали.
  const queueGroups = grouping === 'deadline' ? kanbanGroups : groups;
  const queueShown = queueGroups.reduce((n, g) => n + g.items.length, 0);
  const queueTotal = selectBoardTasks(visibleTasks, workerEnabled).length;
  const queueCountText = queueShown === queueTotal ? String(queueTotal) : `${queueShown} из ${queueTotal}`;
  const emptyColumnText = hasLocalFilters ? 'Нет задач по фильтрам' : 'Задач нет';
  // Бросок в «Готово» — только для своей карточки, которую можно менять и которая не закрыта.
  const canDropToDone =
    activeDrag !== null && activeDrag.canModify && activeDrag.status !== 'done' && !selectionActive;
  const doneLabel =
    approvalEnabled && !isApprover ? 'Бросьте сюда, чтобы сдать на утверждение' : 'Бросьте сюда, чтобы отметить готовой';
  // Телефон: какой раздел показан. Пока задач в «В работе» нет совсем, а пользователь раздел
  // не выбирал, сразу открываем очередь — пустой первый экран ничего не даёт.
  const nowCount = approvalTasks.length + inProgressTasks.length;

  // Смысл группы очереди (колонка на десктопе, группа на телефоне): куда её можно бросить,
  // какая метка в шапке, можно ли создать в ней задачу, ключ сворачивания.
  const groupView = (group: (typeof groups)[number], exiting: boolean) => {
    // Колонка = реальный проект (группировка по проекту). Своя «Личные» — тоже проект
    // (инбокс), в неё тоже можно перенести; чужие «Личные · имя» — нет.
    const targetProjectId = grouping === 'project' ? projectDropTarget(group, inboxProjectId) : null;
    const isProjectColumn = targetProjectId !== null;
    // Смысл дропа на группу: project → перенос задачи в проект; priority → смена приоритета
    // (только карточки доски). Призрак дроп не принимает.
    const dropData: Record<string, unknown> | null = exiting
      ? null
      : isProjectColumn
        ? { type: 'group', grouping: 'project', projectId: targetProjectId }
        : grouping === 'priority' && boardDragActive
          ? { type: 'group', grouping: 'priority', priority: group.key }
          : null;
    const ownDropHere =
      activeDrag !== null && isProjectColumn && activeDrag.canModify && activeDrag.projectId !== targetProjectId;
    // «+» на колонке-проекте (не на «Личных» коллег): задача создаётся в этом проекте на
    // текущего юзера. Гейт по canModify ≈ право создавать.
    const canQuickAdd =
      !exiting && grouping === 'project' && !group.isInbox && group.items.some((i) => i.canModify);
    const collapseKey = `${grouping}:${group.key}`;
    const tone = groupToneClass(grouping, group);
    const tag = (
      <span className={cn('pf-tag pf-tag-lg', grouping !== 'project' && 'pf-tag-plain', tone)}>
        {grouping !== 'project' && <GroupIcon mode={grouping} isInbox={group.isInbox} />}
        <span className="truncate">{group.label}</span>
      </span>
    );
    return { isProjectColumn, dropData, highlight: boardDragActive || ownDropHere, canQuickAdd, collapseKey, tone, tag };
  };
  const quickAddButton = (projectKey: string): React.ReactElement => (
    <button
      type="button"
      aria-label="Создать задачу в проекте"
      title="Создать задачу"
      onClick={() => setComposingProject((p) => (p === projectKey ? null : projectKey))}
      className={COLUMN_ACTION_CLASS}
    >
      <Plus className="size-3.5" />
    </button>
  );
  const composer = (projectKey: string): React.ReactNode =>
    composingProject === projectKey ? (
      // #2: инлайн-создание сверху колонки-проекта — ТОТ ЖЕ композер, что и на досках
      // проектов (InlineNewCard): Enter создаёт и оставляет поле для следующей, иконки,
      // blur-commit. Без модального окна.
      <InlineNewCard
        key={`${projectKey}:${focusedMemberId ?? filterTo ?? user?.id}`}
        projectId={projectKey}
        defaults={{
          assigneeUserId: focusedMemberId ?? (tab === 'byMe' ? filterTo : null) ?? user?.id,
          deadline: getTaskCreationDeadline(due === 'today' || due === 'none' ? due : null),
        }}
        onCreate={(name, icon, settings) => createInProjectColumn(projectKey, name, icon, settings)}
        onClose={() => setComposingProject(null)}
        onOpenFull={(task) => {
          setComposingProject(null);
          setDrawerTask({ ...task, projectName: allProjects?.find((p) => p.id === task.projectId)?.name ?? 'Проект', isInbox: false, canModify: true, displaySource: 'assigned' });
        }}
      />
    ) : null;

  // «В работе»: полка приёмки сверху, «В работе» снизу — одна серая панель.
  const nowPanel = (
    <section
      aria-label="В работе"
      data-pf-folder-flat
      className="flex w-full shrink-0 flex-col rounded-xl bg-panel md:w-[284px]"
    >
      {showApprovalZone && (
        <ApprovalShelf
          items={approvalTasks}
          openTaskId={drawerTask?.id}
          selecting={selectionActive}
          selectedIds={selectedIds}
          onSelectToggle={handleSelectToggle}
          onOpen={(t) => setDrawerTask(t)}
          onChanged={handleToggled}
          onAccept={acceptApproval}
          onReject={(t) => setRejectTarget(t)}
          onWithdraw={(t) => void withdrawApproval(t)}
          isApprover={isApprover}
          currentUserId={user?.id ?? null}
          canDrop={activeDrag ? canSendToApproval(activeDrag, user?.id ?? null) : false}
          dragActive={dragActive}
          narrow={!isWide}
          headerEnd={collapseNowButton}
          className={showManualZone ? 'rounded-be-none' : undefined}
          {...(focusedMember
            ? { emptyHint: `Задач на утверждении от ${focusedMember.displayName} сейчас нет.` }
            : {})}
        />
      )}
      {showManualZone && (
        <InProgressShelf
          items={inProgressTasks}
          openTaskId={drawerTask?.id}
          onOpen={(t) => setDrawerTask(t)}
          onChanged={(projectId) => handleToggled(projectId)}
          onMoveDone={moveTaskDone}
          onDelete={handleDelete}
          renderActions={(t) => (
            <>
              {t.canModify && (
                <TaskActionButton
                  icon="rotate"
                  label="Вернуть в очередь"
                  onClick={() => void setWorkStatus(t, 'backlog')}
                />
              )}
            </>
          )}
          swipe={manualSwipe}
          swipeDisabled={dragActive}
          narrow={!isWide}
          flashKey={workFlash?.key ?? 0}
          flashItemId={workFlash?.id ?? null}
          selecting={selectionActive}
          selectedIds={selectedIds}
          onSelectToggle={handleSelectToggle}
          dragActive={dragActive && activeDrag !== null && activeDrag.status !== 'manual'}
          headerEnd={showApprovalZone ? null : collapseNowButton}
          className={showApprovalZone ? 'rounded-bs-none border-bs border-panel-divider' : undefined}
        />
      )}
    </section>
  );

  // Десктоп: очередь — ряд колонок, листается вбок.
  const desktopQueue =
    visibleTasks.length === 0 ? (
      // Пустая активная вкладка при живой соседней: тихая строка вместо пустых колонок.
      <p data-pf-folder-flat className="rounded-xl bg-panel px-3 py-6 text-center text-ui text-muted-foreground">{emptyText}</p>
    ) : grouping === 'deadline' ? (
      // Группировка «Дедлайн» = 3 колонки по времени (Без срока / На сегодня / Будущее).
      // Drag между колонками меняет дедлайн; drag на аватар участника — назначает его.
      <div ref={setRowRef} onScroll={onHScroll} className={COLUMNS_ROW_CLASS}>
        {kanbanGroups.map((group, index) => {
          const collapseKey = `bucket:${group.key}`;
          return (
            <TimeBucketColumn
              key={group.key}
              bucket={group.key}
              label={group.label}
              count={group.items.length}
              collapsed={canCollapse && collapsedColumns.has(collapseKey)}
              onToggleCollapsed={canCollapse ? () => toggleColumnCollapsed(collapseKey) : undefined}
              selection={columnSelectionAt(index)}
              onSelectAll={handleSelectAllIn}
              onSelectNone={handleSelectNoneIn}
              onCardsPointerDown={dragSelect.onPointerDown}
            >
              {group.items.length === 0 ? (
                <p className="px-1.5 py-2 text-meta text-muted-foreground">{emptyColumnText}</p>
              ) : (
                <ColumnPreviewList
                  // key по вкладке+фильтрам: смена датасета ремаунтит список (не тащим
                  // позицию скролла колонки между вкладками).
                  key={[tab, filterTo ?? '', filterProject ?? ''].join('|')}
                  items={group.items}
                  getId={(item) => item.id}
                  renderItem={(item, cardExiting) => renderQueueCard(item, cardExiting)}
                />
              )}
            </TimeBucketColumn>
          );
        })}
      </div>
    ) : groups.length === 0 && !boardDragActive ? (
      <p data-pf-folder-flat className="rounded-xl bg-panel px-3 py-6 text-center text-ui text-muted-foreground">
        {hasLocalFilters ? 'Под фильтры ничего не попадает' : 'Очередь пуста'}
      </p>
    ) : (
      // Остальные сортировки (проект / дата создания / приоритет / тип): колонки-группы.
      // Пока тащат свою карточку, колонки других проектов принимают её (перенос в проект).
      <div ref={setRowRef} onScroll={onHScroll} className={COLUMNS_ROW_CLASS}>
        {boardDragActive && phantomProjectNeeded && (
          <PhantomDropColumn
            id="phantom-project"
            kind="project"
            icon={FolderKanban}
            label="Другой проект…"
            hint="Бросьте сюда, чтобы выбрать проект из списка"
          />
        )}
        {boardDragActive && phantomPriorityNeeded && (
          <PhantomDropColumn
            id="phantom-priority"
            kind="priority"
            icon={Flag}
            label="Другой приоритет…"
            hint="Бросьте сюда, чтобы выбрать приоритет"
          />
        )}
        {displayGroups.map(({ item: group, exiting }) => {
          // Индекс в РЕАЛЬНОМ groups (не в displayGroups — там есть ещё «призраки»
          // опустевших колонок) — columnSelectionAt индексирует именно groups/selectableGroups.
          // Для призрака индекса нет: выделение на исчезающей колонке не имеет смысла.
          const index = groups.findIndex((g) => g.key === group.key);
          const view = groupView(group, exiting);
          const columnSelection = index >= 0 ? columnSelectionAt(index) : null;
          const collapsed = canCollapse && collapsedColumns.has(view.collapseKey) && !exiting;
          return (
            // Обёртка-коллапс СНАРУЖИ droppable-колонки (не на самом её узле — droppable
            // ref живёт внутри GroupDropColumn) — overflow:hidden тут не задевает measure
            // dnd-kit'а над самим droppable/sortable-узлом. data-pf-collapse — едет и при
            // выключенных на тач анимациях (globals.css .pf-no-motion исключение).
            <div
              key={group.key}
              data-pf-collapse
              className="grid shrink-0 motion-safe:transition-[grid-template-columns] motion-safe:duration-300 motion-safe:ease-out"
              style={{ gridTemplateColumns: exiting ? '0fr' : '1fr' }}
            >
              <div className={cn('min-w-0', exiting ? 'overflow-hidden' : 'overflow-visible')}>
                <GroupDropColumn
                  id={`group-${grouping}-${group.key}`}
                  data={view.dropData}
                  highlight={view.highlight}
                  exiting={exiting}
                  className={cn(
                    collapsed ? COLLAPSED_COLUMN_CLASS : cn('group/col', INBOX_COLUMN_CLASS),
                    exiting &&
                      'pointer-events-none opacity-0 transition-opacity duration-200 motion-reduce:transition-none',
                  )}
                >
                  {collapsed ? (
                    <CollapsedColumnButton
                      label={group.label}
                      count={group.items.length}
                      toneClass={view.tone}
                      onExpand={() => toggleColumnCollapsed(view.collapseKey)}
                    />
                  ) : (
                    <>
                      <ColumnHead
                        tag={
                          view.isProjectColumn && !group.isInbox ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/projects/${group.key}`)}
                              title="Открыть проект"
                              className="flex min-w-0 rounded-[5px] transition-opacity hover:opacity-80"
                            >
                              {view.tag}
                            </button>
                          ) : (
                            view.tag
                          )
                        }
                        count={group.items.length}
                        selection={columnSelection}
                        onSelectAll={handleSelectAllIn}
                        onSelectNone={handleSelectNoneIn}
                      >
                        {view.canQuickAdd && quickAddButton(group.key)}
                        {canCollapse && !exiting && (
                          <button
                            type="button"
                            aria-label={`Свернуть «${group.label}»`}
                            title="Свернуть"
                            onClick={() => toggleColumnCollapsed(view.collapseKey)}
                            className={COLUMN_ACTION_CLASS}
                          >
                            <ChevronsLeft className="size-3.5" />
                          </button>
                        )}
                      </ColumnHead>
                      <div
                        onPointerDown={columnSelection ? dragSelect.onPointerDown : undefined}
                        className={cn('flex flex-col', CARD_STACK_GAP_CLASS, COLUMN_SCROLL_CLASS, UNREAD_GLOW_GUTTER_CLASS)}
                      >
                        {composer(group.key)}
                        {group.items.length === 0 && composingProject !== group.key && (
                          <p className="px-1.5 py-2 text-meta text-muted-foreground">{emptyColumnText}</p>
                        )}
                        <ColumnPreviewList
                          key={[grouping, group.key].join('|')}
                          items={group.items}
                          getId={(item) => item.id}
                          renderItem={(item, cardExiting) =>
                            renderQueueCard(item, exiting || cardExiting, {
                              showCreatedAt: grouping === 'created',
                              hideProjectLabel: grouping === 'project',
                            })
                          }
                        />
                      </div>
                    </>
                  )}
                </GroupDropColumn>
              </div>
            </div>
          );
        })}
      </div>
    );

  // Телефон: очередь — группы стопкой на всю ширину (проект/срок/приоритет — по текущей
  // группировке). Шапка группы сворачивает её; вбок ничего листать не нужно.
  // Сроки стопкой: сверху то, что горит («На сегодня», «Будущее»), «Без срока» — в конце
  // (на десктопе колонки идут слева направо как шкала, там порядок другой).
  const mobileBuckets = [...kanbanGroups].sort(
    (a, b) => MOBILE_BUCKET_ORDER.indexOf(a.key) - MOBILE_BUCKET_ORDER.indexOf(b.key),
  );
  const mobileQueue =
    visibleTasks.length === 0 ? (
      <p data-pf-folder-flat className="rounded-xl bg-panel px-3 py-6 text-center text-ui text-muted-foreground">{emptyText}</p>
    ) : queueShown === 0 && !boardDragActive ? (
      <p data-pf-folder-flat className="rounded-xl bg-panel px-3 py-6 text-center text-ui text-muted-foreground">
        {hasLocalFilters ? 'Под фильтры ничего не попадает' : 'Очередь пуста'}
      </p>
    ) : (
      <div className="flex flex-col gap-2">
        {grouping === 'deadline'
          ? mobileBuckets.map((group) => {
              const collapseKey = `bucket:${group.key}`;
              // Выделение считается по колонкам десктопа — индекс в исходном порядке сроков.
              const selection = columnSelectionAt(kanbanGroups.findIndex((g) => g.key === group.key));
              return (
                <MobileQueueGroup
                  key={group.key}
                  dropId={`bucket-${group.key}`}
                  dropData={{ type: 'bucket', bucket: group.key }}
                  highlight={dragActive}
                  actions={
                    selection ? (
                      <ColumnSelectionControls
                        selection={selection}
                        onAll={handleSelectAllIn}
                        onNone={handleSelectNoneIn}
                      />
                    ) : null
                  }
                  tag={
                    <span className={cn('pf-tag pf-tag-lg pf-tag-plain', BUCKET_TONE[group.key] ?? 'pf-tone-gray')}>
                      <TimeBucketIcon bucket={group.key} />
                      <span className="truncate">{group.label}</span>
                    </span>
                  }
                  count={group.items.length}
                  collapsed={collapsedColumns.has(collapseKey)}
                  onToggle={() => toggleColumnCollapsed(collapseKey)}
                >
                  {group.items.length === 0 ? (
                    <p className="px-1.5 py-2 text-meta text-muted-foreground">{emptyColumnText}</p>
                  ) : (
                    <ColumnPreviewList
                      key={[tab, filterTo ?? '', filterProject ?? ''].join('|')}
                      items={group.items}
                      getId={(item) => item.id}
                      renderItem={(item, cardExiting) => renderQueueCard(item, cardExiting)}
                    />
                  )}
                </MobileQueueGroup>
              );
            })
          : displayGroups.map(({ item: group, exiting }) => {
              const view = groupView(group, exiting);
              // Как на десктопе: индекс в реальном groups (у «призрака» его нет).
              const index = groups.findIndex((g) => g.key === group.key);
              const selection = index >= 0 ? columnSelectionAt(index) : null;
              return (
                <MobileQueueGroup
                  key={group.key}
                  dropId={`group-${grouping}-${group.key}`}
                  dropData={view.dropData}
                  highlight={view.highlight}
                  tag={view.tag}
                  count={group.items.length}
                  collapsed={collapsedColumns.has(view.collapseKey)}
                  onToggle={() => toggleColumnCollapsed(view.collapseKey)}
                  actions={
                    selection ? (
                      <ColumnSelectionControls
                        selection={selection}
                        onAll={handleSelectAllIn}
                        onNone={handleSelectNoneIn}
                      />
                    ) : view.canQuickAdd ? (
                      quickAddButton(group.key)
                    ) : null
                  }
                >
                  {composer(group.key)}
                  <ColumnPreviewList
                    key={[grouping, group.key].join('|')}
                    items={group.items}
                    getId={(item) => item.id}
                    renderItem={(item, cardExiting) =>
                      renderQueueCard(item, exiting || cardExiting, {
                        showCreatedAt: grouping === 'created',
                        hideProjectLabel: grouping === 'project',
                      })
                    }
                  />
                </MobileQueueGroup>
              );
            })}
      </div>
    );

  // Тело блока (дизайн C4 «Одна доска»): строка управления, строка сроков, затем доска —
  // закреплённая колонка «В работе» и очередь по проектам, которая листается вбок. На телефоне
  // вместо доски — переключатель разделов и один раздел на всю ширину.
  // На телефоне сроки прокручиваются внутри липкой полосы.
  const replyFilter = !focusedMemberId && (
    <button
      type="button"
      aria-pressed={replyFilterOn}
      aria-label={`Требуют моего ответа: ${awaitingReplyTasks.length}`}
      title="Задачи, где вам адресовали комментарий и ждут ответа"
      onClick={toggleReplyOnly}
      className={cn(
        'inline-flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-meta tabular-nums transition-colors active:bg-active md:min-h-7 md:px-2.5',
        replyFilterOn
          ? 'border-primary bg-primary-soft text-foreground'
          : 'border-border bg-panel text-muted-foreground hover:bg-hover hover:text-foreground',
      )}
    >
      <AtSign aria-hidden className="size-3.5 text-approval-ink" />
      {awaitingReplyTasks.length}
      {replyFilterOn && <X aria-hidden className="size-3.5" />}
    </button>
  );
  const dueRowInner = (
    <div className={cn('flex items-center gap-x-2 gap-y-1.5', isWide ? 'flex-wrap' : 'w-max gap-x-1.5')}>
      <DueFilterChips value={due} onChange={changeDue} counts={dueCounts} wrap={isWide} />
      {isWide && replyFilter}
      {isWide && hasLocalFilters && (
        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-sm font-medium text-primary-ink transition-colors hover:bg-hover sm:h-[26px] sm:text-meta"
        >
          Сбросить фильтры
        </button>
      )}
      {isWide && (
        <span title={subtitleBase} className="hidden min-w-0 flex-[1_1_0%] truncate pe-2 text-end text-meta text-muted-foreground xl:block">
          {subtitleBase}
        </span>
      )}
      {isWide && searchGroup}
    </div>
  );
  // Телефон: строка сроков — лента вбок с растворением у обрезанного края (EdgeFadeScroller):
  // каждый чип своей ширины, ничего не обрезается посреди подписи.
  const dueRow = isWide ? dueRowInner : (
    <div className="flex min-w-0 items-center gap-1.5">
      <EdgeFadeScroller className="min-w-0 flex-1">{dueRowInner}</EdgeFadeScroller>
      {replyFilter}
    </div>
  );
  const body = (
    // Телефон: запас снизу под плавающую кнопку «Новая задача», чтобы последняя карточка
    // прокручивалась выше неё.
    <section id={regionId} className={cn('flex flex-col gap-3', !isWide && 'pbe-20')}>
      {headRow}

      {!isWide ? (
        // Телефон: всё под лентой «кто» — серая папка, в которую перетекает выбранная вкладка
        // (вариант A, 22.11). Папка — на всю ширину экрана, как полотно под вкладками
        // картотеки: содержимое сохраняет прежние поля, и переключатель разделов не теряет
        // ширину. -mbs-3 гасит зазор колонки: вкладка стоит на папке вплотную.
        <div className="pf-folder -mx-4 -mbs-3 flex flex-col gap-3 bg-folder px-4 pbe-3 pbs-3 sm:-mx-6 sm:px-6">
          {/* Нулевая метка над переключателем; -mbe-3 гасит лишний зазор колонки. */}
          <div ref={sectionTopRef} aria-hidden className="-mbe-3" />
          {/* Липнет к верху при прокрутке: раздел, сроки, поиск и фильтры — одна полоса, которая
              остаётся под пальцем, пока листаешь список. py-1.5 — воздух над переключателем,
              когда он прилип; -my-1.5 убирает эти же 6px из потока. */}
          <div className="sticky inset-bs-0 z-20 -mx-4 -my-1.5 flex flex-col gap-2 bg-folder px-4 py-1.5 sm:-mx-6 sm:px-6">
            <div className="flex min-w-0 items-center gap-1.5 max-[359px]:gap-1">
              <InboxSectionSwitch
                className="min-w-0 flex-1"
                value={sectionPending && sectionTarget ? sectionTarget : section}
                pending={sectionPending}
                onChange={setMobileSection}
                nowCount={nowCount}
                queueCount={queueShown}
                nowAttention={isApprover && approvalTasks.some((t) => t.assignee.userId !== user?.id)}
              />
              <button
                type="button"
                aria-label={searchVisible ? 'Закрыть поиск' : 'Поиск по проектам и задачам'}
                aria-expanded={searchVisible}
                aria-controls={`${regionId}-mobile-search`}
                onClick={() => {
                  setSearchOpen(!searchVisible);
                  if (searchVisible) setQuery('');
                }}
                className={cn(
                  'grid size-12 shrink-0 place-items-center rounded-lg bg-panel text-muted-foreground transition-colors hover:bg-hover active:bg-active focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-[359px]:size-11',
                  searchVisible && 'border-primary/30 bg-primary/10 text-primary-ink',
                )}
              >
                {searchVisible ? <X className="size-4" /> : <Search className="size-4" />}
              </button>
              {toolsInSticky && phoneTools}
            </div>
            {searchVisible && (
              <InboxSearch id={`${regionId}-mobile-search`} value={query} onChange={setQuery} autoFocus={searchOpen} />
            )}
            {dueRow}
          </div>
          {focusedError ? (
            <div role="alert" className="space-y-3 rounded-xl p-4 text-sm bg-card shadow-card">
              <p>{focusedError}</p><Button variant="outline" onClick={() => { setFocusedError(null); setFocusRetry((n) => n + 1); }}>Повторить</Button>
            </div>
          ) : focusedLoading ? (
            <BoardSkeleton shelf={false} now columns={0} folder />
          ) : (
            // Пока новый раздел строится, прежний приглушён и не нажимается — видно, что нажатие
            // принято; min-h держит место, чтобы подписи и полоса фильтров не прыгали.
            <div
              ref={phoneContentRef}
              className={cn('min-h-[60dvh] transition-opacity duration-150', sectionPending && 'pointer-events-none opacity-40')}
              aria-busy={sectionPending || undefined}
            >
              {section === 'now' ? (
                showNow ? (
                  nowPanel
                ) : (
                  // Режим выделения прячет пустые полки — раздел не подменяем очередью молча.
                  <p data-pf-folder-flat className="rounded-xl bg-panel px-3 py-6 text-center text-ui text-muted-foreground">
                    В разделе «В работе» выбирать нечего
                  </p>
                )
              ) : (
                <section aria-label="Очередь" className="flex min-w-0 flex-col gap-2">
                  {mobileQueue}
                </section>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {dueRow}
          {focusedError ? (
            <div role="alert" className="space-y-3 rounded-xl p-4 text-sm bg-card shadow-card">
              <p>{focusedError}</p><Button variant="outline" onClick={() => { setFocusedError(null); setFocusRetry((n) => n + 1); }}>Повторить</Button>
            </div>
          ) : focusedLoading ? (
            <BoardSkeleton shelf={false} now columns={2} />
          ) : (
            <div className="flex flex-row items-start gap-2.5">
              {showNow &&
                (nowExpanded ? (
                  nowPanel
                ) : (
                  <button
                    type="button"
                    onClick={toggleNowCollapsed}
                    aria-label="Развернуть «Сейчас»"
                    title="Развернуть «Сейчас»"
                    className="flex min-h-[200px] w-10 shrink-0 flex-col items-center gap-2.5 rounded-xl bg-panel py-2.5 text-meta font-semibold transition-colors hover:bg-active"
                  >
                    <span className="[writing-mode:vertical-rl]">В работе</span>
                    <span className="tabular-nums text-approval">{approvalTasks.length}</span>
                    <span className="tabular-nums text-manual">{inProgressTasks.length}</span>
                  </button>
                ))}

              <section aria-label="Очередь" className="flex min-w-0 flex-1 flex-col gap-2">
                <QueueHeader
                  label={QUEUE_LABEL[grouping]}
                  count={queueCountText}
                  onScroll={scrollColumns}
                  scrollTarget={rowEl}
                />
                {desktopQueue}
                {/* Закреплённый снизу вьюпорта горизонтальный скролл ряда колонок — как на досках
                    проектов. Живёт внутри очереди, а не под всем блоком: ширина полосы обязана
                    совпадать с шириной ряда, иначе её ход короче на ширину полки «В работе» и
                    последние колонки до неё не докручиваются. */}
                <SyncedStickyScrollbar target={rowEl} ctrlWheel />
              </section>
            </div>
          )}
        </>
      )}

      {/* Цели броска на время перетаскивания своей карточки. Десктоп — полоса «Готово» внизу
          (остальные цели и так на экране). Телефон — док «В работу» / «Готово» над нижней
          навигацией: на экране один раздел, и полки «В работе» могут быть скрыты. */}
      {canDropToDone &&
        (isWide ? (
          <DoneDropBar label={doneLabel} />
        ) : (
          <MobileDragDock
            canWork={activeDrag !== null && activeDrag.status !== 'manual' && canTake(activeDrag)}
            finish={approvalEnabled && !isApprover ? 'approval' : 'done'}
          />
        ))}

      {/* Телефон: создать задачу — плавающая кнопка над нижней навигацией (не прячется
          за меню). На время перетаскивания и выделения её нет — внизу свои панели. */}
      {!isWide && !dragActive && !selectionActive && composingProject === null && (
        <button
          type="button"
          onClick={openAddTask}
          aria-label="Новая задача"
          data-pf-fab-hidden={fabHidden || undefined}
          // Уже 360px кнопка меньше (48px) и ближе к краю: на таком экране 56-пиксельный
          // круг закрывал заметную часть карточки под собой. При прокрутке вниз кнопка
          // уезжает (useHideOnScroll) и возвращается при прокрутке вверх: иначе она лежит
          // поверх правого края карточек. Движение — только без «уменьшения движения».
          className={cn(
            'fixed end-4 inset-be-[calc(5.25rem_+_env(safe-area-inset-bottom))] z-30 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-float transition-[background-color,opacity,transform] duration-200 hover:bg-primary/90 max-[359px]:end-3 max-[359px]:size-12',
            fabHidden && 'pointer-events-none opacity-0 motion-safe:translate-y-24',
          )}
        >
          <Plus className="size-6" />
        </button>
      )}

      <TaskDrawer
        state={drawerTask ? ({ mode: 'edit', task: drawerTask } as TaskDrawerState) : null}
        // canModify с сервера = editor+ в проекте задачи (свои inbox — true): viewer,
        // открывший чужую пару из «Другим», получает read-only вместо 403 на каждом save.
        canEdit={drawerTask?.canModify ?? true}
        onClose={() => {
          setDrawerTask(null);
          if (drawerChanged.current) void refresh();
          drawerChanged.current = false;
        }}
        onSubmit={(input) => {
          drawerChanged.current = true;
          return handleDrawerSubmit(input);
        }}
        onCommitsChange={() => {
          drawerChanged.current = true;
          void refresh();
        }}
        projectName={drawerTask && !drawerTask.isInbox ? drawerTask.projectName : undefined}
        isInbox={drawerTask?.isInbox ?? false}
        aiProjectId={drawerTask && !drawerTask.isInbox ? drawerTask.projectId : null}
      />

      {/* Удаление карточки из hover-панели — тот же диалог, что и на досках проектов. */}
      {/* Возврат работы (db/150): без объяснения исполнитель не знает, что доделать, —
          поэтому комментарий обязателен и здесь, и на сервере. */}
      <RejectApprovalDialog
        key={rejectTarget?.id}
        task={rejectTarget}
        members={members}
        onCancel={() => setRejectTarget(null)}
        onSubmit={async (comment, files, replyToCommentId) => {
          if (rejectTarget) await rejectApproval(rejectTarget, comment, files, replyToCommentId);
        }}
      />

      <ConfirmDeleteDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        taskLabel={deleteTarget ? plainTaskTitle(deleteTarget.description ?? '') : null}
        onConfirm={() => void confirmDelete()}
        busy={deleting}
      />

      {/* Панель массовых действий — та же, что на доске проекта. Задачи блока живут в РАЗНЫХ
          проектах, поэтому действия разворачиваются веером (useCrossProjectBulkActions), а
          «В колонку» и экспорт гасятся: колонки настраиваются в каждом проекте своими, а
          дайджест сервер рендерит одним project-scoped запросом. */}
      {selectionActive && orderedSelectedIds.length > 0 && (
        <BulkActionBar
          snapshot={bulkSnapshotFrom([toMeTasks, byMeDisplayTasks, focusedMemberTasks, approvalQueue])}
          selectedIds={orderedSelectedIds}
          projectId={bulkProjectId}
          isInbox
          currentUserId={user?.id ?? null}
          moveTargets={[]}
          moveDisabledReason="Колонки у каждого проекта свои — переносите задачи на его доске"
          bulk={crossProjectBulk}
          onExit={exitSelection}
        />
      )}

      {/* Дроп в колонку «Будущее» → выбор конкретного срока (неделя / конец месяца / день). */}
      <FutureDeadlineDialog
        open={futureDrop !== null}
        onClose={() => setFutureDrop(null)}
        onPick={(deadline) => {
          const it = futureDrop;
          setFutureDrop(null);
          if (it) void applyDeadlineWithUndo(it, deadline, `Срок — ${formatShortDate(deadline)}`);
        }}
      />
      {/* Свайп влево — «Отложить»: тот же выбор срока плюс «Завтра», в тосте «Отменить». */}
      <FutureDeadlineDialog
        title="Отложить до"
        withTomorrow
        open={snoozeItem !== null}
        onClose={() => setSnoozeItem(null)}
        onPick={(deadline) => {
          const it = snoozeItem;
          setSnoozeItem(null);
          if (!it) return;
          void applyDeadlineWithUndo(it, deadline, `Отложено до ${formatShortDate(deadline)}`);
        }}
      />

      {/* Дроп на кубик другого участника → подтверждение смены ответственного. */}
      <AssigneeConfirmDialog
        open={pendingReassign !== null}
        taskTitle={pendingReassign ? plainTaskTitle(pendingReassign.item.description ?? '') : ''}
        from={
          pendingReassign
            ? {
                name: pendingReassign.item.assignee.displayName,
                avatarUrl: pendingReassign.item.assignee.avatarUrl,
              }
            : null
        }
        to={{
          name: pendingReassign?.member.displayName ?? '',
          avatarUrl: pendingReassign?.member.avatarUrl ?? null,
        }}
        onCancel={() => setPendingReassign(null)}
        onConfirm={() => {
          // Закрываем СРАЗУ, не дожидаясь assign + refresh: решение уже принято, а держать
          // модалку на время трёх GET'ов — это те самые «исчезло через 10 секунд».
          // Исход показывает тост из reassignTo (как в setWorkStatus и остальных жестах).
          const pending = pendingReassign;
          setPendingReassign(null);
          if (pending) void reassignTo(pending.item, pending.member);
        }}
      />
    </section>
  );

  return (
    // Один DndContext на всю зону: и временные колонки (drag → срок), и кубики людей
    // (drag → смена ответственного) — общие drop-цели одного перетаскивания карточки.
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={dndCollision}
        onDragStart={handleDragStart}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <TaskMergeLayer controller={merge}>{body}</TaskMergeLayer>
        <DragOverlay dropAnimation={null} modifiers={[snapToCursor]}>
          {activeDrag ? <AssignedDragPill item={activeDrag} /> : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}
