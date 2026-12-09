import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronsUpDown, CircleArrowUp, Copy, Gauge, Home, Plus, Settings, StickyNote, UserPlus } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/presentation/components/user/UserAvatar';
import { ViewableAvatar } from '@/presentation/components/user/ViewableAvatar';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { useAuth } from '@/presentation/auth/AuthProvider';
import { useWorkspaces } from '@/presentation/hooks/useWorkspaces';
import { useCurrentWorkspace } from '@/presentation/hooks/useCurrentWorkspace';
import { useSwitchWorkspace } from '@/presentation/hooks/useSwitchWorkspace';
import { formatUnreadCount, useOtherWorkspacesUnread } from '@/presentation/hooks/useOtherWorkspacesUnread';
import { NewWorkspaceDialog } from '@/presentation/components/forms/NewWorkspaceDialog';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { WorkspaceIcon } from './WorkspaceIcon';
import { useUsageDialog } from '@/presentation/usage/UsageDialogProvider';
import { useUpgradeDialog } from '@/presentation/usage/UpgradeDialogProvider';
import { useUsage } from '@/presentation/usage/UsageProvider';
import { planHeaderLine } from '@/presentation/usage/usageFormat';

// «1 проект» / «2 проекта» / «5 проектов» — для тултипа пространства (кол-во проектов —
// единственная per-workspace метрика в read-model; числа участников в списке нет).
function projectsLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} проект`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} проекта`;
  return `${n} проектов`;
}

// «1 участник» / «2 участника» / «5 участников» — вторая строка тултипа пространства.
function membersLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} участник`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} участника`;
  return `${n} участников`;
}

// compact — режим icon-rail (свёрнутая панель): триггер только иконка пространства.
export function WorkspaceSwitcher({ compact = false }: { compact?: boolean } = {}): React.ReactElement {
  const navigate = useNavigate();
  const { user, loading: userLoading } = useCurrentUser();
  const { logout } = useAuth();
  const { data: workspaces } = useWorkspaces();
  const { workspace: current, loading: wsLoading } = useCurrentWorkspace();
  const { switchTo } = useSwitchWorkspace();
  const otherUnread = useOtherWorkspacesUnread();
  const usageDialog = useUsageDialog();
  const upgrade = useUpgradeDialog();
  const { usage } = useUsage();
  const [open, setOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (wsLoading || userLoading || !current || !user) {
    return compact ? (
      <div className="size-9 shrink-0 animate-pulse rounded-md bg-muted" />
    ) : (
      <div className="flex items-center gap-2 rounded-md px-2 py-1.5">
        <div className="size-6 shrink-0 animate-pulse rounded-md bg-muted" />
        <div className="h-3 w-28 animate-pulse rounded bg-muted" />
      </div>
    );
  }

  const handleLogout = async (): Promise<void> => {
    await logout();
    navigate('/login', { replace: true });
  };

  const copyEmail = (): void => {
    void navigator.clipboard?.writeText(user.email).then(() => {
      setCopied(true);
      toast.success('Email скопирован');
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  const handleSwitch = (id: string): void => {
    setOpen(false);
    if (id === current.id) return;
    void switchTo(id).catch(() => toast.error('Не удалось переключить пространство. Попробуйте ещё раз.'));
    navigate('/');
  };

  const openSettings = (id: string): void => {
    setOpen(false);
    navigate(`/workspaces/${id}/settings`);
  };

  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) otherUnread.refresh();
        }}
      >
        <DropdownMenuTrigger
          title={otherUnread.total > 0 ? `${user.displayName} · новое в других пространствах` : user.displayName}
          className={cn(
            'group flex min-h-11 items-center rounded-lg text-start text-sm transition-colors active:bg-accent data-[state=open]:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(hover:hover)_and_(pointer:fine)]:hover:bg-hover',
            compact ? 'justify-center p-1' : 'min-w-0 flex-1 gap-2 px-2 py-1.5',
          )}
        >
          <span className="relative inline-flex shrink-0">
            <UserAvatar
              displayName={user.displayName}
              avatarUrl={user.avatarUrl}
              className={compact ? 'size-7 text-sm' : 'size-6 text-xs'}
            />
            {/* Точка: в другом пространстве ждут (назначили, упомянули) — колокольчик считает
                только активное, и раньше об этом нигде не было видно. */}
            {otherUnread.total > 0 && (
              <span
                aria-hidden="true"
                className="absolute -end-0.5 -inset-bs-0.5 size-2.5 rounded-full bg-primary ring-2 ring-background"
              />
            )}
          </span>
          {!compact && (
            <>
              <span className="min-w-0 flex-1 truncate font-semibold tracking-tight">
                {user.displayName}
              </span>
              <ChevronsUpDown
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </>
          )}
        </DropdownMenuTrigger>

        <DropdownMenuContent
          side={compact ? 'right' : 'bottom'}
          align="start"
          sideOffset={compact ? 8 : 4}
          className="pf-scrollbar-hide w-72 overflow-x-hidden p-0"
        >
          {/* Шапка: аватар + никнейм + строка тарифа со сроком (как «Free Plan · …» в Notion). */}
          <div className="flex items-center gap-3 px-3 py-3">
            <ViewableAvatar
              displayName={user.displayName}
              avatarUrl={user.avatarUrl}
              className="size-10 text-base"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold leading-tight">{user.displayName}</div>
              {usage && (
                <div className="truncate text-xs text-muted-foreground">
                  {planHeaderLine(usage.plan, usage.subscription.expiresAt)}
                </div>
              )}
            </div>
          </div>

          <DropdownMenuSeparator className="my-0" />

          {/* Действия */}
          <div className="p-1">
            <DropdownMenuItem
              onClick={() => {
                setOpen(false);
                upgrade.open();
              }}
              className="text-primary focus:text-primary"
            >
              <CircleArrowUp />
              Улучшить план
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                setOpen(false);
                usageDialog.open();
              }}
            >
              <Gauge />
              Лимиты
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/profile')}>
              <Settings />
              Настройки
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate('/desktop-notes')}>
              <StickyNote />
              Заметки на рабочем столе
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openSettings(current.id)}>
              <UserPlus />
              Пригласить участников
            </DropdownMenuItem>
          </div>

          <DropdownMenuSeparator className="my-0" />

          {/* Над списком пространств — email аккаунта (клик копирует), как в Notion. */}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              copyEmail();
            }}
            aria-label="Скопировать email"
            title="Скопировать email"
            className="group/mail flex w-full items-center gap-1.5 px-3 pbs-1.5 pbe-0.5 text-start text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
          >
            <span className="min-w-0 flex-1 truncate">{user.email}</span>
            {copied ? (
              <Check className="size-3 shrink-0" />
            ) : (
              <Copy className="size-3 shrink-0 opacity-0 transition-opacity group-hover/mail:opacity-100" />
            )}
          </button>

          <div className="pf-scrollbar-hide max-h-56 overflow-x-hidden overflow-y-auto p-1">
            <TooltipProvider delayDuration={550} skipDelayDuration={120}>
              {(workspaces ?? []).map((ws) => (
                <Tooltip key={ws.id}>
                  {/* Триггер — вся строка: тултип встаёт у ПРАВОГО края всего окна. */}
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-1 rounded-md ps-2 pe-1 py-1 text-sm transition-colors hover:bg-accent">
                      <button
                        type="button"
                        onClick={() => handleSwitch(ws.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-start focus-visible:outline-none"
                      >
                        <WorkspaceIcon name={ws.name} icon={ws.icon} className="size-5 text-[10px]" />
                        {/* Название не растягиваем — домик встаёт вплотную после него. */}
                        <span className="min-w-0 truncate">{ws.name}</span>
                        {ws.kind === 'default' && (
                          <span title="Пространство по умолчанию" className="inline-flex shrink-0 text-muted-foreground">
                            <Home className="size-3.5" aria-hidden="true" />
                          </span>
                        )}
                        {!ws.isCurrent && (otherUnread.counts[ws.id] ?? 0) > 0 && (
                          <span
                            title="Непрочитанные уведомления для вас"
                            className="ms-auto inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-primary px-1 text-2xs font-semibold tabular-nums text-primary-foreground"
                          >
                            {formatUnreadCount(otherUnread.counts[ws.id] ?? 0)}
                          </span>
                        )}
                      </button>
                      {/* Правый край: галочка текущего (место держим и у остальных, чтобы
                          шестерёнки стояли в столбик) → кнопка настроек. Настройки открываются
                          для любого пространства по id, переключаться в него не нужно. */}
                      <span className="grid size-6 shrink-0 place-items-center" aria-hidden="true">
                        {ws.isCurrent && <Check className="size-4 text-foreground" />}
                      </span>
                      {/* Пункт меню, а не простая кнопка: Radix-меню не пускает Tab внутрь,
                          стрелки и Enter работают только по пунктам. */}
                      <DropdownMenuItem
                        onSelect={() => openSettings(ws.id)}
                        aria-label={`Настройки пространства «${ws.name}»`}
                        className="size-7 shrink-0 justify-center p-0 text-muted-foreground focus:bg-muted focus:text-foreground sm:p-0 max-sm:size-9 [&_svg]:size-3.5"
                      >
                        <Settings aria-hidden="true" />
                      </DropdownMenuItem>
                    </div>
                  </TooltipTrigger>
                  {/* Всегда справа за окном (avoidCollisions=false → не перекидывается). */}
                  <TooltipContent
                    side="right"
                    align="center"
                    avoidCollisions={false}
                    sideOffset={10}
                    className="border-transparent bg-foreground text-background"
                  >
                    <div>{projectsLabel(ws.projectCount)}</div>
                    <div className="text-background/70">{membersLabel(ws.memberCount)}</div>
                  </TooltipContent>
                </Tooltip>
              ))}
              <DropdownMenuItem
                onSelect={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  setCreateOpen(true);
                }}
                className="text-primary focus:text-primary"
              >
                <Plus />
                Новое пространство
              </DropdownMenuItem>
            </TooltipProvider>
          </div>

          <DropdownMenuSeparator className="my-0" />

          {/* Выход — в самом низу, минималистично: без иконки, приглушённый */}
          <div className="p-1">
            <DropdownMenuItem onClick={handleLogout} className="text-muted-foreground focus:text-foreground">
              Выйти
            </DropdownMenuItem>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>

      <NewWorkspaceDialog open={createOpen} onOpenChange={setCreateOpen} />
    </>
  );
}
