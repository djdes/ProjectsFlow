import { SidebarSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  DndContext,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  Copy,
  FolderSearch,
  MoreHorizontal,
  Network,
  Pencil,
  Plus,
  Settings,
  Star,
  StarOff,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useProjects } from '@/presentation/hooks/useProjects';
import { useProjectsContext } from '@/presentation/hooks/ProjectsProvider';
import { Collapse } from '@/presentation/components/motion/Collapse';
import { useReorderProjects } from '@/presentation/hooks/useReorderProjects';
import { useUpdateProject } from '@/presentation/hooks/useUpdateProject';
import { useDuplicateProject } from '@/presentation/hooks/useDuplicateProject';
import { useNewProjectDialog } from '@/presentation/components/forms/NewProjectDialogProvider';
import { useSidebarSectionCollapse } from '@/presentation/hooks/useSidebarSectionCollapse';
import { useSidebarTaskSearch } from '@/presentation/hooks/useSidebarTaskSearch';
import { Highlight } from '@/presentation/components/search/Highlight';
import { matchesKeyboardLayoutQuery } from '@/lib/keyboardLayoutSearch';
import { RecentTasksBlock } from './RecentTasksBlock';
import { SidebarTaskResults } from './SidebarTaskResults';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { projectToneClass } from '@/lib/tone';
import { RenameProjectDialog } from '@/presentation/components/project/RenameProjectDialog';
import { ProjectWorkspaceAccessDialog } from '@/presentation/components/project/ProjectWorkspaceAccessDialog';
import { DeleteProjectDialog } from '@/presentation/components/project/DeleteProjectDialog';
import type { Project } from '@/domain/project/Project';
import { ProjectIconView } from '@/presentation/components/project/projectIconView';
import { hasOwnerRights } from '@/domain/project/ProjectMembership';
import { useContainer } from '@/infrastructure/di/container';
import { buildSidebarProjectMenu, type SidebarProjectMenuAction } from './sidebarProjectMenu';

type MoveDir = 'up' | 'down';
type Bucket = 'favorites' | 'main';
type ProjectDialogState =
  | { readonly kind: 'rename'; readonly project: Project }
  | { readonly kind: 'delete'; readonly project: Project }
  | { readonly kind: 'workspaceAccess'; readonly project: Project };

const NOOP_DRAG = (): void => {};
const NOOP_MOVE = (): void => {};

type RowDialogHandlers = {
  onOpenRename: (project: Project) => void;
  onOpenDelete: (project: Project) => void;
  onOpenWorkspaceAccess: (project: Project) => void;
};

type RowProps = RowDialogHandlers & {
  project: Project;
  // Какой секции принадлежит эта строка. Один и тот же project.id может рендериться
  // в обеих секциях — bucket нужен для уникальных id (dnd-kit, React keys) и для
  // выбора правильного onMove.
  bucket: Bucket;
  // Перетаскивание/перемещение доступно только на полном списке (без активного поиска).
  reorderable: boolean;
  isFirst: boolean;
  isLast: boolean;
  isActiveRoute: boolean;
  onMove: (projectId: string, dir: MoveDir) => void;
  // Активный поисковый запрос — подсвечиваем совпадение в имени проекта (пусто = без подсветки).
  highlightQuery?: string;
};

// Строка-обёртка для dnd-kit: useSortable перерисовывает её на каждом движении мыши во
// время перетаскивания. Тяжёлое содержимое (меню, ссылка) — в мемоизированном
// SidebarProjectRowBody: при перетаскивании оно перерисовывается только у самой
// перетаскиваемой строки, а не у всех проектов списка на каждый пиксель.
const SidebarProjectRow = memo(function SidebarProjectRow(props: RowProps): React.ReactElement {
  const { project, bucket, reorderable, isActiveRoute } = props;
  const [menuOpen, setMenuOpen] = useState(false);

  // Один project.id может рендериться дважды (в favorites и в main); чтобы dnd-kit и
  // React не ругались на дубли ключей — префиксуем sortable-id'шник bucket'ом.
  const sortableId = `${bucket}-${project.id}`;

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sortableId,
    disabled: !reorderable,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // Авто-скролл активного проекта в зону видимости — в длинном списке легко потерять
  // место. Композируем ref dnd-kit со своим, чтобы дотянуться до DOM-узла строки.
  const rowRef = useRef<HTMLDivElement | null>(null);
  const setRefs = useCallback(
    (node: HTMLDivElement | null): void => {
      setNodeRef(node);
      rowRef.current = node;
    },
    [setNodeRef],
  );
  useEffect(() => {
    if (isActiveRoute) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isActiveRoute]);

  const handleContextMenu = useCallback((e: React.MouseEvent): void => {
    e.preventDefault();
    setMenuOpen(true);
  }, []);

  return (
    <div
      ref={setRefs}
      style={style}
      // Правый клик по строке = открытие меню «три точки» (контекст-меню проекта).
      onContextMenu={handleContextMenu}
      className={cn(
        'group relative flex items-center rounded-md',
        isDragging && 'z-10 opacity-60',
      )}
    >
      <SidebarProjectRowBody
        project={project}
        bucket={bucket}
        reorderable={reorderable}
        isFirst={props.isFirst}
        isLast={props.isLast}
        isActiveRoute={isActiveRoute}
        onMove={props.onMove}
        highlightQuery={props.highlightQuery}
        onOpenRename={props.onOpenRename}
        onOpenDelete={props.onOpenDelete}
        onOpenWorkspaceAccess={props.onOpenWorkspaceAccess}
        listeners={listeners}
        attributes={attributes}
        isDragging={isDragging}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
      />
    </div>
  );
});

const SidebarProjectRowBody = memo(function SidebarProjectRowBody({
  project,
  reorderable,
  isFirst,
  isLast,
  onMove,
  highlightQuery,
  onOpenRename,
  onOpenDelete,
  onOpenWorkspaceAccess,
  listeners,
  attributes,
  isDragging,
  menuOpen,
  setMenuOpen,
}: RowProps & {
  listeners: DraggableSyntheticListeners;
  attributes: DraggableAttributes;
  isDragging: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
}): React.ReactElement {
  const navigate = useNavigate();
  const { refresh: refreshProjects, applyToggleFavorite } = useProjectsContext();
  const { toggleProjectFavorite } = useContainer();
  const { submit: updateProject } = useUpdateProject();
  const { submit: duplicateProject } = useDuplicateProject();
  const isArchived = project.status === 'archived';

  const handleSetArchived = async (archived: boolean): Promise<void> => {
    try {
      await updateProject(project.id, { status: archived ? 'archived' : 'active' });
      refreshProjects();
    } catch (e) {
      toast.error(`Не удалось ${archived ? 'архивировать' : 'вернуть'} проект: ${(e as Error).message}`);
    }
  };

  const handleDuplicate = async (): Promise<void> => {
    try {
      const created = await duplicateProject({ name: project.name, icon: project.icon });
      refreshProjects();
      navigate(`/projects/${created.id}`);
    } catch (e) {
      toast.error(`Не удалось дублировать проект: ${(e as Error).message}`);
    }
  };

  // Optimistic: the sidebar section updates at once, a failed request rolls it back.
  const handleToggleFavorite = async (): Promise<void> => {
    const next = !project.isFavorite;
    applyToggleFavorite(project.id, next);
    try {
      await toggleProjectFavorite.execute(project.id, next);
      toast.success(next ? 'Добавлено в избранное' : 'Убрано из избранного');
    } catch (e) {
      applyToggleFavorite(project.id, !next);
      toast.error(`Не удалось изменить избранное: ${(e as Error).message}`);
    }
  };

  const menuItems = buildSidebarProjectMenu({
    project,
    canMoveUp: reorderable && !isFirst,
    canMoveDown: reorderable && !isLast,
  });
  const menuIcons: Record<SidebarProjectMenuAction, LucideIcon> = {
    rename: Pencil,
    settings: Settings,
    favorite: project.isFavorite ? StarOff : Star,
    kb: BookOpen,
    share: Users,
    workspaceAccess: Network,
    moveUp: ArrowUp,
    moveDown: ArrowDown,
    duplicate: Copy,
    archive: isArchived ? ArchiveRestore : Archive,
    delete: Trash2,
  };
  const runMenuAction = (action: SidebarProjectMenuAction): void => {
    switch (action) {
      case 'rename':
        onOpenRename(project);
        return;
      case 'settings':
        navigate(`/projects/${project.id}/overview`);
        return;
      case 'favorite':
        void handleToggleFavorite();
        return;
      case 'kb':
        navigate(`/projects/${project.id}/kb`);
        return;
      case 'share':
        navigate(`/projects/${project.id}/overview`);
        return;
      case 'workspaceAccess':
        onOpenWorkspaceAccess(project);
        return;
      case 'moveUp':
        onMove(project.id, 'up');
        return;
      case 'moveDown':
        onMove(project.id, 'down');
        return;
      case 'duplicate':
        void handleDuplicate();
        return;
      case 'archive':
        void handleSetArchived(!isArchived);
        return;
      case 'delete':
        onOpenDelete(project);
        return;
    }
  };

  // Бейджи (число задач + индикатор команды) прячем при hover/focus/открытом меню —
  // на их месте появляется кнопка «три точки».
  const actionsActive = menuOpen;

  return (
    <>
      <NavLink
        to={`/projects/${project.id}`}
        // listeners/attributes на ссылке: тащим за всю строку. Мышь — порог 8px; тач —
        // long-press, чтобы тап-навигация и скролл списка не превращались в drag.
        {...(reorderable ? listeners : {})}
        {...(reorderable ? attributes : {})}
        className={({ isActive }) =>
          cn(
            'relative flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors',
            // Телефон/планшет (drawer): строка — тач-цель 44px; справа всегда видны число
            // задач и «три точки», имя обрезается до них, а не уезжает под них.
            'max-md:min-h-11 max-md:pe-[4.5rem]',
            'hover:bg-hover',
            'cursor-pointer',
            // Дизайн C4: текущий проект — плотная подложка и полужирное имя.
            isActive && 'bg-active font-semibold text-foreground',
            isArchived && 'opacity-50',
            // На active drag — grab-cursor, иначе обычная pointer-рука (это всё-таки ссылка).
            reorderable && isDragging && 'cursor-grabbing',
          )
        }
      >
        {() => (
          <>
            <span className="relative shrink-0">
              {project.icon ? (
                <span className="grid size-5 place-items-center overflow-hidden text-base leading-none" aria-hidden>
                  <ProjectIconView icon={project.icon} pixelSize={18} />
                </span>
              ) : (
                <span
                  className={cn(
                    'grid size-[18px] place-items-center rounded-[5px] bg-tone-bg text-[10px] font-bold leading-none text-tone-fg dark:text-tone',
                    projectToneClass(project.id),
                  )}
                  aria-hidden
                >
                  {(project.name.trim()[0] ?? '?').toUpperCase()}
                </span>
              )}
              {project.gitRepoUrl && (
                <span
                  aria-hidden
                  className="absolute -inset-be-0.5 -end-0.5 size-1.5 rounded-full bg-done ring-2 ring-sidebar"
                />
              )}
            </span>
            <span className="min-w-0 flex-1 truncate">
              <Highlight text={project.name} query={highlightQuery ?? ''} />
            </span>
            {/* Общий проект (db/182) — в нескольких пространствах. */}
            {(project.sharedWorkspaces?.length ?? 0) > 1 && (
              <Network
                className={cn(
                  'size-3.5 shrink-0 text-muted-foreground transition-opacity',
                  'group-hover:opacity-0 group-focus-within:opacity-0 max-md:opacity-0',
                  actionsActive && 'opacity-0',
                )}
                aria-label={`Общий проект: ${(project.sharedWorkspaces ?? []).map((w) => w.name).join(', ')}`}
              />
            )}
            {(project.memberCount ?? 0) > 1 && (
              <Users
                className={cn(
                  'size-3.5 shrink-0 text-muted-foreground transition-opacity',
                  'group-hover:opacity-0 group-focus-within:opacity-0 max-md:opacity-0',
                  actionsActive && 'opacity-0',
                )}
                aria-label="Совместный проект"
              />
            )}
          </>
        )}
      </NavLink>

      {/* Число задач — появляется по наведению, слева от кнопки «три точки» (right-1, size-7). */}
      {(project.taskCount ?? 0) > 0 && (
        <span
          aria-label={`Задач: ${project.taskCount}`}
          className={cn(
            'pointer-events-none absolute end-8 inset-bs-1/2 -translate-y-1/2 text-xs leading-5 tabular-nums text-muted-foreground max-md:end-11',
            'opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100',
            actionsActive && 'opacity-100',
          )}
        >
          {project.taskCount}
        </span>
      )}

      {/* «Три точки»: видны при наведении/фокусе строки, при открытом меню и на мобиле. */}
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Действия проекта «${project.name}»`}
            // Не даём нажатию инициировать drag строки (mousedown/touchstart — активаторы dnd-kit).
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            className={cn(
              // На телефоне — 40px (в 28px пальцем попадали в саму строку и открывали проект).
              'absolute end-1 inset-bs-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition-colors duration-200 hover:bg-active hover:text-foreground max-md:end-0.5 max-md:size-10',
              'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100',
              menuOpen && 'opacity-100',
            )}
          >
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="right" align="start" className="w-52">
          {menuItems.map((item, i) => {
            const Icon = menuIcons[item.action];
            const prev = menuItems[i - 1];
            return (
              <Fragment key={item.action}>
                {prev && prev.section !== item.section && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  disabled={item.disabled}
                  onSelect={() => runMenuAction(item.action)}
                  className={cn(item.destructive && 'text-destructive focus:text-destructive')}
                >
                  <Icon />
                  {item.label}
                </DropdownMenuItem>
              </Fragment>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
});

// Один проект в секции. Хелпер выносит общий рендер строк (skeleton иначе разрастается).
function ProjectGroup({
  projects,
  bucket,
  reorderable,
  activeProjectId,
  onReorderEnd,
  onMove,
  highlightQuery,
  onOpenRename,
  onOpenDelete,
  onOpenWorkspaceAccess,
}: RowDialogHandlers & {
  projects: readonly Project[];
  bucket: Bucket;
  reorderable: boolean;
  activeProjectId: string | null;
  onReorderEnd: (event: DragEndEvent) => void;
  onMove: (projectId: string, dir: MoveDir) => void;
  highlightQuery?: string;
}): React.ReactElement {
  // Мышь — порог 8px (быстрый reorder). Тач — long-press ~220мс, чтобы скролл списка
  // проектов пальцем не «хватал» строку (строки — это ещё и навигация по тапу).
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const sortableIds = useMemo(() => projects.map((p) => `${bucket}-${p.id}`), [projects, bucket]);
  const suppressClick = useSuppressClickAfterDrag();

  const rows = (
    <div className="space-y-1">
      {projects.map((p, idx) => (
        <SidebarProjectRow
          key={`${bucket}-${p.id}`}
          project={p}
          bucket={bucket}
          reorderable={reorderable}
          isFirst={idx === 0}
          isLast={idx === projects.length - 1}
          isActiveRoute={activeProjectId === p.id}
          onMove={onMove}
          highlightQuery={highlightQuery}
          onOpenRename={onOpenRename}
          onOpenDelete={onOpenDelete}
          onOpenWorkspaceAccess={onOpenWorkspaceAccess}
        />
      ))}
    </div>
  );

  if (!reorderable) return rows;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={suppressClick.start}
      onDragEnd={(event) => {
        suppressClick.release();
        onReorderEnd(event);
      }}
      onDragCancel={suppressClick.release}
    >
      <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
        {rows}
      </SortableContext>
    </DndContext>
  );
}

// Клик, которым заканчивается перетаскивание строки.
function useSuppressClickAfterDrag(): { start: () => void; release: () => void } {
  const blockRef = useRef<((event: MouseEvent) => void) | null>(null);
  const release = useCallback((): void => {
    const block = blockRef.current;
    if (!block) return;
    blockRef.current = null;
    window.setTimeout(() => window.removeEventListener('click', block, true), 50);
  }, []);
  const start = useCallback((): void => {
    if (blockRef.current) return;
    const block = (event: MouseEvent): void => event.preventDefault();
    blockRef.current = block;
    window.addEventListener('click', block, true);
  }, []);
  useEffect(() => release, [release]);
  return { start, release };
}

// Лимит проектов на тариф. Сейчас у всех безлимит → показываем ∞.
const PROJECT_LIMIT = Infinity;

export const SidebarProjectList = memo(function SidebarProjectList(): React.ReactElement {
  const { data, loading, error } = useProjects();
  const { refresh: refreshProjects } = useProjectsContext();
  const { reorder } = useReorderProjects();
  const { open: openNewProject } = useNewProjectDialog();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { collapsed: favCollapsed, toggle: toggleFavCollapsed } =
    useSidebarSectionCollapse('favorites');
  const { collapsed: mainCollapsed, toggle: toggleMainCollapsed } =
    useSidebarSectionCollapse('main');
  const { collapsed: archivedCollapsed, toggle: toggleArchivedCollapsed } =
    useSidebarSectionCollapse('archived', true);
  const [query, setQuery] = useState('');
  const [listScrolled, setListScrolled] = useState(false);
  // Single shared dialog state for the entire project list instead of mounting 2-3 Radix Dialogs per row.
  const [activeDialog, setActiveDialog] = useState<ProjectDialogState | null>(null);
  const taskSearch = useSidebarTaskSearch(query);

  const activeProjectId = useMemo(() => {
    const match = /^\/projects\/([^/]+)(?:\/|$)/.exec(pathname);
    return match ? match[1] : null;
  }, [pathname]);

  const onOpenRename = useCallback(
    (project: Project): void => setActiveDialog({ kind: 'rename', project }),
    [],
  );
  const onOpenDelete = useCallback(
    (project: Project): void => setActiveDialog({ kind: 'delete', project }),
    [],
  );
  const onOpenWorkspaceAccess = useCallback(
    (project: Project): void => setActiveDialog({ kind: 'workspaceAccess', project }),
    [],
  );
  const handleDialogOpenChange = useCallback((open: boolean): void => {
    if (!open) setActiveDialog(null);
  }, []);

  // Inbox-проект скрываем — он рендерится отдельным пунктом в Sidebar.
  const all = useMemo(() => (data ?? []).filter((p) => !p.isInbox), [data]);
  const visible = useMemo(() => all.filter((p) => p.status !== 'archived'), [all]);
  const archived = useMemo(() => all.filter((p) => p.status === 'archived'), [all]);

  const q = query.trim();
  const searching = q.length > 0;
  const favoritesAll = useMemo(() => visible.filter((p) => p.isFavorite), [visible]);
  const favorites = useMemo(
    () => (searching ? favoritesAll.filter((p) => matchesKeyboardLayoutQuery(p.name, q)) : favoritesAll),
    [searching, favoritesAll, q],
  );
  const regular = useMemo(
    () => (searching ? visible.filter((p) => matchesKeyboardLayoutQuery(p.name, q)) : visible),
    [searching, visible, q],
  );

  const regularIdsRef = useRef<readonly string[]>([]);
  useEffect(() => {
    regularIdsRef.current = regular.map((p) => p.id);
  }, [regular]);

  const handleRegularDragEnd = useCallback(
    (event: DragEndEvent): void => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const ids = regularIdsRef.current;
      const oldIndex = ids.indexOf(stripBucket(String(active.id)));
      const newIndex = ids.indexOf(stripBucket(String(over.id)));
      if (oldIndex < 0 || newIndex < 0) return;
      const next = arrayMove([...ids], oldIndex, newIndex);
      void reorder([...ids], next);
    },
    [reorder],
  );

  const moveInRegular = useCallback(
    (projectId: string, dir: MoveDir): void => {
      const ids = regularIdsRef.current;
      const i = ids.indexOf(projectId);
      const j = dir === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= ids.length) return;
      const next = arrayMove([...ids], i, j);
      void reorder([...ids], next);
    },
    [reorder],
  );

  if (loading) return <SidebarSkeleton />;

  if (error) {
    return (
      <p className="px-2 py-1.5 text-sm text-destructive">
        Не&nbsp;удалось загрузить список проектов.
      </p>
    );
  }

  const myProjectsHeader = (
    <div className="sticky inset-bs-0 z-10 flex items-center justify-between gap-1 rounded bg-sidebar px-2 py-1.5">
      <button
        type="button"
        onClick={toggleMainCollapsed}
        aria-expanded={!mainCollapsed}
        className="group flex flex-1 items-center rounded text-start text-xs font-medium text-muted-foreground/80 hover:text-foreground"
      >
        <ChevronDown
          className={cn(
            'order-last ms-1.5 h-3 w-3 shrink-0 opacity-0 transition-opacity duration-200 ease-out motion-safe:transition-[opacity,transform] group-hover:opacity-100 group-focus-visible:opacity-100',
            mainCollapsed && '-rotate-90',
          )}
        />
        <span>Мои проекты</span>
        <span className="ms-1.5 tabular-nums opacity-70">
          {PROJECT_LIMIT === Infinity ? visible.length : `${visible.length}/${PROJECT_LIMIT}`}
        </span>
      </button>
      <button
        type="button"
        onClick={openNewProject}
        aria-label="Новый проект"
        className="group grid size-6 shrink-0 place-items-center rounded text-muted-foreground transition-[color,background-color,border-color,box-shadow,opacity] motion-safe:transition hover:bg-foreground/[0.06] hover:text-foreground active:scale-90 dark:hover:bg-white/10"
      >
        <Plus className="size-4 motion-safe:transition-transform duration-300 group-hover:rotate-90" />
      </button>
    </div>
  );

  if (all.length === 0) {
    return (
      <div className="space-y-1.5">
        {myProjectsHeader}
        <p className="px-2 py-1.5 text-sm text-muted-foreground">Проектов пока нет.</p>
      </div>
    );
  }

  const showFavoritesSection = !searching && favoritesAll.length > 0;
  const reorderable = !searching;
  const hasTaskMatches = taskSearch.results.length > 0;
  const hasProjectMatches = regular.length > 0;
  const nothingFound = searching && !taskSearch.loading && !hasTaskMatches && !hasProjectMatches;
  const deleteProject =
    activeDialog?.kind === 'delete' &&
    hasOwnerRights(activeDialog.project.role) &&
    !activeDialog.project.isInbox
      ? activeDialog.project
      : null;

  return (
    <div className="flex h-full flex-col gap-2">
      {visible.length > 1 && (
        <div className="relative shrink-0">
          <FolderSearch className="pointer-events-none absolute start-2 inset-bs-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Проект, задачи"
            aria-label="Поиск: проект, задачи"
            className="h-8 w-full ps-7 text-sm"
          />
        </div>
      )}

      <div
        className="pf-scroll-visible pf-scroll-fade pf-scroll-fade-top -mx-1 min-h-0 flex-1 space-y-4 px-1"
        data-pf-list-scrolled={listScrolled ? 'true' : 'false'}
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 0;
          setListScrolled((v) => (v === next ? v : next));
        }}
      >
        {searching ? (
          hasTaskMatches && <SidebarTaskResults results={taskSearch.results} query={query} />
        ) : (
          <RecentTasksBlock />
        )}

        {showFavoritesSection && favorites.length > 0 && (
          <div className="space-y-1 pbe-1">
            <button
              type="button"
              onClick={toggleFavCollapsed}
              aria-expanded={!favCollapsed}
              className="group sticky inset-bs-0 z-10 flex w-full items-center rounded bg-sidebar px-2 py-1.5 text-start text-xs font-medium text-muted-foreground/80 hover:text-foreground"
            >
              <ChevronDown
                className={cn(
                  'order-last ms-1.5 h-3 w-3 shrink-0 opacity-0 transition-opacity duration-200 ease-out motion-safe:transition-[opacity,transform] group-hover:opacity-100 group-focus-visible:opacity-100',
                  favCollapsed && '-rotate-90',
                )}
              />
              <span>Избранное</span>
            </button>
            <Collapse open={!favCollapsed}>
              <ProjectGroup
                projects={favorites}
                bucket="favorites"
                reorderable={false}
                activeProjectId={activeProjectId}
                onReorderEnd={NOOP_DRAG}
                onMove={NOOP_MOVE}
                onOpenRename={onOpenRename}
                onOpenDelete={onOpenDelete}
                onOpenWorkspaceAccess={onOpenWorkspaceAccess}
              />
            </Collapse>
          </div>
        )}

        {(!searching || hasProjectMatches) && (
          <div className="space-y-1">
            {myProjectsHeader}
            <Collapse open={!mainCollapsed}>
              {regular.length > 0 ? (
                <ProjectGroup
                  projects={regular}
                  bucket="main"
                  reorderable={reorderable}
                  activeProjectId={activeProjectId}
                  onReorderEnd={handleRegularDragEnd}
                  onMove={moveInRegular}
                  highlightQuery={searching ? query : undefined}
                  onOpenRename={onOpenRename}
                  onOpenDelete={onOpenDelete}
                  onOpenWorkspaceAccess={onOpenWorkspaceAccess}
                />
              ) : null}
            </Collapse>
          </div>
        )}

        {nothingFound && (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">Ничего не найдено.</p>
        )}

        {!searching && (
          <div className="space-y-1 pbs-1">
            <button
              type="button"
              onClick={toggleArchivedCollapsed}
              aria-expanded={!archivedCollapsed}
              className="group sticky inset-bs-0 z-10 flex w-full items-center rounded bg-sidebar px-2 py-1.5 text-start text-xs font-medium text-muted-foreground/80 hover:text-foreground"
            >
              <ChevronDown
                className={cn(
                  'order-last ms-1.5 h-3 w-3 shrink-0 opacity-0 transition-opacity duration-200 ease-out motion-safe:transition-[opacity,transform] group-hover:opacity-100 group-focus-visible:opacity-100',
                  archivedCollapsed && '-rotate-90',
                )}
              />
              <span>Архивные</span>
              {archived.length > 0 && (
                <span className="ms-1.5 tabular-nums opacity-70">{archived.length}</span>
              )}
            </button>
            <Collapse open={!archivedCollapsed}>
              {archived.length > 0 ? (
                <ProjectGroup
                  projects={archived}
                  bucket="main"
                  reorderable={false}
                  activeProjectId={activeProjectId}
                  onReorderEnd={NOOP_DRAG}
                  onMove={NOOP_MOVE}
                  onOpenRename={onOpenRename}
                  onOpenDelete={onOpenDelete}
                  onOpenWorkspaceAccess={onOpenWorkspaceAccess}
                />
              ) : (
                <p className="px-2 py-1.5 text-xs text-muted-foreground/70">Нет архивных проектов.</p>
              )}
            </Collapse>
          </div>
        )}
      </div>

      {activeDialog?.kind === 'rename' && (
        <RenameProjectDialog
          open
          onOpenChange={handleDialogOpenChange}
          projectId={activeDialog.project.id}
          currentName={activeDialog.project.name}
        />
      )}

      {activeDialog?.kind === 'workspaceAccess' && (
        <ProjectWorkspaceAccessDialog
          open
          onOpenChange={handleDialogOpenChange}
          projectId={activeDialog.project.id}
          projectName={activeDialog.project.name}
          onSaved={refreshProjects}
        />
      )}

      {deleteProject && (
        <DeleteProjectDialog
          open
          onOpenChange={handleDialogOpenChange}
          projectId={deleteProject.id}
          projectName={deleteProject.name}
          otherMemberCount={Math.max(0, (deleteProject.memberCount ?? 1) - 1)}
          onDeleted={() => {
            if (window.location.pathname.startsWith(`/projects/${deleteProject.id}`)) {
              navigate('/');
            }
            refreshProjects();
          }}
        />
      )}
    </div>
  );
});

// `${bucket}-${projectId}` → `projectId`.
function stripBucket(sortableId: string): string {
  if (sortableId.startsWith('favorites-')) return sortableId.slice('favorites-'.length);
  if (sortableId.startsWith('main-')) return sortableId.slice('main-'.length);
  return sortableId;
}
