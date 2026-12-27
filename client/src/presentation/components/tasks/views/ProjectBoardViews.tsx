import { ProjectViewSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { plural } from '@/lib/i18n/runtime';
import { Skeleton } from '@/components/ui/skeleton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOptionalProjectsContext } from '@/presentation/hooks/ProjectsProvider';
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ChevronDown,
  Copy,
  Database,
  FileText,
  GitBranch,
  LayoutGrid,
  Link as LinkIcon,
  PanelsTopLeft,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { useEdgeFade } from '@/presentation/components/layout/EdgeFadeScroller';
import { trackProjectAction } from '@/lib/productAnalytics';
import type { TaskStatus } from '@/domain/task/Task';
import type { TaskTemplate } from '@/domain/task/TaskTemplate';
import { PRIORITY_META } from '@/domain/task/priorityMeta';
import { VISIBLE_KANBAN_STATUSES } from '@/domain/kanban/KanbanSettings';
import {
  BOARD_VIEW_TYPES,
  BOARD_VIEW_TYPE_LABELS,
  type BoardView,
  type BoardViewType,
} from '@/domain/project/BoardView';
import { useContainer } from '@/infrastructure/di/container';
import { PROJECT_CHANGED_EVENT } from '@/presentation/hooks/useNotificationStream';
import { useRightPanelWidth } from '@/presentation/layout/rightPanelContext';
import { STATUS_LABEL } from '../statusLabels';
import { KanbanBoard } from '../KanbanBoard';
import { useBoardStickyTop } from '../useBoardStickyTop';
import { ListView } from './ListView';
import { CalendarView } from './CalendarView';
import { TimelineView } from './TimelineView';
import {
  EMPTY_PER_VIEW_STATE,
  STATUS_DOT,
  sortKeyLabel,
  hasActiveFilters,
  perViewFromConfig,
  perViewToConfig,
  type PerViewState,
  type TableViewState,
  type ViewColorRule,
  type ViewFilters,
  type ViewGrouping,
  type ViewLayoutState,
  type ViewSort,
} from './viewShared';
import { type MenuEntry } from './menuEntries';
import { ViewsOverflowMenu } from './ViewsOverflowMenu';
import type { Props, ViewCreateRequest, ViewTabDisplay } from './board/boardShared';
import {
  DEFAULT_VIEW_ID,
  DUE_FILTER_LABELS,
  PLUS_METRICS_CLASS,
  TAB_GAP,
  TAB_METRICS_CLASS,
  VIEWS_MORE_METRICS_CLASS,
  VIEW_TYPE_ICONS,
} from './board/boardShared';
import { AddFilterChip, FilterChipPopover, FilterMenu, SortMenu } from './board/FilterControls';
import { NewViewPanel } from './board/NewViewPanel';
import { BoardSidePanel } from './board/SidePanel';
import { ToolbarIcon } from './board/ToolbarIcon';
import { ViewIconGlyph } from './board/ViewIconGlyph';
import { ViewSettingsCard } from './board/ViewSettingsCard';
import { ViewTab } from './board/ViewTab';
import { TableView } from './TableView';
import { IdeaPlanDialog } from '@/presentation/components/ai/IdeaPlanDialog';

export { VIEW_TYPE_ICONS, VIEWS_MORE_METRICS_CLASS } from './board/boardShared';
export type { ViewIconLike, ViewTabDisplay, ViewCreateRequest } from './board/boardShared';
export { ViewIconGlyph } from './board/ViewIconGlyph';

// === Вью доски проекта (Notion-style) ===
// Строка вкладок: «Доска» (неявный канбан) + пользовательские вью из БД, overflow — «N ещё…»,
// «+» — правая панель создания. Справа тулбар вью: фильтр / сортировка / поиск / настройки /
// синяя «Создать». Активная вью — localStorage пер-проект; `?view=<id>` в URL важнее
// (для «Скопировать ссылку на отображение»).
export function ProjectBoardViews({
  projectId,
  projectName,
  memberCount,
  canEdit = true,
  canManage: canManageProp,
  onOpenAutomation,
  bleedNegClass = '',
  bleedPadClass = '',
}: Props): React.ReactElement {
  const { boardViewRepository, taskTemplateRepository } = useContainer();
  const navigate = useNavigate();
  // Гость общего проекта (db/182) ведёт задачи, а Студия (сайт проекта) — за основным пространством.
  const guestProject = useOptionalProjectsContext()?.data?.find((p) => p.id === projectId)?.guest === true;
  // Views, columns and automation stay with the project's own workspace: a guest of a
  // shared project (db/182) creates and moves tasks but does not manage the board.
  const canManage = canEdit && (canManageProp ?? true) && !guestProject;
  const [attachChipsFade, chipsFadeProps] = useEdgeFade();
  const rightPanelWidth = useRightPanelWidth();
  const storageKey = `pf:board-view:${projectId}`;
  const [views, setViews] = useState<BoardView[] | null>(null);
  const [activeId, setActiveId] = useState<string>(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('view');
      if (fromUrl) return fromUrl;
      return localStorage.getItem(storageKey) ?? DEFAULT_VIEW_ID;
    } catch {
      return DEFAULT_VIEW_ID;
    }
  });
  const [renameTarget, setRenameTarget] = useState<BoardView | null>(null);
  // Имя дефолтной вкладки «Доска» (сама вкладка в БД не хранится) — локально на устройстве.
  const boardNameKey = `pf:board-tab-name:${projectId}`;
  const [boardName, setBoardName] = useState<string>(() => {
    try {
      return localStorage.getItem(boardNameKey) ?? 'Доска';
    } catch {
      return 'Доска';
    }
  });
  const [boardRenameOpen, setBoardRenameOpen] = useState(false);
  const displayStorageKey = `pf:view-tab-display:${projectId}`;
  const [tabDisplay, setTabDisplay] = useState<Record<string, ViewTabDisplay>>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(displayStorageKey) ?? '{}') as Record<
        string,
        ViewTabDisplay
      >;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const displayFor = (id: string): ViewTabDisplay => tabDisplay[id] ?? 'text-icon';
  const setDisplayFor = (id: string, display: ViewTabDisplay): void => {
    setTabDisplay((current) => {
      const next = { ...current, [id]: display };
      try {
        localStorage.setItem(displayStorageKey, JSON.stringify(next));
      } catch {
        /* local preference remains in memory */
      }
      return next;
    });
  };
  const renameBoard = (name: string): void => {
    setBoardName(name);
    setBoardRenameOpen(false);
    try {
      localStorage.setItem(boardNameKey, name);
    } catch {
      /* ignore */
    }
  };
  const [deleteTarget, setDeleteTarget] = useState<BoardView | null>(null);
  // 'newview' — правая панель сразу после создания вью (Notion New view → Done →
  // View settings); 'settings' — полные настройки. Новое свойство создаётся прямо
  // в таблице и открывает меню собственного заголовка.
  const [panel, setPanel] = useState<'settings' | 'newview' | null>(null);
  const [settingsFocusName, setSettingsFocusName] = useState(false);
  const openSettings = (focusName = false): void => {
    setSettingsFocusName(focusName);
    setPanel('settings');
  };
  // Фильтры/сортировка — пер-вью, живут в памяти вкладки (смена вью не сбрасывает).
  const [perView, setPerView] = useState<Record<string, PerViewState>>({});
  const [searchOpen, setSearchOpen] = useState(false);
  const [ideaPlanOpen, setIdeaPlanOpen] = useState(false);
  const [createReq, setCreateReq] = useState<ViewCreateRequest | null>(null);

  // Линия закрепления шапок колонок: под крошками (#pf-project-crumbs) и плашками
  // (#pf-sticky-banners) страницы, с учётом верхней кромки <main> (мобильная шапка).
  const stickyTop = useBoardStickyTop();

  // Шаблоны задач (db/108) — пункты в шевроне «Создать ▾» (Notion Templates).
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const refetchTemplates = useCallback(async (): Promise<void> => {
    try {
      setTemplates(await taskTemplateRepository.list(projectId));
    } catch {
      // Тихо: без шаблонов «Создать» работает как обычно.
    }
  }, [taskTemplateRepository, projectId]);
  useEffect(() => {
    void refetchTemplates();
  }, [refetchTemplates]);

  const refetch = useCallback(async (): Promise<void> => {
    try {
      setViews(await boardViewRepository.list(projectId));
    } catch {
      // Тихо: без списка вью остаётся дефолтная «Доска» — страница работоспособна.
      setViews((prev) => prev ?? []);
    }
  }, [boardViewRepository, projectId]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  // Вью — shared-состояние проекта: ловим SSE «проект изменился» (кто-то добавил/удалил).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onChanged = (e: Event): void => {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId !== projectId) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void refetch();
        void refetchTemplates();
      }, 400);
    };
    window.addEventListener(PROJECT_CHANGED_EVENT, onChanged);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener(PROJECT_CHANGED_EVENT, onChanged);
    };
  }, [projectId, refetch, refetchTemplates]);

  const selectView = (id: string): void => {
    setActiveId(id);
    setSearchOpen(false);
    setCreateReq(null);
    try {
      localStorage.setItem(storageKey, id);
    } catch {
      /* ignore */
    }
    // Синхронизируем ?view= с активной вкладкой: иначе оставшийся от «Скопировать
    // ссылку» параметр при перезагрузке перебивал бы localStorage и открывал не ту
    // вкладку. replaceState — без навигации (activeId ведём в стейте).
    try {
      const url = new URL(window.location.href);
      if (id === DEFAULT_VIEW_ID) url.searchParams.delete('view');
      else url.searchParams.set('view', id);
      window.history.replaceState(window.history.state, '', url.toString());
    } catch {
      /* ignore */
    }
  };

  // Сохранённая вью удалена (нами или коллегой) → падаем на дефолтную «Доску».
  useEffect(() => {
    if (views === null || activeId === DEFAULT_VIEW_ID) return;
    if (!views.some((v) => v.id === activeId)) selectView(DEFAULT_VIEW_ID);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views, activeId]);

  const active = useMemo(
    () => (views ?? []).find((v) => v.id === activeId) ?? null,
    [views, activeId],
  );
  const activeType: BoardViewType = active?.type ?? 'kanban';
  const isKanban = activeId === DEFAULT_VIEW_ID || activeType === 'kanban';
  useEffect(() => {
    if (!views) return;
    try { localStorage.setItem(`pf:view-layouts:${projectId}`, JSON.stringify(Object.fromEntries(views.map(view => [view.id, view.type])))); } catch { /* Optional layout hint for the next load. */ }
  }, [views, projectId]);

  const state: PerViewState = perView[activeId] ?? EMPTY_PER_VIEW_STATE;
  useEffect(() => {
    const onTaskCreated = (event: Event): void => {
      const detail = (event as CustomEvent<{ projectId?: string; taskId?: string }>).detail;
      if (detail?.projectId !== projectId || !detail.taskId) return;
      window.setTimeout(() => {
        const element = document.querySelector<HTMLElement>(
          `[data-pf-task-id="${CSS.escape(detail.taskId!)}"]`,
        );
        if (!element) return;
        element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        const hadTabIndex = element.hasAttribute('tabindex');
        if (!hadTabIndex) element.tabIndex = -1;
        element.focus({ preventScroll: true });
        element.classList.add('pf-created-flash');
        window.setTimeout(() => {
          element.classList.remove('pf-created-flash');
          if (!hadTabIndex) element.removeAttribute('tabindex');
        }, 1800);
      }, 80);
    };
    window.addEventListener('pf:task-created', onTaskCreated);
    return () => window.removeEventListener('pf:task-created', onTaskCreated);
  }, [projectId]);
  const setTableState = (patch: Partial<TableViewState>): void =>
    setPerView((prev) => ({
      ...prev,
      [activeId]: { ...state, table: { ...state.table, ...patch } },
    }));
  const setGrouping = (grouping: ViewGrouping | null): void =>
    setPerView((prev) => ({ ...prev, [activeId]: { ...state, grouping } }));
  const setColorRules = (colorRules: ViewColorRule[]): void =>
    setPerView((prev) => ({ ...prev, [activeId]: { ...state, colorRules } }));
  const setCalendarMode = (calendarMode: 'month' | 'week'): void =>
    setPerView((prev) => ({ ...prev, [activeId]: { ...state, calendarMode } }));
  // Кастомная эмодзи-иконка вью (Notion view icon) — живёт в config, синкается как всё.
  const setViewIcon = (icon: string | null): void =>
    setPerView((prev) => ({ ...prev, [activeId]: { ...state, icon } }));
  const setLayoutState = (patch: Partial<ViewLayoutState>): void =>
    setPerView((prev) => ({
      ...prev,
      [activeId]: { ...state, layout: { ...state.layout, ...patch } },
    }));

  // Гидратация пер-вью состояния из серверного config (только впервые увиденные вью —
  // локальные несохранённые правки не затираем).
  useEffect(() => {
    if (!views) return;
    setPerView((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const v of views) {
        if (!(v.id in next) && v.config) {
          next[v.id] = perViewFromConfig(v.config);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [views]);

  // Автосохранение конфига активной вью на сервер (debounce; query не сохраняем).
  const lastSavedRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!canManage) return;
    if (activeId === DEFAULT_VIEW_ID) return;
    if (!views?.some((v) => v.id === activeId)) return;
    const st = perView[activeId];
    if (!st) return;
    const config = perViewToConfig({ ...st, filters: { ...st.filters, query: '' } });
    const json = JSON.stringify(config);
    const baseline =
      lastSavedRef.current[activeId] ??
      JSON.stringify(
        perViewToConfig(perViewFromConfig(views.find((v) => v.id === activeId)?.config ?? null)),
      );
    if (json === baseline) return;
    const t = window.setTimeout(() => {
      lastSavedRef.current[activeId] = json;
      void boardViewRepository
        .update(projectId, activeId, { config: config as Record<string, unknown> })
        .catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(t);
  }, [perView, activeId, views, boardViewRepository, projectId, canManage]);
  const setFilters = (patch: Partial<ViewFilters>): void => {
    setPerView((prev) => ({
      ...prev,
      [activeId]: { ...state, filters: { ...state.filters, ...patch } },
    }));
    if (Object.keys(patch).some((key) => key !== 'query')) {
      trackProjectAction({ projectId, action: 'filter_tasks', result: 'success' });
    }
  };
  const setSort = (sort: ViewSort | null): void =>
    setPerView((prev) => ({ ...prev, [activeId]: { ...state, sort } }));
  // «Скрыть все» / «Показать все» в панели «Видимость свойств».
  const setHiddenCols = (keys: string[]): void =>
    setPerView((prev) => ({ ...prev, [activeId]: { ...state, hidden: keys } }));
  // col: ViewColumn | `p:<propertyId>` — кастомные колонки тоже скрываются.
  const toggleColumn = (col: string): void =>
    setPerView((prev) => ({
      ...prev,
      [activeId]: {
        ...state,
        hidden: state.hidden.includes(col)
          ? state.hidden.filter((c) => c !== col)
          : [...state.hidden, col],
      },
    }));

  const handleCreate = async (name: string, type: BoardViewType): Promise<void> => {
    if (!canManage) {
      toast.info('Наблюдатель может просматривать проект, но не менять представления.');
      return;
    }
    try {
      const view = await boardViewRepository.create(projectId, name, type);
      setViews((prev) => [...(prev ?? []), view]);
      selectView(view.id);
      // Notion: после создания справа открывается панель «Новое отображение» (тип/имя → Done).
      setPanel('newview');
    } catch (e) {
      toast.error(`Не удалось создать отображение: ${(e as Error).message}`);
    }
  };

  // Drag-reorder вкладок в окне «ещё…»: оптимистично переставляем локально,
  // затем PATCH sortOrder только изменившимся вью.
  const handleReorder = (orderedIds: string[]): void => {
    if (!canManage) return;
    const current = views ?? [];
    const byId = new Map(current.map((v) => [v.id, v]));
    const next = orderedIds
      .map((id, i) => {
        const v = byId.get(id);
        return v ? { ...v, sortOrder: i + 1 } : null;
      })
      .filter((v): v is BoardView => v !== null);
    setViews(next);
    for (const v of next) {
      const prev = byId.get(v.id);
      if (prev && prev.sortOrder !== v.sortOrder) {
        boardViewRepository
          .update(projectId, v.id, { sortOrder: v.sortOrder })
          .catch((e: unknown) => {
            toast.error(`Не удалось изменить порядок: ${(e as Error).message}`);
            void refetch();
          });
      }
    }
  };

  const handleUpdate = async (
    view: BoardView,
    patch: { name?: string; type?: BoardViewType },
  ): Promise<void> => {
    if (!canManage) return;
    try {
      const updated = await boardViewRepository.update(projectId, view.id, patch);
      setViews((prev) => (prev ?? []).map((v) => (v.id === view.id ? updated : v)));
      setRenameTarget(null);
    } catch (e) {
      toast.error(`Не удалось изменить отображение: ${(e as Error).message}`);
    }
  };

  const handleDuplicate = async (view: BoardView): Promise<void> => {
    if (!canManage) return;
    try {
      const copy = await boardViewRepository.duplicate(projectId, view.id);
      setViews((prev) => [...(prev ?? []), copy]);
      selectView(copy.id);
    } catch (e) {
      toast.error(`Не удалось дублировать: ${(e as Error).message}`);
    }
  };

  const handleDelete = async (view: BoardView): Promise<void> => {
    if (!canManage) return;
    try {
      await boardViewRepository.remove(projectId, view.id);
      setViews((prev) => (prev ?? []).filter((v) => v.id !== view.id));
      if (activeId === view.id) selectView(DEFAULT_VIEW_ID);
      setDeleteTarget(null);
      setPanel(null);
    } catch (e) {
      toast.error(`Не удалось удалить: ${(e as Error).message}`);
    }
  };

  const copyViewLink = (view: BoardView): void => {
    const url = `${window.location.origin}${window.location.pathname}?view=${view.id}`;
    void navigator.clipboard
      .writeText(url)
      .then(() => toast.success('Ссылка на отображение скопирована'))
      .catch(() => toast.error('Не удалось скопировать ссылку'));
  };

  const allViewsSorted = views ?? [];

  // Notion: вкладки занимают ВСЮ доступную ширину до тулбара. Сколько влезает —
  // меряем по невидимой строке-линейке (реплики вкладок) + ширине контейнера
  // (ResizeObserver). Влезли все — hover-«+»; нет — «ещё N…» вместо него.
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const tabsMeasureRef = useRef<HTMLDivElement | null>(null);
  const [fitCount, setFitCount] = useState<number>(Number.MAX_SAFE_INTEGER);
  useEffect(() => {
    const wrap = tabsWrapRef.current;
    const meas = tabsMeasureRef.current;
    if (!wrap || !meas) return;
    const recompute = (): void => {
      const avail = wrap.clientWidth;
      const kids = Array.from(meas.children) as HTMLElement[];
      // [0] «Доска», [1..n] вью, [n+1] «ещё N…», [n+2] «+»
      if (kids.length < 3) return;
      const boardW = kids[0]!.offsetWidth;
      const moreW = kids[kids.length - 2]!.offsetWidth;
      const plusW = kids[kids.length - 1]!.offsetWidth;
      const tabW = kids.slice(1, -2).map((k) => k.offsetWidth);
      const totalTabs = tabW.reduce((s, w) => s + TAB_GAP + w, 0);
      let next: number;
      if (boardW + totalTabs + TAB_GAP + plusW <= avail) {
        next = tabW.length; // влезают все + «+»
      } else {
        let used = boardW;
        next = 0;
        for (const w of tabW) {
          if (used + TAB_GAP + w + TAB_GAP + moreW <= avail) {
            used += TAB_GAP + w;
            next += 1;
          } else break;
        }
      }
      setFitCount((prev) => (prev === next ? prev : next));
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(wrap);
    ro.observe(meas);
    return () => ro.disconnect();
  }, [views, boardName, perView, tabDisplay]);

  // Overflow вкладок: первые N видимы; активная из хвоста подменяет последнюю видимую.
  const { visibleViews, hiddenViews } = useMemo(() => {
    const allViews = views ?? [];
    const limit = Math.max(0, fitCount);
    if (allViews.length <= limit) return { visibleViews: allViews, hiddenViews: [] };
    const visible = allViews.slice(0, limit);
    const hidden = allViews.slice(limit);
    const activeHiddenIdx = hidden.findIndex((v) => v.id === activeId);
    if (activeHiddenIdx >= 0 && visible.length > 0) {
      const swapped = visible[visible.length - 1]!;
      visible[visible.length - 1] = hidden[activeHiddenIdx]!;
      hidden[activeHiddenIdx] = swapped;
    }
    return { visibleViews: visible, hiddenViews: hidden };
  }, [views, activeId, fitCount]);

  const filtersActive = hasActiveFilters(state.filters);
  const chipsVisible = filtersActive || state.sort !== null;

  const requestCreate = (status: TaskStatus, template?: TaskTemplate): void =>
    setCreateReq((prev) => ({ seq: (prev?.seq ?? 0) + 1, status, template }));

  const removeTemplate = (tpl: TaskTemplate): void => {
    setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
    taskTemplateRepository.remove(projectId, tpl.id).catch((e: unknown) => {
      toast.error(`Не удалось удалить шаблон: ${(e as Error).message}`);
      void refetchTemplates();
    });
  };

  const displayEntries = (id: string, icon: LucideIcon): MenuEntry => ({
    kind: 'sub',
    label: 'Показывать как',
    icon,
    items: [
      {
        kind: 'item',
        label: 'Текст и иконка',
        checked: displayFor(id) === 'text-icon',
        onSelect: () => setDisplayFor(id, 'text-icon'),
      },
      {
        kind: 'item',
        label: 'Только текст',
        checked: displayFor(id) === 'text',
        onSelect: () => setDisplayFor(id, 'text'),
      },
      {
        kind: 'item',
        label: 'Только иконка',
        checked: displayFor(id) === 'icon',
        onSelect: () => setDisplayFor(id, 'icon'),
      },
      { kind: 'label', label: 'Применяется только для вас' },
    ],
  });
  const sourceEntry = (): MenuEntry => ({
    kind: 'sub',
    label: 'Источник',
    icon: Database,
    items: [
      {
        kind: 'item',
        label: projectName ?? 'Текущий проект',
        checked: true,
        onSelect: () => undefined,
      },
      { kind: 'separator' },
      {
        kind: 'item',
        label: 'Управлять источниками',
        muted: true,
        onSelect: () =>
          toast.info('Это отображение использует задачи текущего проекта как источник'),
      },
    ],
  });

  // Меню дефолтной вкладки «Доска» (виртуальная, в БД не хранится) — то же окно, что у
  // остальных вью. «Показывать как» меняет только персональный вид вкладки; layout
  // выбирается внутри «Настроить отображение → Вид».
  const defaultTabMenuEntries = (): MenuEntry[] => [
    {
      kind: 'item',
      label: 'Переименовать',
      icon: Pencil,
      onSelect: () => {
        selectView(DEFAULT_VIEW_ID);
        openSettings(true);
      },
    },
    displayEntries(DEFAULT_VIEW_ID, VIEW_TYPE_ICONS.kanban),
    {
      kind: 'item',
      label: 'Изменить отображение',
      icon: Settings2,
      onSelect: () => {
        selectView(DEFAULT_VIEW_ID);
        openSettings();
      },
    },
    sourceEntry(),
    {
      kind: 'item',
      label: 'Скопировать ссылку',
      icon: LinkIcon,
      onSelect: () => {
        const url = `${window.location.origin}${window.location.pathname}?view=${DEFAULT_VIEW_ID}`;
        void navigator.clipboard
          .writeText(url)
          .then(() => toast.success('Ссылка на отображение скопирована'))
          .catch(() => toast.error('Не удалось скопировать ссылку'));
      },
    },
    {
      kind: 'item',
      label: 'Дублировать отображение',
      icon: Copy,
      onSelect: () => void handleCreate('Доска (копия)', 'kanban'),
    },
    { kind: 'separator' },
    {
      kind: 'item',
      label: 'Удалить отображение',
      icon: Trash2,
      destructive: true,
      // Дефолтная «Доска» — сама доска проекта, в БД как вью не хранится.
      onSelect: () => toast.error('Дефолтную вкладку «Доска» нельзя удалить'),
    },
    { kind: 'separator' },
    {
      kind: 'item',
      label: 'Управлять в Календаре',
      icon: CalendarClock,
      muted: true,
      onSelect: () => toast.info('Календарная интеграция для этой доски пока не подключена'),
    },
  ];

  // Единая спека меню вкладки — рендерится и в дропдаун (клик по активной вкладке),
  // и в контекстное меню (правая кнопка мыши по любой вкладке), как в Notion.
  const tabMenuEntries = (v: BoardView): MenuEntry[] => [
    {
      kind: 'item',
      label: 'Переименовать',
      icon: Pencil,
      onSelect: () => {
        selectView(v.id);
        openSettings(true);
      },
    },
    displayEntries(v.id, VIEW_TYPE_ICONS[v.type]),
    {
      kind: 'item',
      label: 'Изменить отображение',
      icon: Settings2,
      onSelect: () => {
        selectView(v.id);
        openSettings();
      },
    },
    sourceEntry(),
    { kind: 'item', label: 'Скопировать ссылку', icon: LinkIcon, onSelect: () => copyViewLink(v) },
    { kind: 'item', label: 'Дублировать отображение', icon: Copy, onSelect: () => void handleDuplicate(v) },
    { kind: 'separator' },
    {
      kind: 'item',
      label: 'Удалить отображение',
      icon: Trash2,
      destructive: true,
      onSelect: () => setDeleteTarget(v),
    },
    ...(v.type === 'calendar'
      ? ([
          { kind: 'separator' },
          {
            kind: 'item',
            label: 'Управлять в Календаре',
            icon: CalendarClock,
            muted: true,
            onSelect: () =>
              toast.info('Календарная интеграция для этого отображения пока не подключена'),
          },
        ] as MenuEntry[])
      : []),
  ];

  if (views === null && activeId !== DEFAULT_VIEW_ID) return <div className="space-y-3"><Skeleton className="h-8 w-48 rounded-full" /><ProjectViewSkeleton projectId={projectId} viewId={activeId} /></div>;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Строка вкладок + тулбар вью (Notion-style). На узком экране ряд вкладок
          сворачивается в одну кнопку «Активная вью ⌄». Строка остаётся в обычном
          потоке страницы и уезжает вверх вместе с контентом — закрепляются только
          действительно полезные заголовки колонок/таблицы.
          pb-2 = 8px: у Notion низ вкладок 198 → шапка доски 206 (MEASURED.md §2), а
          доска ниже идёт вплотную, без собственного верхнего паддинга, — значит этот
          паддинг и есть итоговый зазор до контента. */}
      <div
        id="pf-views-tabs-row"
        style={{ marginRight: rightPanelWidth }}
        className="group/tabs relative z-30 flex min-w-0 items-center gap-2 bg-background pbe-3 md:gap-0.5 md:pbe-2"
      >
        {/* Компактный переключатель вью (узкий экран). */}
        <div className="flex min-w-0 flex-1 items-center md:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex h-11 min-w-0 max-w-full items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-foreground sm:h-9 sm:rounded-md sm:px-2"
                aria-haspopup="menu"
              >
                {(() => {
                  const Icon = VIEW_TYPE_ICONS[activeType];
                  return <Icon className="size-3.5 shrink-0" />;
                })()}
                <span className="min-w-0 max-w-[10rem] truncate">
                  {activeId === DEFAULT_VIEW_ID ? boardName : (active?.name ?? boardName)}
                </span>
                <ChevronDown className="size-3 shrink-0 opacity-60" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[13rem]">
              <DropdownMenuItem className="gap-2" onClick={() => selectView(DEFAULT_VIEW_ID)}>
                <LayoutGrid className="size-4" />
                {boardName}
              </DropdownMenuItem>
              {allViewsSorted.map((v) => (
                <DropdownMenuItem key={v.id} className="gap-2" onClick={() => selectView(v.id)}>
                  <ViewIconGlyph
                    icon={perView[v.id]?.icon ?? VIEW_TYPE_ICONS[v.type]}
                    className="size-4"
                  />
                  <span className="min-w-0 flex-1 truncate">{v.name}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              {!guestProject && (
                <DropdownMenuItem className="gap-2" onClick={() => navigate(`/projects/${projectId}/studio`)}>
                  <PanelsTopLeft className="size-4" />
                  Студия проекта
                </DropdownMenuItem>
              )}
              {canEdit && (
                <DropdownMenuItem className="gap-2" onClick={() => setIdeaPlanOpen(true)}>
                  <GitBranch className="size-4" />
                  Идея → план
                </DropdownMenuItem>
              )}
              <DropdownMenuItem className="gap-2" onClick={() => openSettings()}>
                <Settings2 className="size-4" />
                Настройки отображения
              </DropdownMenuItem>
              {canManage && (
                <>
                  <DropdownMenuItem
                    className="gap-2"
                    onClick={() => {
                      if (active) setRenameTarget(active);
                      else setBoardRenameOpen(true);
                    }}
                  >
                    <Pencil className="size-4" />
                    Переименовать
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="gap-2"
                    onClick={() =>
                      active
                        ? void handleDuplicate(active)
                        : void handleCreate('Доска (копия)', 'kanban')
                    }
                  >
                    <Copy className="size-4" />
                    Дублировать
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {BOARD_VIEW_TYPES.map((type) => {
                    const Icon = VIEW_TYPE_ICONS[type];
                    return (
                      <DropdownMenuItem
                        key={`mobile-new-${type}`}
                        className="gap-2"
                        onClick={() => void handleCreate(BOARD_VIEW_TYPE_LABELS[type], type)}
                      >
                        <Icon className="size-4" />
                        Новое: {BOARD_VIEW_TYPE_LABELS[type]}
                      </DropdownMenuItem>
                    );
                  })}
                  {active && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="gap-2 text-destructive focus:text-destructive"
                        onClick={() => setDeleteTarget(active)}
                      >
                        <Trash2 className="size-4" />
                        Удалить отображение
                      </DropdownMenuItem>
                    </>
                  )}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {/* py-1 — те самые «по 4px сверху и снизу» из §5a: пилюля 32 + 8 = ряд 40px, как
            у Notion (§2). Держать их на контейнере, а не на вкладке, важно вдвойне:
            (1) высота пилюли остаётся ровно 32, (2) паддинг вертикальный, поэтому
            wrap.clientWidth (доступная ширина в расчёте переполнения) не меняется. */}
        <div
          ref={tabsWrapRef}
          role="tablist"
          aria-label="Отображения проекта"
          className="relative hidden min-w-0 flex-1 items-center gap-0.5 overflow-hidden py-1 md:flex"
        >
          {/* Линейка: невидимые реплики ВСЕХ вкладок + «ещё N…» + «+» — по ним
              считаем, сколько вкладок влезает до тулбара (Notion). Классы реплик
              берутся из тех же констант, что и реальные кнопки, — руками их не
              дублируем: разъехавшиеся числа тихо врут в расчёте переполнения. */}
          <div
            ref={tabsMeasureRef}
            aria-hidden
            className="pointer-events-none invisible absolute start-0 inset-bs-0 flex items-center whitespace-nowrap"
          >
            <span className={TAB_METRICS_CLASS}>
              {displayFor(DEFAULT_VIEW_ID) !== 'text' && (
                <LayoutGrid className="size-3.5 shrink-0" />
              )}
              {displayFor(DEFAULT_VIEW_ID) !== 'icon' && (
                <span className="max-w-[9rem] truncate">{boardName}</span>
              )}
            </span>
            {allViewsSorted.map((v) => (
              <span key={v.id} className={TAB_METRICS_CLASS}>
                {displayFor(v.id) !== 'text' && (
                  <ViewIconGlyph
                    icon={perView[v.id]?.icon ?? VIEW_TYPE_ICONS[v.type]}
                    className="size-3.5 shrink-0"
                  />
                )}
                {displayFor(v.id) !== 'icon' && (
                  <span className="max-w-[9rem] truncate">{v.name}</span>
                )}
              </span>
            ))}
            {/* Счётчик в реплике — по ВСЕМ вью, хотя настоящая кнопка показывает только
                скрытые: реплика заведомо не уже настоящей, т.е. ошибка направлена в
                безопасную сторону (лишний символ ширины, а не недостающий). */}
            <span className={VIEWS_MORE_METRICS_CLASS}>ещё {allViewsSorted.length}…</span>
            <span className={PLUS_METRICS_CLASS} />
          </div>
          <ViewTab
            icon={VIEW_TYPE_ICONS.kanban}
            name={boardName}
            display={displayFor(DEFAULT_VIEW_ID)}
            active={activeId === DEFAULT_VIEW_ID}
            onSelect={() => selectView(DEFAULT_VIEW_ID)}
            menu={canManage ? defaultTabMenuEntries() : undefined}
            renameOpen={boardRenameOpen}
            onRenameClose={() => setBoardRenameOpen(false)}
            onRenameSubmit={renameBoard}
          />
          {visibleViews.map((v) => (
            <ViewTab
              key={v.id}
              icon={perView[v.id]?.icon ?? VIEW_TYPE_ICONS[v.type]}
              name={v.name}
              display={displayFor(v.id)}
              active={activeId === v.id}
              onSelect={() => selectView(v.id)}
              menu={canManage ? tabMenuEntries(v) : undefined}
              renameOpen={renameTarget?.id === v.id}
              onRenameClose={() => setRenameTarget(null)}
              onRenameSubmit={(name) => void handleUpdate(v, { name })}
            />
          ))}
          {/* Notion: «N ещё…» появляется только при переполнении и открывает полное
              окно вью (поиск / reorder / «…»-меню / «+ Новое отображение»); «+» тогда скрыт. */}
          {hiddenViews.length > 0 ? (
            <ViewsOverflowMenu
              views={allViewsSorted}
              boardName={boardName}
              activeId={activeId}
              defaultViewId={DEFAULT_VIEW_ID}
              onSelect={selectView}
              onReorder={handleReorder}
              menuFor={tabMenuEntries}
              boardMenu={defaultTabMenuEntries()}
              iconFor={(v) => perView[v.id]?.icon ?? VIEW_TYPE_ICONS[v.type]}
              onCreate={(t) => void handleCreate(BOARD_VIEW_TYPE_LABELS[t], t)}
              canManage={canManage}
              label={`ещё ${hiddenViews.length}…`}
            />
          ) : canManage ? (
            /* «+» — только при наведении на строку вкладок (Notion): попап «Начать
               с нуля», клик по типу сразу создаёт вью с именем типа. */
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Новое отображение"
                  title="Новое отображение"
                  className={cn(
                    PLUS_METRICS_CLASS,
                    // rounded-full и bg-hover — чтобы «+» читался из той же семьи, что
                    // соседние овальные пилюли вкладок; на ширину ни то, ни другое не
                    // влияет, так что реплика в линейке остаётся точной.
                    'items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover/tabs:opacity-100 data-[state=open]:opacity-100',
                  )}
                >
                  <Plus className="size-4" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-80 p-3">
                <p className="pbe-2 text-xs font-medium text-muted-foreground">Начать с нуля</p>
                <div className="grid grid-cols-5 gap-1">
                  {BOARD_VIEW_TYPES.map((t) => {
                    const Icon = VIEW_TYPE_ICONS[t];
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => void handleCreate(BOARD_VIEW_TYPE_LABELS[t], t)}
                        className="flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 text-2xs text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
                      >
                        <Icon className="size-5" />
                        {BOARD_VIEW_TYPE_LABELS[t]}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          ) : null}
        </div>

        {/* Общий правый toolbar отображений. У канбана собственные фильтры и поиск
            находятся строкой ниже, но действия проекта/настройки/«Создать» должны
            оставаться справа так же, как в таблице. На узком экране остаются
            фильтр и «Создать»; настройки и Студия доступны в меню текущего вида. */}
        <div className="flex shrink-0 items-center gap-1 md:gap-0.5">
          <div className="md:hidden">
            <FilterMenu filters={state.filters} onChange={setFilters} active={filtersActive} />
          </div>
          <div className="hidden items-center gap-0.5 md:flex">
            <FilterMenu filters={state.filters} onChange={setFilters} active={filtersActive} />
            <SortMenu sort={state.sort} onChange={setSort} />
            {canManage && onOpenAutomation && (
              <ToolbarIcon label="Автоматизации" onClick={onOpenAutomation}>
                <Zap className="size-4" />
              </ToolbarIcon>
            )}
            {searchOpen ? (
                <div className="relative">
                  <Search className="pointer-events-none absolute start-2 inset-bs-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/60" />
                  <input
                    autoFocus
                    value={state.filters.query}
                    onChange={(e) => setFilters({ query: e.target.value })}
                    onBlur={() => {
                      if (!state.filters.query) setSearchOpen(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setFilters({ query: '' });
                        setSearchOpen(false);
                      }
                    }}
                    placeholder="Поиск…"
                    aria-label="Поиск задач"
                    className="h-7 w-36 rounded-md bg-accent/60 ps-7 pe-2 text-xs outline-none placeholder:text-muted-foreground/60"
                  />
                </div>
              ) : (
                <ToolbarIcon
                  label="Поиск"
                  onClick={() => setSearchOpen(true)}
                  active={state.filters.query.length > 0}
                >
                  <Search className="size-4" />
                </ToolbarIcon>
              )}
          </div>
          {(active || isKanban) && (
            <div className="hidden md:block">
              <ToolbarIcon label="Настройки отображения" onClick={() => openSettings()}>
                <Settings2 className="size-4" />
              </ToolbarIcon>
            </div>
          )}
          {/* Студия проекта. Раньше жила в «трёх точках» — оттуда её не видно, хотя это
              вторая по значимости точка входа после создания задачи. Парная кнопка к
              «Создать»: тот же синий, та же высота и скругление. */}
          {!guestProject && (
            <Button
              size="icon"
              aria-label="Открыть Студию"
              title="Открыть Студию"
              onClick={() => navigate(`/projects/${projectId}/studio`)}
              className="ms-1 hidden size-7 rounded-md md:inline-flex"
            >
              <PanelsTopLeft className="size-4" />
            </Button>
          )}
          {canEdit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIdeaPlanOpen(true)}
              title="Разложить идею на граф задач с помощью AI"
              className="ms-1 hidden h-7 gap-1.5 rounded-md px-2.5 text-xs font-medium md:inline-flex"
            >
              <GitBranch className="size-3.5" />
              Идея → план
            </Button>
          )}
          {/* Кнопка New у Notion: 28px высотой, радиус 6px, шрифт 14px (MEASURED.md §3).
              Скругление задаёт обёртка (rounded-md = 6px), а половинки внутри —
              rounded-none: свои углы внутри обрезки они бы только «срезали», и группа
              выглядела бы менее скруглённой, чем задумано.
              `sm:text-sm` у левой половинки обязателен: в варианте size="sm" базовым
              классом лежит sm:text-xs, и без явного перебоя десктоп уехал бы на 12px.
              Высота: 28px только с md — там начинается десктопная раскладка ряда. Между
              sm и md работает `sm:h-9` из самого варианта (36px), иначе primary-CTA на
              сенсорном планшете превращается в 28px-мишень. */}
          {canEdit && <div className="inline-flex shrink-0 overflow-clip rounded-lg md:ms-1 md:rounded-md">
            <Button
              size="sm"
              className="h-11 rounded-none px-3 text-sm font-medium sm:h-9 sm:text-sm md:h-7"
              onClick={() => requestCreate('backlog')}
            >
              Создать
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  aria-label="Создать в колонке…"
                  className="h-11 w-11 rounded-none border-s border-primary-foreground/20 px-0 sm:h-9 sm:w-9 sm:px-0 md:h-7 md:w-7"
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[13rem]">
                {VISIBLE_KANBAN_STATUSES.map((s) => (
                  <DropdownMenuItem key={s} className="gap-2" onClick={() => requestCreate(s)}>
                    <span className={cn('size-2 rounded-full', STATUS_DOT[s])} />
                    {STATUS_LABEL[s]}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="px-2 py-1 text-2xs font-medium text-muted-foreground">
                  Шаблоны
                </DropdownMenuLabel>
                {templates.length === 0 ? (
                  <div className="px-2 pbe-1.5 text-xs text-muted-foreground">
                    Нет — «Сохранить как шаблон» в меню задачи
                  </div>
                ) : (
                  templates.map((t) => (
                    <DropdownMenuItem
                      key={t.id}
                      className="group/tpl gap-2"
                      onClick={() => requestCreate(t.status, t)}
                    >
                      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{t.name}</span>
                      <button
                        type="button"
                        aria-label={`Удалить шаблон «${t.name}»`}
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          removeTemplate(t);
                        }}
                        className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-hover hover:text-destructive group-hover/tpl:opacity-100"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>}
        </div>
      </div>

      {/* Строка активных фильтров/сортировки (chips, Notion-style): клик по chip —
          попап значений (чекбоксы) + «Убрать фильтр»; «+ Фильтр» добавляет следующий. */}
      {chipsVisible && (
        <div ref={attachChipsFade} {...chipsFadeProps} className="pf-fade-x flex max-w-full items-center gap-1 overflow-x-auto pbe-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-visible">
          {state.sort && (
            <button
              type="button"
              onClick={() => setSort({ ...state.sort!, dir: state.sort!.dir === 'asc' ? 'desc' : 'asc' })}
              className="inline-flex h-6 items-center gap-1 rounded-full border border-primary/40 bg-primary-soft px-2 text-xs text-primary-ink transition-colors hover:bg-primary/15"
            >
              {state.sort.dir === 'asc' ? (
                <ArrowUp className="size-3" />
              ) : (
                <ArrowDown className="size-3" />
              )}
              {sortKeyLabel(state.sort.key)}
              <X
                className="size-3 opacity-60 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  setSort(null);
                }}
              />
            </button>
          )}
          {state.filters.statuses.length > 0 && (
            <FilterChipPopover
              prop="status"
              label={`Статус: ${
                state.filters.statuses.length > 2
                  ? `${state.filters.statuses.length} ${plural(state.filters.statuses.length, 'значение', 'значения', 'значений')}`
                  : state.filters.statuses.map((s) => STATUS_LABEL[s]).join(', ')
              }`}
              filters={state.filters}
              onChange={setFilters}
              onClear={() => setFilters({ statuses: [] })}
            />
          )}
          {state.filters.priorities.length > 0 && (
            <FilterChipPopover
              prop="priority"
              label={`Приоритет: ${
                state.filters.priorities.length > 2
                  ? `${state.filters.priorities.length} ${plural(state.filters.priorities.length, 'значение', 'значения', 'значений')}`
                  : state.filters.priorities.map((p) => PRIORITY_META[p].label).join(', ')
              }`}
              filters={state.filters}
              onChange={setFilters}
              onClear={() => setFilters({ priorities: [] })}
            />
          )}
          {state.filters.due !== null && (
            <FilterChipPopover
              prop="due"
              label={`Срок: ${DUE_FILTER_LABELS[state.filters.due]}`}
              filters={state.filters}
              onChange={setFilters}
              onClear={() => setFilters({ due: null })}
            />
          )}
          <AddFilterChip filters={state.filters} onChange={setFilters} />
        </div>
      )}

      {/* Активный вид. key по вью — смена вкладки пересоздаёт вид (свой useTasks/стейт).
          Панель «Настройки отображения» — В ПОТОКЕ справа (Notion): контент поджимается. */}
      <div className="flex min-h-0 flex-1 items-start gap-0">
      <div
        className="min-w-0 flex-1 motion-reduce:transition-none"
        style={{ transitionDuration: '240ms', transitionTimingFunction: 'cubic-bezier(.2,.8,.2,1)' }}
      >
      {isKanban ? (
        <KanbanBoard
          key={`${projectId}:${activeId}`}
          projectId={projectId}
          projectName={projectName}
          memberCount={memberCount}
          onOpenAutomation={onOpenAutomation}
          bleedNegClass={bleedNegClass}
          bleedPadClass={bleedPadClass}
          stickyHeaderTop={stickyTop}
          createRequest={createReq}
          viewFilters={state.filters}
          viewSort={state.sort}
          canEdit={canEdit}
          canManageColumns={canManage}
        />
      ) : activeType === 'table' ? (
        <TableView
          key={`${projectId}:${activeId}`}
          projectId={projectId}
          projectName={projectName}
          memberCount={memberCount}
          filters={state.filters}
          onFiltersChange={setFilters}
          sort={state.sort}
          onSortChange={setSort}
          hiddenCols={state.hidden}
          onToggleCol={toggleColumn}
          tableState={state.table}
          onTableState={setTableState}
          grouping={state.grouping}
          onGroupingChange={setGrouping}
          colorRules={state.colorRules}
          createRequest={createReq}
          sidePanelOpen={panel !== null}
          showVerticalLines={state.layout.showVerticalLines}
          wrapAllContent={state.layout.wrapAll}
          onSetHiddenCols={setHiddenCols}
          canEdit={canEdit}
        />
      ) : activeType === 'list' ? (
        <ListView
          key={`${projectId}:${activeId}`}
          projectId={projectId}
          projectName={projectName}
          memberCount={memberCount}
          filters={state.filters}
          sort={state.sort}
          grouping={state.grouping}
          colorRules={state.colorRules}
          createRequest={createReq}
          canEdit={canEdit}
        />
      ) : activeType === 'calendar' ? (
        <CalendarView
          key={`${projectId}:${activeId}`}
          projectId={projectId}
          projectName={projectName}
          memberCount={memberCount}
          filters={state.filters}
          mode={state.calendarMode}
          onModeChange={setCalendarMode}
          createRequest={createReq}
          canEdit={canEdit}
        />
      ) : activeType === 'timeline' ? (
        <TimelineView
          key={`${projectId}:${activeId}`}
          projectId={projectId}
          projectName={projectName}
          memberCount={memberCount}
          filters={state.filters}
          mode={state.calendarMode}
          onModeChange={setCalendarMode}
          createRequest={createReq}
          canEdit={canEdit}
        />
      ) : null}

      </div>
      {/* Панель «Новое отображение» (Notion): сразу после создания — имя/тип → «Готово»
          открывает полные настройки вью. */}
      {panel === 'newview' && active && (
        <BoardSidePanel onClose={() => setPanel(null)}>
          <NewViewPanel
            view={active}
            projectName={projectName}
            state={state}
            onTableState={setTableState}
            onGrouping={setGrouping}
            onCalendarMode={setCalendarMode}
            onLayout={setLayoutState}
            onIcon={setViewIcon}
            onClose={() => setPanel(null)}
            onRename={(name) => void handleUpdate(active, { name })}
            onType={(type) => void handleUpdate(active, { type })}
            onDone={() => openSettings()}
          />
        </BoardSidePanel>
      )}
      {panel === 'settings' && (active !== null || activeId === DEFAULT_VIEW_ID) && (
        <BoardSidePanel onClose={() => setPanel(null)}>
          {active ? (
            <ViewSettingsCard
              view={active}
              focusName={settingsFocusName}
              canEdit={canManage}
              onClose={() => setPanel(null)}
              onRename={(name) => void handleUpdate(active, { name })}
              onType={(type) => void handleUpdate(active, { type })}
              onCopyLink={() => copyViewLink(active)}
              onDuplicate={() => void handleDuplicate(active)}
              onDelete={() => setDeleteTarget(active)}
              hidden={state.hidden}
              onToggleColumn={active.type === 'table' ? toggleColumn : undefined}
              onSetHidden={active.type === 'table' ? setHiddenCols : undefined}
              filters={state.filters}
              onFilters={setFilters}
              sort={state.sort}
              onSort={setSort}
              grouping={state.grouping}
              onGrouping={setGrouping}
              colorRules={state.colorRules}
              onColorRules={setColorRules}
              layout={state.layout}
              onLayout={setLayoutState}
            />
          ) : (
            /* Настройки дефолтной «Доски» (в БД не хранится): синтетическая вью;
               смена типа создаёт новую вью, удаление недоступно. */
            <ViewSettingsCard
              view={{
                id: DEFAULT_VIEW_ID,
                projectId,
                name: boardName,
                type: 'kanban',
                sortOrder: 0,
                config: null,
                createdAt: new Date(),
              }}
              focusName={settingsFocusName}
              canEdit={canManage}
              onClose={() => setPanel(null)}
              onRename={renameBoard}
              onType={(type) => {
                if (type !== 'kanban') void handleCreate(BOARD_VIEW_TYPE_LABELS[type], type);
              }}
              onCopyLink={() => {
                const url = `${window.location.origin}${window.location.pathname}?view=${DEFAULT_VIEW_ID}`;
                void navigator.clipboard
                  .writeText(url)
                  .then(() => toast.success('Ссылка на отображение скопирована'))
                  .catch(() => toast.error('Не удалось скопировать ссылку'));
              }}
              onDuplicate={() => void handleCreate('Доска (копия)', 'kanban')}
              onDelete={() => toast.error('Дефолтную вкладку «Доска» нельзя удалить')}
              hidden={state.hidden}
              onToggleColumn={undefined}
              onSetHidden={undefined}
              filters={state.filters}
              onFilters={setFilters}
              sort={state.sort}
              onSort={setSort}
              grouping={state.grouping}
              onGrouping={setGrouping}
              colorRules={state.colorRules}
              onColorRules={setColorRules}
              layout={state.layout}
              onLayout={setLayoutState}
            />
          )}
        </BoardSidePanel>
      )}
      </div>

      {/* Подтверждение удаления вью (задачи не трогаются — удаляется только представление). */}
      <Dialog open={deleteTarget !== null} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-xs gap-3 p-5">
          <DialogHeader>
            <DialogTitle className="text-base">Удалить отображение?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            «{deleteTarget?.name}» будет удалена у всех участников. Задачи не пострадают.
          </p>
          <div className="flex justify-end gap-2 pbs-1">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Отмена
            </Button>
            <Button
              variant="destructive"
              onClick={() => deleteTarget && void handleDelete(deleteTarget)}
            >
              Удалить
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {canEdit && (
        <IdeaPlanDialog
          projectId={projectId}
          projectName={projectName}
          open={ideaPlanOpen}
          onOpenChange={setIdeaPlanOpen}
        />
      )}
    </div>
  );
}
