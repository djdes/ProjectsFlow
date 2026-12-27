import { Suspense, cloneElement, isValidElement, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { ChevronsLeft, ChevronsRight, Plus, Shield, SquarePen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { useContainer } from '@/infrastructure/di/container';
import { announceAiConversationsChanged } from '@/presentation/hooks/useAiConversations';
import { useNewProjectDialog } from '@/presentation/components/forms/NewProjectDialogProvider';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useAddTaskDialog } from '@/presentation/components/forms/AddTaskDialogProvider';
import { useGlobalSearch } from '@/presentation/components/search/GlobalSearchProvider';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { useCurrentWorkspace } from '@/presentation/hooks/useCurrentWorkspace';
import { useActiveChatUnread } from '@/presentation/hooks/useChatRooms';
import { useUnreadTasks } from '@/presentation/hooks/UnreadTasksProvider';
import { useProjects } from '@/presentation/hooks/useProjects';
import { useMotion } from '@/presentation/components/motion/MotionProvider';
import { SidebarNavRail, type RailItem } from '@/presentation/components/nav/SidebarNavRail';
import {
  AnimatedHome,
  AnimatedChat,
  AnimatedGlobe,
  AnimatedSearch,
} from '@/presentation/components/nav/AnimatedNavIcons';
import { NotificationsBell } from '@/presentation/notifications/NotificationsBell';
import { OPEN_CHAT_EVENT } from '@/presentation/chat/openChatEvent';
import type { Project } from '@/domain/project/Project';
import { SidebarProjectList } from './SidebarProjectList';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { getInitials } from './projectIcons';
import { projectToneClass } from '@/lib/tone';

const LazyCommunicationPanel = lazy(() =>
  import('@/presentation/chat/CommunicationPanel').then((m) => ({
    default: m.CommunicationPanel,
  })),
);

// Home opens the selected workspace and shows its projects; Chat opens its communication panel.
// The globe opens all workspace tasks without changing the selected workspace.
type RailKey = 'home' | 'chat';
const RAIL_ORDER: readonly RailKey[] = ['home', 'chat'];
const RAIL_KEY = 'pf_sidebar_rail';

function readRail(): RailKey {
  try {
    const value = localStorage.getItem(RAIL_KEY);
    return value === 'chat' || value === 'ai' ? 'chat' : 'home';
  } catch {
    return 'home';
  }
}

// Leaf badge components keep unread count subscriptions isolated from Sidebar itself.
function ChatRailBadge({ compact = false }: { compact?: boolean }): React.ReactElement | null {
  const count = useActiveChatUnread();
  if (count <= 0) return null;
  return (
    <span
      data-pf-rail-badge
      className={cn(
        'absolute inline-flex tabular-nums min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 font-medium text-primary-foreground',
        compact
          ? '-end-0.5 -inset-bs-0.5 h-3.5 text-[8px]'
          : '-end-1.5 -inset-bs-1 text-[9px] leading-[14px]',
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function UnreadTasksRailBadge({ compact = false }: { compact?: boolean }): React.ReactElement | null {
  const { count } = useUnreadTasks();
  if (count <= 0) return null;
  return (
    <span
      data-pf-rail-badge
      className={cn(
        'absolute inline-flex tabular-nums min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 font-medium text-primary-foreground',
        compact
          ? '-end-0.5 -inset-bs-0.5 h-3.5 text-[8px]'
          : '-end-1.5 -inset-bs-1 text-[9px] leading-[14px]',
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function CollapsedFavoriteProjects(): React.ReactElement {
  const { data: projects } = useProjects();
  const favorites = useMemo(
    () => (projects ?? []).filter((p) => !p.isInbox && p.isFavorite),
    [projects],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto py-0.5">
      {favorites.map((p) => (
        <RailProjectLink key={p.id} project={p} />
      ))}
    </div>
  );
}

type SidebarProps = {
  // Передаётся только на desktop — рисует иконку сворачивания панели. На мобиле (drawer)
  // не передаётся, тоггл не рендерится.
  onToggleCollapse?: () => void;
  // Свёрнутый режим (desktop, кнопка-бургер): узкий icon-rail вместо полной панели.
  collapsed?: boolean;
  // Плавающий предпросмотр свёрнутой панели (ховер по бургеру). Панель уже «открыта»,
  // поэтому кнопка в её шапке не сворачивает, а ЗАКРЕПЛЯЕТ — меняем иконку и подпись,
  // иначе стрелка «свернуть» делает ровно противоположное своей подписи.
  peek?: boolean;
  // Узкая ширина (ресайз ниже порога): ТОЛЬКО верхний навигационный ряд без подписей
  // (иконки). Остальная панель (свитчер, список проектов) — как есть.
  navCompact?: boolean;
  // Мобильный drawer: закрыть панель после перехода (иначе чат откроется под ней).
  onNavigate?: () => void;
};

export function Sidebar({
  onToggleCollapse,
  collapsed = false,
  peek = false,
  navCompact = false,
  onNavigate,
}: SidebarProps): React.ReactElement {
  const { open: openSearch } = useGlobalSearch();
  const { open: openAddTask } = useAddTaskDialog();
  const { user } = useCurrentUser();
  const { workspace } = useCurrentWorkspace();
  const { animations } = useMotion();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { aiConversationRepository } = useContainer();
  const { open: openNewProject } = useNewProjectDialog();

  // «Новый чат»: создаём пустую беседу и открываем её в ГЛАВНОМ окне (/ai/c/:id) —
  // на весь экран, левая панель остаётся на месте.
  const [creatingChat, setCreatingChat] = useState(false);
  const startNewChat = useCallback(async (): Promise<void> => {
    if (creatingChat) return;
    setCreatingChat(true);
    try {
      const conversation = await aiConversationRepository.create({ kind: 'personal', title: 'Новый чат' });
      announceAiConversationsChanged();
      navigate(`/ai/c/${conversation.id}`);
      onNavigate?.();
    } catch (err) {
      // Без этого падение создания беседы выглядит как «кнопка не работает».
      toast.error(`Не удалось создать чат: ${(err as Error).message}`);
    } finally {
      setCreatingChat(false);
    }
  }, [aiConversationRepository, creatingChat, navigate, onNavigate]);

  // Ctrl/⌘+O opens a new AI conversation independently of sidebar controls.
  // Игнорируем, когда фокус в поле ввода: там Ctrl+O пользователю не нужен.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'o') return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      void startNewChat();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startNewChat]);

  const [activeRail, setActiveRail] = useState<RailKey>(readRail);
  const setRailPersist = useCallback((k: RailKey) => {
    setActiveRail(k);
    try {
      localStorage.setItem(RAIL_KEY, k);
    } catch {
      /* localStorage недоступен — активная кнопка просто не персистится */
    }
  }, []);

  // Клик по chat_mention-уведомлению в ленте — переключаемся на вкладку «Чат».
  useEffect(() => {
    const onOpenChat = (): void => setRailPersist('chat');
    window.addEventListener(OPEN_CHAT_EVENT, onOpenChat);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, onOpenChat);
  }, [setRailPersist]);
  // Прямой переход/Back на /ai раскрывает общий раздел общения; внутри него активируется ИИ.
  useEffect(() => {
    if (pathname === '/ai' || pathname.startsWith('/ai/')) setRailPersist('chat');
  }, [pathname, setRailPersist]);
  // Нижняя область = чат только когда активен Чат; для Главная/Входящие/Поиск — проекты.
  const showChat = activeRail === 'chat';
  const isAllTasksRoute = pathname === '/all-tasks';
  const workspaceLabel = workspace?.name || 'Пространство';

  // Rail: слева вкладки-переключатели (Главная/Чат — активная разворачивается с подписью),
  // справа icon-кнопки действий (Задача/Входящие/Поиск — без активного состояния,
  // клик = действие). Порядок в массиве задаёт и порядок внутри своей группы.
  const railItems = useMemo<RailItem[]>(
    () => [
      {
        key: 'home',
        active: !showChat && !isAllTasksRoute,
        label: workspaceLabel,
        shortLabel: true,
        icon: <AnimatedHome className="size-5" />,
        variant: 'tab',
      },
      {
        key: 'chat',
        label: 'Чат',
        icon: <AnimatedChat className="size-5" />,
        badge: <ChatRailBadge />,
        variant: 'tab',
      },
      {
        key: 'add',
        label: 'Задача',
        icon: <Plus className="size-5" />,
        animatedIcon: false,
        variant: 'action',
        onAction: () => {
          openAddTask();
          onNavigate?.();
        },
      },
      {
        key: 'inbox',
        active: isAllTasksRoute,
        label: 'Все задачи',
        icon: <AnimatedGlobe className="size-5" />,
        badge: <UnreadTasksRailBadge />,
        variant: 'action',
        onAction: () => {
          setRailPersist('home');
          navigate('/all-tasks');
          onNavigate?.();
        },
      },
      {
        key: 'search',
        label: 'Поиск',
        icon: <AnimatedSearch className="size-5" />,
        variant: 'action',
        onAction: () => {
          openSearch();
          onNavigate?.();
        },
      },
    ],
    [showChat, isAllTasksRoute, workspaceLabel, openAddTask, onNavigate, setRailPersist, navigate, openSearch],
  );

  // Home returns to the selected workspace; the globe reads all workspaces independently.
  const onRailSelect = useCallback(
    (i: number): void => {
      const key = RAIL_ORDER[i] ?? 'home';
      setRailPersist(key);
      if (key === 'home') {
        navigate('/');
        onNavigate?.();
      }
    },
    [setRailPersist, navigate, onNavigate],
  );

  if (collapsed) {
    return (
      <aside className="flex h-full min-h-0 flex-col items-center gap-1 overflow-hidden bg-sidebar p-2">
        <TooltipProvider delayDuration={550} skipDelayDuration={120}>
          {onToggleCollapse && (
            <RailButton onClick={onToggleCollapse} label="Развернуть панель">
              <ChevronsRight className="size-5" />
            </RailButton>
          )}
          <WorkspaceSwitcher compact />

          <div className="my-0.5 h-px w-6 bg-border" />

          <RailButton onClick={openAddTask} label="Добавить задачу">
            <Plus className="size-4 text-success" />
          </RailButton>
          <RailButton onClick={openSearch} label="Глобальный поиск" animated>
            <AnimatedSearch className="size-4" />
          </RailButton>
          <RailNavLink to="/" end label="Задачи выбранного пространства" animated>
            <AnimatedHome className="size-4" />
          </RailNavLink>
          <RailNavLink to="/all-tasks" end label="Все задачи" badge={<UnreadTasksRailBadge compact />} animated>
            <AnimatedGlobe className="size-4" />
          </RailNavLink>
          <RailButton
            onClick={() => {
              setRailPersist('chat');
              onToggleCollapse?.();
            }}
            label="Чат"
            badge={<ChatRailBadge compact />}
            animated
          >
            <AnimatedChat className="size-4" />
          </RailButton>
          <NotificationsBell variant="rail" />
          <div className="my-0.5 h-px w-6 bg-border" />

          <CollapsedFavoriteProjects />

          {user?.isAdmin && (
            <RailNavLink to="/admin" label="Администрирование">
              <Shield className="size-4" />
            </RailNavLink>
          )}
        </TooltipProvider>
      </aside>
    );
  }

  const lowerPanel = showChat ? (
    <Suspense fallback={<div className="h-full" />}>
      <LazyCommunicationPanel />
    </Suspense>
  ) : (
    <nav className="h-full min-h-0 min-w-0">
      <SidebarProjectList />
    </nav>
  );

  return (
    // Низ панели — над home-indicator iPhone: в мобильном drawer'е (PWA, viewport-fit=cover)
    // «Администрирование» иначе уходило под полоску. На десктопе инсет 0 → прежние 12px.
    <aside className="group/sidebar grid h-full min-h-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_1fr_auto] gap-2 overflow-hidden bg-sidebar px-2.5 pbe-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
      {/* Шапка: переключатель пространства + тоггл панели. Высота строки = min-h-11 (44px). */}
      <div className="flex h-11 items-center gap-1 max-md:pe-8">
        <WorkspaceSwitcher />

        {onToggleCollapse && (
          <TooltipProvider delayDuration={550} skipDelayDuration={120}>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label={peek ? 'Закрепить панель' : 'Свернуть панель'}
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-opacity hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover/sidebar:opacity-100',
                    peek ? 'opacity-100' : 'opacity-0',
                  )}
                >
                  {peek ? <ChevronsRight className="size-5" /> : <ChevronsLeft className="size-5" />}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="flex items-center gap-1.5">
                <span>{peek ? 'Закрепить панель' : 'Свернуть панель'}</span>
                <kbd className="rounded bg-foreground/10 px-1 text-2xs leading-4">Ctrl+\</kbd>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}

        <NotificationsBell />
      </div>

      {/* Навигационный rail: Главная/Чат/Задача/Входящие/Поиск. */}
      <SidebarNavRail
        items={railItems}
        activeIndex={RAIL_ORDER.indexOf(activeRail)}
        onSelect={onRailSelect}
        compact={navCompact}
      />

      {/* Нижняя область: список проектов («Главная») ИЛИ общий чат пространства. Crossfade. */}
      {animations ? (
        <motion.div
          key={showChat ? 'chat' : 'home'}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          className="min-h-0 min-w-0"
        >
          {lowerPanel}
        </motion.div>
      ) : (
        <div className="min-h-0 min-w-0">{lowerPanel}</div>
      )}

      {/* Project creation and administration stay outside the scrollable content. */}
      <div className="pbs-1">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => {
              openNewProject();
              onNavigate?.();
            }}
            aria-label="Новый проект"
            title="Новый проект"
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-full bg-card text-foreground/80 shadow-card',
              'transition-[color,box-shadow,background-color] hover:text-foreground hover:shadow-card-hover dark:hover:bg-card-hover',
            )}
          >
            <SquarePen className="size-[22px]" />
          </button>
        </div>

        {user?.isAdmin && (
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              cn(
                'mbs-1 flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-hover',
                isActive && 'bg-active font-semibold text-foreground',
              )
            }
          >
            <Shield className="size-4 shrink-0 text-muted-foreground" />
            <span className="flex-1 truncate">Администрирование</span>
          </NavLink>
        )}
      </div>
    </aside>
  );
}

// ===== icon-rail (свёрнутая панель) =====

function RailButton({
  onClick,
  label,
  badge,
  animated,
  children,
}: {
  onClick: () => void;
  label: string;
  badge?: React.ReactNode;
  // Если иконка «живая» (AnimatedXxx) — оживляем её при наведении на узкий рейл.
  animated?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const [hover, setHover] = useState(false);
  const icon =
    animated && isValidElement(children)
      ? cloneElement(children as React.ReactElement<{ active?: boolean }>, { active: hover })
      : children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocus={() => setHover(true)}
          onBlur={() => setHover(false)}
          aria-label={label}
          className="relative grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-foreground"
        >
          {icon}
          {badge}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function RailNavLink({
  to,
  end,
  label,
  badge,
  animated,
  children,
}: {
  to: string;
  end?: boolean;
  label: string;
  badge?: React.ReactNode;
  animated?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const [hover, setHover] = useState(false);
  const childActive = isValidElement(children)
    ? Boolean((children.props as { active?: boolean }).active)
    : false;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <NavLink
          to={to}
          end={end}
          aria-label={label}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          className={({ isActive }) =>
            cn(
              'relative grid size-9 shrink-0 place-items-center rounded-md transition-colors hover:bg-hover',
              isActive
                ? 'bg-active text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )
          }
        >
          {({ isActive }) => (
            <>
              {animated && isValidElement(children)
                ? cloneElement(children as React.ReactElement<{ active?: boolean }>, {
                    active: hover || isActive || childActive,
                  })
                : children}
              {badge}
            </>
          )}
        </NavLink>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function RailProjectLink({ project }: { project: Project }): React.ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <NavLink
          to={`/projects/${project.id}`}
          aria-label={project.name}
          className={({ isActive }) =>
            cn(
              'grid size-8 shrink-0 place-items-center rounded-md motion-safe:transition-transform hover:scale-105',
              project.icon
                ? 'bg-hover text-base'
                : cn('text-[10px] font-bold bg-tone-bg text-tone-fg dark:text-tone', projectToneClass(project.id)),
              isActive && 'ring-2 ring-primary',
            )
          }
        >
          {project.icon ?? getInitials(project.name)}
        </NavLink>
      </TooltipTrigger>
      <TooltipContent side="right">{project.name}</TooltipContent>
    </Tooltip>
  );
}
