import { PageSkeleton } from '@/presentation/components/loading/LoadingLayouts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  CalendarClock,
  ChevronDown,
  Folder,
  History,
  Loader2,
  RefreshCw,
  Send,
  Settings,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ProjectIconView } from '@/presentation/components/project/projectIconView';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import {
  type WorkspaceCommitSyncMode,
} from '@/domain/workspace/Workspace';
import type {
  WorkspaceAssigneeDigestGroup,
  WorkspaceAssigneeDigestMember,
  WorkspaceAssigneeDigestRecipientMode,
  WorkspaceCommitSyncAction,
  WorkspaceDigestProjectMode,
} from '@/domain/workspace/WorkspaceAssigneeDigest';
import { useContainer } from '@/infrastructure/di/container';
import { useWorkspaces } from '@/presentation/hooks/useWorkspaces';
import { useWorkspacesContext } from '@/presentation/hooks/WorkspacesProvider';
import { useRenameWorkspace } from '@/presentation/hooks/useRenameWorkspace';
import { useDeleteWorkspace } from '@/presentation/hooks/useDeleteWorkspace';
import { useWorkspaceProjects } from '@/presentation/hooks/useWorkspaceProjects';
import { EmojiGrid } from '@/presentation/components/forms/EmojiGrid';
import { WorkspaceMembersPanel } from '@/presentation/components/project/WorkspaceMembersPanel';
import { WorkspaceIcon } from '@/presentation/layout/WorkspaceIcon';
import type { ScheduleDay } from '@/domain/digest/ScheduleDays';
import { ScheduleDayPicker } from '@/presentation/components/forms/ScheduleDayPicker';
import { SectionPage } from '@/presentation/pages/SectionPage';
import { TelegramWorkGroupsCard } from '@/presentation/components/workspace/TelegramWorkGroupsCard';
import { TelegramGroupConnectDialog } from '@/presentation/components/workspace/TelegramGroupConnectDialog';

// Нативный select в виде поля ввода (Input): bg-field, 44px на мобиле и 32px на десктопе.
const ROLE_SELECT_CLASS =
  'h-11 rounded-md border border-input bg-field px-2 text-sm focus-visible:border-primary/70 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/20 disabled:opacity-50 sm:h-8 sm:text-ui';

// Группа настроек внутри карточки — серая панель вместо рамки (дизайн C4).
const GROUP_CLASS = 'rounded-lg bg-panel px-3';

// Минуты в полях «ЧЧ : ММ» — двумя цифрами: «17 : 00», а не «17 : 0».
const pad2 = (n: number): string => String(n).padStart(2, '0');



export function WorkspaceSettingsPage(): React.ReactElement {
  const { workspaceId = '' } = useParams<{ workspaceId: string }>();
  const navigate = useNavigate();
  const { data: workspaces, loading } = useWorkspaces();

  const workspace = workspaces?.find((w) => w.id === workspaceId) ?? null;
  const isOwner = workspace?.role === 'owner';
  // Общие настройки пространства принадлежат всей команде. Любой участник может
  // менять название, иконку и рассылку; owner-only остаются роли и удаление.
  const canEditSharedSettings = workspace !== null;
  // Дефолт-хаб: состав участников выводится автоматически (вы + все по общим проектам),
  // и его нельзя удалить. Поэтому ручное управление участниками и «опасная зона» скрыты.
  const isDefault = workspace?.kind === 'default';

  if (loading) return <PageSkeleton layout="settings" />;

  if (!workspace) {
    return (
      <SectionPage icon={Settings} label="Настройки" back={{ to: '/', label: 'На\u00a0главную' }} narrow>
        <p className="text-muted-foreground">Пространство не&nbsp;найдено или у&nbsp;вас нет доступа.</p>
      </SectionPage>
    );
  }

  // Крошки — «Пространство › Настройки»; заголовок — имя настраиваемого пространства: его
  // открывают и из переключателя для НЕтекущего пространства, и заголовок говорит, какого.
  return (
    <SectionPage
      icon={Settings}
      label="Настройки"
      title={workspace.name}
      titleIcon={
        <WorkspaceIcon name={workspace.name} icon={workspace.icon} className="size-7 text-sm" iconPx={18} />
      }
      back={{ to: '/', label: 'Назад' }}
      narrow
    >
      <RenameCard
        workspaceId={workspace.id}
        initialName={workspace.name}
        initialIcon={workspace.icon}
        disabled={!canEditSharedSettings}
      />
      <Card>
        <CardHeader><CardTitle>Участники</CardTitle><CardDescription>Приглашения и доступ к проектам пространства.</CardDescription></CardHeader>
        <CardContent><WorkspaceMembersPanel key={workspace.id} workspace={workspace} manageRoles /></CardContent>
      </Card>
      <AssigneeDigestCard
        workspaceId={workspace.id}
        canManage={canEditSharedSettings}
        commitSyncMode={workspace.commitSyncMode}
      />
      {/* Рабочие Telegram-группы (db/181) открывают вход в пространство — только командные
          пространства (в личный хаб не приглашают), управляют owner/lead. */}
      {!isDefault && (
        <TelegramWorkGroupsCard
          workspaceId={workspace.id}
          canManage={isOwner || workspace.role === 'lead'}
          isOwner={isOwner}
        />
      )}
      {!isDefault && (
        <TaskApprovalCard
          workspaceId={workspace.id}
          enabled={workspace.requireTaskApproval}
          canManage={isOwner || workspace.role === 'lead'}
        />
      )}
      {!isDefault && (
        <WorkerCard
          workspaceId={workspace.id}
          enabled={workspace.workerEnabled}
          canManage={isOwner || workspace.role === 'lead'}
        />
      )}
      {/* Колонки — в ЛЮБОМ пространстве, включая личный хаб: там живут собственные проекты
          юзера, и «одна колонка во все» нужна ровно там же. (Приёмка и воркер выше скрыты
          в хабе по своей причине — им нужна команда; к колонкам это не относится.) */}
      <KanbanColumnsCard
        workspaceId={workspace.id}
        canManage={isOwner || workspace.role === 'lead'}
      />
      <ProjectsCard workspaceId={workspace.id} />
      {isOwner && !isDefault && (
        <DangerZoneCard
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          projectCount={workspace.projectCount}
          isLast={(workspaces?.length ?? 1) <= 1}
          onDeleted={() => navigate('/')}
        />
      )}
    </SectionPage>
  );
}

function RenameCard({
  workspaceId,
  initialName,
  initialIcon,
  disabled,
}: {
  workspaceId: string;
  initialName: string;
  initialIcon: string | null;
  disabled: boolean;
}): React.ReactElement {
  const { submit, saving } = useRenameWorkspace();
  const [name, setName] = useState(initialName);
  const [icon, setIcon] = useState<string | null>(initialIcon);

  useEffect(() => {
    setName(initialName);
    setIcon(initialIcon);
  }, [initialName, initialIcon]);

  const trimmed = name.trim();
  const dirty = trimmed !== initialName || icon !== initialIcon;

  const save = async (): Promise<void> => {
    try {
      await submit(workspaceId, { name: trimmed, icon });
      toast.success('Пространство обновлено');
    } catch (e) {
      toast.error((e as Error).message || 'Не удалось сохранить');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Название и&nbsp;иконка</CardTitle>
        <CardDescription>Видны в&nbsp;переключателе пространств.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3">
          <WorkspaceIcon name={trimmed || '?'} icon={icon} className="size-11 text-lg" />
          <div className="flex-1 space-y-2">
            <Label htmlFor="wsName">Название</Label>
            <Input
              id="wsName"
              value={name}
              maxLength={120}
              disabled={disabled}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
        </div>
        {!disabled && (
          <>
            <EmojiGrid value={icon} onChange={setIcon} />
            <div className="flex justify-end">
              <Button onClick={() => void save()} disabled={saving || !dirty || trimmed.length === 0}>
                {saving ? 'Сохраняем…' : 'Сохранить'}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

// Приёмка задач руководителем (db/150). Тумблер управленческий: сервер пускает сюда
// только lead/owner, поэтому рядовому участнику показываем состояние, но не даём менять.
function TaskApprovalCard({
  workspaceId,
  enabled,
  canManage,
}: {
  workspaceId: string;
  enabled: boolean;
  canManage: boolean;
}): React.ReactElement {
  const { workspaceRepository } = useContainer();
  // applyReplace, а не полный рефетч: список пространств живёт в провайдере, и точечная
  // подмена не дёргает лишние запросы у остальных экранов.
  const { applyReplace } = useWorkspacesContext();
  const [saving, setSaving] = useState(false);
  // Оптимистично: тумблер обязан отзываться мгновенно, иначе кажется, что клик не прошёл.
  const [value, setValue] = useState(enabled);
  useEffect(() => {
    setValue(enabled);
  }, [enabled]);

  const toggle = async (next: boolean): Promise<void> => {
    setValue(next);
    setSaving(true);
    try {
      applyReplace(await workspaceRepository.rename(workspaceId, { requireTaskApproval: next }));
      toast.success(next ? 'Приёмка включена' : 'Приёмка выключена');
    } catch (e) {
      setValue(!next);
      toast.error(`Не удалось: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Приёмка задач</CardTitle>
        <CardDescription>
          Участник не&nbsp;закрывает задачу сам: его «выполнено» отправляет её&nbsp;на&nbsp;утверждение,
          а&nbsp;в&nbsp;«Готово» переводит руководитель или владелец пространства.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className={cn('flex flex-wrap items-center gap-3 py-2', GROUP_CLASS)}>
          <Switch
            checked={value}
            disabled={!canManage || saving}
            onCheckedChange={(next) => void toggle(next)}
          />
          <Label className="min-w-0 flex-1">Требовать утверждение перед закрытием</Label>
        </div>
        <p className="mbs-2 text-xs text-muted-foreground">
          {canManage
            ? 'Личные «Входящие» приёмку не проходят — свою задачу утверждать не у кого. Задачи на утверждении видны в колонке «На утверждении» на доске проекта.'
            : 'Настройку меняет руководитель или владелец пространства.'}
        </p>
      </CardContent>
    </Card>
  );
}

// Воркер (Ralph) в пространстве (db/152). Тот же управленческий гейт, что у приёмки:
// рядовой участник видит состояние, но не меняет его.
function WorkerCard({
  workspaceId,
  enabled,
  canManage,
}: {
  workspaceId: string;
  enabled: boolean;
  canManage: boolean;
}): React.ReactElement {
  const { workspaceRepository } = useContainer();
  const { applyReplace } = useWorkspacesContext();
  const [saving, setSaving] = useState(false);
  const [value, setValue] = useState(enabled);
  useEffect(() => {
    setValue(enabled);
  }, [enabled]);

  const toggle = async (next: boolean): Promise<void> => {
    setValue(next);
    setSaving(true);
    try {
      const result = await workspaceRepository.setWorkerEnabled(workspaceId, next);
      applyReplace(result.workspace);
      // Про перенос задач говорим вслух: тумблер тронул чужие доски, и молчать об этом
      // нельзя — человек должен знать, где искать задачи из исчезнувшей колонки.
      const moved = result.movedTaskCount;
      toast.success(
        next
          ? 'Воркер включён — колонка «Воркер» вернулась на доски'
          : moved > 0
            ? `Воркер выключен. Задач перенесено в «Черновики»: ${moved}`
            : 'Воркер выключен — колонки «Воркер» больше нет',
      );
    } catch (e) {
      setValue(!next);
      toast.error(`Не удалось: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI-воркер</CardTitle>
        <CardDescription>
          Колонка «Воркер» на&nbsp;досках проектов и&nbsp;во&nbsp;«Входящих»: задача, попавшая
          в&nbsp;неё, уходит AI-исполнителю. Выключите, если команда ведёт задачи руками.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className={cn('flex flex-wrap items-center gap-3 py-2', GROUP_CLASS)}>
          <Switch
            checked={value}
            disabled={!canManage || saving}
            onCheckedChange={(next) => void toggle(next)}
          />
          <Label className="min-w-0 flex-1">Использовать воркера в этом пространстве</Label>
        </div>
        <p className="mbs-2 text-xs text-muted-foreground">
          {canManage
            ? 'При выключении задачи из колонки «Воркер» переезжают в «Черновики» — обратное включение их туда не вернёт. Сервер перестаёт принимать задачи в эту колонку и из MCP, и из Telegram.'
            : 'Настройку меняет руководитель или владелец пространства.'}
        </p>
      </CardContent>
    </Card>
  );
}

// Кастомные колонки канбана на всё пространство (db/154). Колонка тут — НАЗВАНИЕ: в разных
// проектах она занимает разные слоты статуса, и команда думает названиями.
function KanbanColumnsCard({
  workspaceId,
  canManage,
}: {
  workspaceId: string;
  canManage: boolean;
}): React.ReactElement {
  const { workspaceRepository } = useContainer();
  const [columns, setColumns] = useState<Array<{ label: string; projectCount: number }> | null>(
    null,
  );
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async (): Promise<void> => {
    try {
      setColumns(await workspaceRepository.listKanbanColumns(workspaceId));
    } catch {
      setColumns([]);
    }
  }, [workspaceRepository, workspaceId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const createEverywhere = async (): Promise<void> => {
    const name = label.trim();
    if (name.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = await workspaceRepository.createKanbanColumnEverywhere(workspaceId, name);
      // Пропуски показываем явно: «создано во всех» при частичном успехе — вранье, из-за
      // которого потом ищут пропавшую колонку в конкретном проекте.
      toast.success(
        res.skipped.length > 0
          ? `Колонка создана в проектах: ${res.affected}, пропущено: ${res.skipped.length}`
          : `Колонка создана в проектах: ${res.affected}`,
      );
      if (res.skipped.length > 0) {
        toast.message('Пропущены', {
          description: res.skipped.map((s) => `${s.name} — ${s.reason}`).join('; '),
        });
      }
      setLabel('');
      await reload();
    } catch (e) {
      toast.error((e as Error).message || 'Не удалось создать колонку');
    } finally {
      setBusy(false);
    }
  };

  const confirm = useConfirm();
  const deleteEverywhere = async (name: string): Promise<void> => {
    const ok = await confirm({
      description: `Удалить колонку «${name}» во всех проектах пространства? Её задачи переедут в «Черновики».`,
      confirmLabel: 'Удалить',
      destructive: true,
    });
    if (!ok || busy) return;
    setBusy(true);
    try {
      const res = await workspaceRepository.deleteKanbanColumnEverywhere(workspaceId, name);
      toast.success(
        res.movedTasks > 0
          ? `Колонка удалена в проектах: ${res.affected}. Задач перенесено: ${res.movedTasks}`
          : `Колонка удалена в проектах: ${res.affected}`,
      );
      await reload();
    } catch (e) {
      toast.error((e as Error).message || 'Не удалось удалить колонку');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Колонки канбана</CardTitle>
        <CardDescription>
          Свои колонки в&nbsp;дополнение к&nbsp;встроенным — сразу во&nbsp;всех проектах
          пространства. В&nbsp;отдельном проекте колонку можно завести кнопкой
          «+&nbsp;Колонка» на&nbsp;его доске.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={label}
            maxLength={40}
            disabled={!canManage || busy}
            placeholder="Название колонки, например «Ревью»"
            className="min-w-0 flex-1"
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void createEverywhere();
            }}
          />
          <Button
            disabled={!canManage || busy || label.trim().length === 0}
            onClick={() => void createEverywhere()}
          >
            Создать во всех проектах
          </Button>
        </div>

        {columns === null ? (
          <p className="text-xs text-muted-foreground">Загружаем…</p>
        ) : columns.length === 0 ? (
          <p className="text-xs text-muted-foreground">Своих колонок в пространстве пока нет.</p>
        ) : (
          <ul className="space-y-1.5">
            {columns.map((c) => (
              <li
                key={c.label}
                className={cn('flex flex-wrap items-center gap-2 py-2', GROUP_CLASS)}
              >
                <span className="min-w-0 flex-1 truncate text-sm">{c.label}</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  в проектах: {c.projectCount}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive-soft hover:text-destructive"
                  disabled={!canManage || busy}
                  onClick={() => void deleteEverywhere(c.label)}
                >
                  Удалить у всех
                </Button>
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs text-muted-foreground">
          {canManage
            ? 'При удалении задачи из колонки переезжают в «Черновики» — они не пропадут, но обратно не вернутся. В каждом проекте не больше 5 своих колонок.'
            : 'Колонки меняет руководитель или владелец пространства.'}
        </p>
      </CardContent>
    </Card>
  );
}

type AssigneeDigestDraft = {
  enabled: boolean;
  personalEnabled: boolean;
  hour: number;
  minute: number;
  daysOfWeek: ScheduleDay[];
  groupChatId: string;
  groupTitle: string;
  recipientMode: WorkspaceAssigneeDigestRecipientMode;
  recipientUserIds: string[];
  projectMode: WorkspaceDigestProjectMode;
  projectIds: string[];
  commitSyncEnabled: boolean;
  commitSyncHour: number;
  commitSyncMinute: number;
  commitSyncAction: WorkspaceCommitSyncAction;
  eodReminderEnabled: boolean;
  eodReminderHour: number;
  eodReminderMinute: number;
  urgentRemindersEnabled: boolean;
};

function AssigneeDigestCard({
  workspaceId,
  canManage,
  commitSyncMode,
}: {
  workspaceId: string;
  canManage: boolean;
  // Режим сверки уровня ПРОСТРАНСТВА (db/155). Живёт на самом пространстве, а не в
  // настройках рассылки, поэтому приходит пропом, а не грузится этой карточкой.
  commitSyncMode: WorkspaceCommitSyncMode;
}): React.ReactElement {
  const { workspaceRepository } = useContainer();
  // Черновик режима: сохраняется вместе с остальными настройками карточки.
  const [modeDraft, setModeDraft] = useState<WorkspaceCommitSyncMode>(commitSyncMode);
  useEffect(() => setModeDraft(commitSyncMode), [commitSyncMode]);
  const [draft, setDraft] = useState<AssigneeDigestDraft | null>(null);
  const [members, setMembers] = useState<WorkspaceAssigneeDigestMember[]>([]);
  const [groups, setGroups] = useState<WorkspaceAssigneeDigestGroup[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string; icon: string | null }>>([]);
  // Per-project commit-sync checklist: which projects of the workspace are actually synced.
  // Enabled-ness is per-project (project_automation.commit_sync_enabled); the schedule below is
  // shared. The single master toggle used to force enabled on every project — replaced by this list.
  const [commitProjects, setCommitProjects] = useState<
    Array<{ id: string; name: string; icon: string | null; commitSyncEnabled: boolean }>
  >([]);
  const [commitSelected, setCommitSelected] = useState<string[]>([]);
  // Список проектов длинный (десятки), поэтому по умолчанию свёрнут — раскрывается кнопкой.
  const [commitListOpen, setCommitListOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [resolving, setResolving] = useState(false);
  // «Подключить автоматически» основную группу: id, который был до открытия окна.
  const [mainConnectOpen, setMainConnectOpen] = useState(false);
  const [mainKnownChatId, setMainKnownChatId] = useState<number | null>(null);
  // Snapshot of the shared commit-sync schedule (time/days/mode) as last persisted. Save compares
  // against it to detect a change and, if so, propagates the schedule to every project — the
  // per-project scheduler reads project times, not the workspace one.
  const savedCommitSyncRef = useRef<string>('');
  // Snapshot of the checklist selection (sorted enabled project ids) as last persisted. Save writes
  // the per-project enabled flags only when this changed.
  const savedCommitSelectedRef = useRef<string>('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      workspaceRepository.getAssigneeDigest(workspaceId),
      workspaceRepository.listAssigneeDigestGroups(workspaceId).catch(() => []),
      workspaceRepository.listProjects(workspaceId),
      workspaceRepository.listCommitSyncProjects(workspaceId).catch(() => []),
    ])
      .then(([result, history, workspaceProjects, commitSyncProjects]) => {
        if (cancelled) return;
        savedCommitSyncRef.current = JSON.stringify([
          result.settings.commitSyncHour,
          result.settings.commitSyncMinute,
          result.settings.commitSyncAction,
          [...result.settings.daysOfWeek].sort((a, b) => a - b),
        ]);
        const enabledIds = commitSyncProjects
          .filter((p) => p.commitSyncEnabled)
          .map((p) => p.id);
        setCommitProjects(commitSyncProjects);
        setCommitSelected(enabledIds);
        savedCommitSelectedRef.current = JSON.stringify([...enabledIds].sort());
        setDraft({
          enabled: result.settings.enabled,
          personalEnabled: result.settings.personalEnabled,
          hour: result.settings.hour,
          minute: result.settings.minute,
          daysOfWeek: result.settings.daysOfWeek,
          groupChatId:
            result.settings.telegramGroupChatId === null
              ? ''
              : String(result.settings.telegramGroupChatId),
          groupTitle: result.settings.telegramGroupTitle ?? '',
          recipientMode: result.settings.recipientMode,
          recipientUserIds: result.settings.recipientUserIds,
          projectMode: result.settings.projectMode,
          projectIds: result.settings.projectIds,
          commitSyncEnabled: result.settings.commitSyncEnabled,
          commitSyncHour: result.settings.commitSyncHour,
          commitSyncMinute: result.settings.commitSyncMinute,
          commitSyncAction: result.settings.commitSyncAction,
          eodReminderEnabled: result.settings.eodReminderEnabled,
          eodReminderHour: result.settings.eodReminderHour,
          eodReminderMinute: result.settings.eodReminderMinute,
          urgentRemindersEnabled: result.settings.urgentRemindersEnabled,
        });
        setMembers(result.members);
        setGroups(history);
        setProjects(workspaceProjects);
      })
      .catch((error) => toast.error((error as Error).message || 'Не удалось загрузить рассылку'))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, workspaceRepository]);

  const update = (patch: Partial<AssigneeDigestDraft>): void => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  };

  // Stable fingerprint of the SHARED commit-sync schedule (time + mode + shared days), used to
  // decide on Save whether it changed and must be pushed to all projects. Enabled is not part of
  // the schedule anymore — it is per-project (see the checklist / commitSelected).
  const commitSyncKey = (d: AssigneeDigestDraft): string =>
    JSON.stringify([
      d.commitSyncHour,
      d.commitSyncMinute,
      d.commitSyncAction,
      [...d.daysOfWeek].sort((a, b) => a - b),
    ]);

  // Fingerprint of the checklist selection (sorted enabled project ids).
  const commitSelectedKey = (ids: readonly string[]): string =>
    JSON.stringify([...ids].sort());

  const toggleCommitProject = (projectId: string): void => {
    setCommitSelected((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId],
    );
  };
  const selectAllCommitProjects = (): void =>
    setCommitSelected(commitProjects.map((p) => p.id));
  const clearAllCommitProjects = (): void => setCommitSelected([]);

  const selectedEligible = draft
    ? draft.recipientUserIds.filter((id) =>
        members.some((member) => member.userId === id && member.hasTelegram),
      )
    : [];

  const validate = (
    requireGroup = Boolean(
      draft?.enabled || commitSelected.length > 0 || draft?.eodReminderEnabled,
    ),
  ): boolean => {
    if (!draft) return false;
    const chatId = Number(draft.groupChatId.trim());
    if (requireGroup && (!draft.groupChatId.trim() || !Number.isInteger(chatId))) {
      toast.error('Укажите корректный chat_id Telegram-группы');
      return false;
    }
    if (
      (requireGroup || draft.personalEnabled) &&
      draft.projectMode === 'selected' &&
      draft.projectIds.length === 0
    ) {
      toast.error('Выберите хотя бы один проект');
      return false;
    }
    if (
      (draft.enabled || draft.personalEnabled) &&
      draft.recipientMode === 'selected' &&
      selectedEligible.length === 0
    ) {
      toast.error('Выберите хотя бы одного участника');
      return false;
    }
    return true;
  };

  const save = async (): Promise<boolean> => {
    if (!draft || !validate()) return false;
    setSaving(true);
    try {
      const settings = await workspaceRepository.saveAssigneeDigest(workspaceId, {
        enabled: draft.enabled,
        personalEnabled: draft.personalEnabled,
        hour: draft.hour,
        minute: draft.minute,
        daysOfWeek: draft.daysOfWeek,
        telegramGroupChatId:
          draft.groupChatId.trim() && Number.isInteger(Number(draft.groupChatId.trim()))
            ? Number(draft.groupChatId.trim())
            : null,
        telegramGroupTitle: draft.groupTitle.trim() || null,
        recipientMode: draft.recipientMode,
        recipientUserIds: selectedEligible,
        projectMode: draft.projectMode,
        projectIds: draft.projectIds,
        commitSyncEnabled: draft.commitSyncEnabled,
        commitSyncHour: draft.commitSyncHour,
        commitSyncMinute: draft.commitSyncMinute,
        commitSyncAction: draft.commitSyncAction,
        eodReminderEnabled: draft.eodReminderEnabled,
        eodReminderHour: draft.eodReminderHour,
        eodReminderMinute: draft.eodReminderMinute,
        urgentRemindersEnabled: draft.urgentRemindersEnabled,
      });
      update({
        enabled: settings.enabled,
        personalEnabled: settings.personalEnabled,
        hour: settings.hour,
        minute: settings.minute,
        daysOfWeek: settings.daysOfWeek,
        recipientUserIds: settings.recipientUserIds,
        projectMode: settings.projectMode,
        projectIds: settings.projectIds,
        commitSyncEnabled: settings.commitSyncEnabled,
        commitSyncHour: settings.commitSyncHour,
        commitSyncMinute: settings.commitSyncMinute,
        commitSyncAction: settings.commitSyncAction,
        eodReminderEnabled: settings.eodReminderEnabled,
        eodReminderHour: settings.eodReminderHour,
        eodReminderMinute: settings.eodReminderMinute,
        urgentRemindersEnabled: settings.urgentRemindersEnabled,
      });
      // Режим сверки пространства (db/155) сохраняем отдельным вызовом: он живёт на самом
      // пространстве, а не в настройках рассылки. Best-effort — остальное уже сохранено.
      if (modeDraft !== commitSyncMode) {
        try {
          await workspaceRepository.setCommitSyncMode(workspaceId, modeDraft);
        } catch (error) {
          toast.error(
            `Настройки сохранены, но режим сверки пространства не изменён: ${(error as Error).message}`,
          );
        }
      }
      // Per-project enabled from the checklist comes FIRST: it creates/updates each project's
      // automation row, so the schedule push below then lands on rows that already exist. This is
      // the source of truth for WHICH projects sync — no longer the old master toggle.
      const nextSel = commitSelectedKey(commitSelected);
      let enabledChanged = false;
      if (nextSel !== savedCommitSelectedRef.current) {
        try {
          await workspaceRepository.setCommitSyncProjects(workspaceId, commitSelected);
          enabledChanged = true;
          setCommitProjects((prev) =>
            prev.map((p) => ({ ...p, commitSyncEnabled: commitSelected.includes(p.id) })),
          );
        } catch (error) {
          toast.error(
            `Настройки сохранены, но не удалось обновить список проектов сверки: ${(error as Error).message}`,
          );
        }
      }
      savedCommitSelectedRef.current = nextSel;

      // The per-project scheduler reads each project's own time, so saving the workspace record
      // alone would never change when syncs fire. When the SHARED schedule changed, push it to
      // every project — enabled is left untouched here (it comes from the checklist above).
      const nextKey = commitSyncKey(draft);
      let scheduleApplied = false;
      if (nextKey !== savedCommitSyncRef.current) {
        try {
          await workspaceRepository.applyCommitSyncToAll(workspaceId, {
            hour: draft.commitSyncHour,
            minute: draft.commitSyncMinute,
            daysOfWeek: draft.daysOfWeek,
            action: draft.commitSyncAction,
          });
          scheduleApplied = true;
        } catch (error) {
          toast.error(
            `Настройки сохранены, но не удалось применить расписание сверки ко всем проектам: ${(error as Error).message}`,
          );
        }
      }
      savedCommitSyncRef.current = nextKey;
      toast.success(
        enabledChanged || scheduleApplied
          ? 'Сохранено · настройки сверки применены к проектам'
          : 'Рассылка по ответственным сохранена',
      );
      return true;
    } catch (error) {
      toast.error((error as Error).message || 'Не удалось сохранить рассылку');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const sendNow = async (): Promise<void> => {
    if (!draft) return;
    // Выключенная таблица не тестируется в группе, когда проверяют только личную сводку
    // (сервер решает так же) — тогда и группа для теста не обязательна.
    const groupTest = draft.enabled || !draft.personalEnabled;
    if (sending || !validate(groupTest ? true : undefined) || !(await save())) return;
    setSending(true);
    try {
      const result = await workspaceRepository.sendAssigneeDigestNow(workspaceId);
      const personal = result.personal ?? null;
      if (personal) {
        if (personal.sentCount > 0) {
          toast.success(`Личная сводка отправлена вам в бота · задач: ${personal.taskCount}`);
        } else if (personal.skippedRecipientUserIds.length > 0) {
          toast.error(
            'Не удалось написать вам в бота: подключите Telegram в профиле и нажмите Start у бота',
          );
        } else {
          toast.message('У вас нет открытых задач — личную сводку не отправили');
        }
      }
      if (!groupTest) return;
      if (result.sentCount === 0 && !result.approvalTaskCount) {
        if (result.skippedRecipientUserIds.length > 0) {
          toast.error(
            `Telegram не принял сообщения (${result.skippedRecipientUserIds.length}). Проверьте, что бот есть в группе`,
          );
        } else {
          toast.message(
            result.projectCount === 0
              ? 'Нет проектов, включённых в рассылку'
              : 'Нет открытых задач для выбранных участников',
          );
        }
        return;
      }
      toast.success(
        `Отправлено сообщений: ${result.sentCount}, задач: ${result.taskCount}` +
          (result.approvalTaskCount ? `, на утверждении: ${result.approvalTaskCount}` : ''),
      );
      if (result.skippedRecipientUserIds.length > 0) {
        toast.warning(
          `Telegram не принял ${result.skippedRecipientUserIds.length} из сообщений — проверьте, что бот есть в группе`,
        );
      }
    } catch (error) {
      toast.error((error as Error).message || 'Не удалось отправить тест');
    } finally {
      setSending(false);
    }
  };

  const resolveTitle = async (): Promise<void> => {
    if (!draft) return;
    const chatId = Number(draft.groupChatId.trim());
    if (!Number.isInteger(chatId)) {
      toast.error('Сначала укажите корректный chat_id');
      return;
    }
    setResolving(true);
    try {
      const result = await workspaceRepository.resolveAssigneeDigestGroup(
        workspaceId,
        chatId,
      );
      if (result.title) update({ groupTitle: result.title });
      else toast.message('Бот не смог получить название группы');
    } catch (error) {
      toast.error((error as Error).message || 'Не удалось получить название группы');
    } finally {
      setResolving(false);
    }
  };

  const toggleRecipient = (userId: string): void => {
    if (!draft) return;
    update({
      recipientUserIds: draft.recipientUserIds.includes(userId)
        ? draft.recipientUserIds.filter((id) => id !== userId)
        : [...draft.recipientUserIds, userId],
    });
  };

  const toggleProject = (projectId: string): void => {
    if (!draft) return;
    update({
      projectIds: draft.projectIds.includes(projectId)
        ? draft.projectIds.filter((id) => id !== projectId)
        : [...draft.projectIds, projectId],
    });
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-5 text-muted-foreground" />
              Telegram-расписание пространства
            </CardTitle>
            <CardDescription>
              Ежедневная таблица по ответственным, сверка выполненных задач и вечернее
              напоминание публикуются в общей Telegram-группе пространства в выбранные дни.
              Личная сводка уходит каждому в бота.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {loading || !draft ? (
          <Skeleton className="h-32" />
        ) : (
          <>
            <div className="space-y-2">
              <Label>Telegram-группа пространства</Label>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <div className="flex min-w-0 gap-1.5">
                  <Input
                    value={draft.groupChatId}
                    disabled={!canManage}
                    inputMode="numeric"
                    placeholder="-1003920622527"
                    className="font-mono text-xs"
                    onChange={(event) => update({ groupChatId: event.target.value })}
                  />
                  {groups.length > 0 && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          disabled={!canManage}
                          aria-label="Ранее использованные Telegram-группы"
                        >
                          <History className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="max-h-64 w-72 overflow-auto">
                        <DropdownMenuLabel>Ранее использованные группы</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {groups.map((group) => (
                          <DropdownMenuItem
                            key={group.chatId}
                            onSelect={() =>
                              update({
                                groupChatId: String(group.chatId),
                                ...(group.title ? { groupTitle: group.title } : {}),
                              })
                            }
                          >
                            <div className="min-w-0">
                              <div className="truncate">{group.title || 'Без названия'}</div>
                              <div className="font-mono text-xs text-muted-foreground">
                                {group.chatId}
                              </div>
                            </div>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                <Input
                  value={draft.groupTitle}
                  disabled={!canManage}
                  placeholder="Название группы"
                  maxLength={255}
                  onChange={(event) => update({ groupTitle: event.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={!canManage || resolving}
                  onClick={() => void resolveTitle()}
                  aria-label="Получить название группы"
                >
                  {resolving ? (
                    <Loader2 className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <RefreshCw className="size-4" />
                  )}
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="min-w-0 flex-1 text-xs text-muted-foreground">
                  Бот ProjectsFlow_Bot должен быть в группе. ID группы бот пришлёт сам: нажмите
                  «Подключить автоматически» или напишите в группе <code>/id</code>.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canManage}
                  onClick={() => {
                    const current = Number(draft.groupChatId.trim());
                    setMainKnownChatId(draft.groupChatId.trim() && Number.isInteger(current) ? current : null);
                    setMainConnectOpen(true);
                  }}
                >
                  <Send className="size-4" />
                  Подключить автоматически
                </Button>
              </div>
              <TelegramGroupConnectDialog
                open={mainConnectOpen}
                onOpenChange={setMainConnectOpen}
                workspaceId={workspaceId}
                purpose="main"
                detect={async () => {
                  const result = await workspaceRepository.getAssigneeDigest(workspaceId);
                  const chatId = result.settings.telegramGroupChatId;
                  return chatId !== null && chatId !== mainKnownChatId
                    ? { chatId, title: result.settings.telegramGroupTitle ?? null }
                    : null;
                }}
                onConnected={(group) => {
                  setMainConnectOpen(false);
                  update({ groupChatId: String(group.chatId), groupTitle: group.title ?? '' });
                  toast.success(`Группа «${group.title ?? group.chatId}» стала основной группой пространства`);
                }}
              />
            </div>

            <div className="space-y-3 border-bs pbs-4">
              <div className="flex flex-wrap items-center gap-3">
                <Switch
                  checked={draft.enabled}
                  disabled={!canManage}
                  onCheckedChange={(enabled) => update({ enabled })}
                  aria-label="Включить ежедневную таблицу"
                />
                <Label className="min-w-32">Ежедневная таблица</Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={0}
                    max={23}
                    value={draft.hour}
                    disabled={!canManage}
                    className="w-16"
                    onChange={(event) =>
                      update({
                        hour: Math.min(23, Math.max(0, Number(event.target.value) || 0)),
                      })
                    }
                  />
                  <span>:</span>
                  <Input
                    type="number"
                    min={0}
                    max={59}
                    value={pad2(draft.minute)}
                    disabled={!canManage}
                    className="w-16"
                    onChange={(event) =>
                      update({
                        minute: Math.min(59, Math.max(0, Number(event.target.value) || 0)),
                      })
                    }
                  />
                </div>
              </div>
              <div className={cn('flex flex-wrap items-center gap-3 py-2', GROUP_CLASS)}>
                <Switch
                  checked={draft.personalEnabled}
                  disabled={!canManage}
                  onCheckedChange={(personalEnabled) => update({ personalEnabled })}
                  aria-label="Включить личную сводку в бота"
                />
                <Label className="min-w-32">Каждому в личку бота</Label>
                <span className="min-w-48 flex-1 text-xs text-muted-foreground">
                  в то же время каждый получает свои задачи по всем проектам — карточками
                  с кнопками «Завершить», «Комментировать», «Посмотреть». Telegram-группа
                  для этого не нужна.
                </span>
              </div>
              <div className={cn('space-y-3 py-3', GROUP_CLASS)}>
                <div className="flex flex-wrap items-center gap-3">
                  <Label className="min-w-32">Сверка коммитов</Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={0}
                      max={23}
                      value={draft.commitSyncHour}
                      disabled={!canManage}
                      className="w-16"
                      onChange={(event) =>
                        update({
                          commitSyncHour: Math.min(
                            23,
                            Math.max(0, Number(event.target.value) || 0),
                          ),
                        })
                      }
                    />
                    <span>:</span>
                    <Input
                      type="number"
                      min={0}
                      max={59}
                      value={pad2(draft.commitSyncMinute)}
                      disabled={!canManage}
                      className="w-16"
                      onChange={(event) =>
                        update({
                          commitSyncMinute: Math.min(
                            59,
                            Math.max(0, Number(event.target.value) || 0),
                          ),
                        })
                      }
                    />
                  </div>
                  <span className="text-xs text-muted-foreground">
                    время сверки для всех проектов пространства
                  </span>
                </div>
                <div className="flex w-full flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    Что делать при совпадении коммитов
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        {
                          value: 'auto',
                          title: 'Переносить автоматически',
                          hint: 'Задачи с совпавшими коммитами закрываются сами.',
                        },
                        {
                          value: 'propose',
                          title: 'Просто оповестить',
                          hint: 'Бот предложит закрыть — переносите вручную.',
                        },
                        {
                          // Режим пространства (db/155) старше пер-проектных галочек: это
                          // единственный способ снять сверку со всей команды одним действием.
                          value: 'off',
                          title: 'Выключить сверку',
                          hint: 'Во всём пространстве, независимо от списка проектов ниже.',
                        },
                      ] as const
                    ).map((option) => (
                      <label
                        key={option.value}
                        className={cn(
                          'flex min-w-[13rem] flex-1 items-start gap-2 rounded-md border bg-card px-3 py-2 text-sm transition-colors',
                          modeDraft === option.value
                            ? 'border-primary bg-primary-soft'
                            : 'border-border hover:bg-hover',
                          canManage ? 'cursor-pointer' : 'cursor-not-allowed opacity-55',
                        )}
                      >
                        <input
                          type="radio"
                          name={`commit-sync-action-${workspaceId}`}
                          className="mbs-0.5 accent-primary"
                          checked={modeDraft === option.value}
                          disabled={!canManage}
                          onChange={() => {
                            setModeDraft(option.value);
                            // 'off' не трогает пер-проектное действие: включив сверку
                            // обратно, команда получит прежний режим, а не сброшенный.
                            if (option.value !== 'off') update({ commitSyncAction: option.value });
                          }}
                        />
                        <span className="min-w-0">
                          <span className="block font-medium text-foreground">{option.title}</span>
                          <span className="block text-xs text-muted-foreground">{option.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                {/* Пер-проектный чеклист: какие проекты пространства включены в сверку. Заменяет
                    прежний единый тумблер — проекты можно выбрать, не заходя в каждый. */}
                {/* Свёрнутый по умолчанию список проектов: заголовок-кнопка со счётчиком
                    выбранного, разворачивает грид чекбоксов. */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setCommitListOpen((v) => !v)}
                    className="flex w-full items-center gap-2 text-start text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                    aria-expanded={commitListOpen}
                  >
                    <ChevronDown
                      className={cn('size-3.5 shrink-0 motion-safe:transition-transform', !commitListOpen && '-rotate-90')}
                    />
                    <span>Какие проекты включены в&nbsp;сверку</span>
                    <span className="ms-auto rounded-full bg-muted px-1.5 py-0.5 tabular-nums">
                      {commitSelected.length} из {commitProjects.length}
                    </span>
                  </button>
                  {commitListOpen && (
                    <>
                      {canManage && commitProjects.length > 0 && (
                        <div className="flex gap-3 text-xs">
                          <button
                            type="button"
                            className="text-primary-ink hover:underline"
                            onClick={selectAllCommitProjects}
                          >
                            Выбрать все
                          </button>
                          <button
                            type="button"
                            className="text-muted-foreground hover:underline"
                            onClick={clearAllCommitProjects}
                          >
                            Снять все
                          </button>
                        </div>
                      )}
                      {commitProjects.length === 0 ? (
                        <p className="text-xs text-muted-foreground">
                          В&nbsp;пространстве пока нет проектов.
                        </p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {commitProjects.map((project) => (
                            <label
                              key={project.id}
                              className={cn(
                                'flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm',
                                canManage ? 'cursor-pointer' : 'cursor-not-allowed opacity-55',
                              )}
                            >
                              <Checkbox
                                checked={commitSelected.includes(project.id)}
                                disabled={!canManage}
                                onCheckedChange={() => toggleCommitProject(project.id)}
                              />
                              <span className="grid size-4 shrink-0 place-items-center overflow-hidden rounded-sm text-sm">
                                {project.icon ? <ProjectIconView icon={project.icon} pixelSize={14} /> : <Folder className="size-3.5" aria-hidden="true" />}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{project.name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                <span className="block text-xs text-muted-foreground">
                  Время, дни (из «Дней отправки» ниже) и режим применяются ко&nbsp;всем проектам
                  пространства. Галочками отметьте, какие проекты сверяются, — заходить в&nbsp;каждый
                  проект не&nbsp;нужно.
                </span>
              </div>
              <div className={cn('flex flex-wrap items-center gap-3 py-2', GROUP_CLASS)}>
                <Switch
                  checked={draft.eodReminderEnabled}
                  disabled={!canManage}
                  onCheckedChange={(eodReminderEnabled) => update({ eodReminderEnabled })}
                />
                <Label className="min-w-32">Перед уходом</Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={0}
                    max={23}
                    value={draft.eodReminderHour}
                    disabled={!canManage}
                    className="w-16"
                    onChange={(event) =>
                      update({
                        eodReminderHour: Math.min(
                          23,
                          Math.max(0, Number(event.target.value) || 0),
                        ),
                      })
                    }
                  />
                  <span>:</span>
                  <Input
                    type="number"
                    min={0}
                    max={59}
                    value={pad2(draft.eodReminderMinute)}
                    disabled={!canManage}
                    className="w-16"
                    onChange={(event) =>
                      update({
                        eodReminderMinute: Math.min(
                          59,
                          Math.max(0, Number(event.target.value) || 0),
                        ),
                      })
                    }
                  />
                </div>
                <span className="text-xs text-muted-foreground">
                  напомнить обновить статусы в группе
                </span>
              </div>
              <div className={cn('flex flex-wrap items-center gap-3 py-2', GROUP_CLASS)}>
                <Switch
                  checked={draft.urgentRemindersEnabled}
                  disabled={!canManage}
                  aria-label="Напоминания о срочных задачах"
                  onCheckedChange={(urgentRemindersEnabled) => update({ urgentRemindersEnabled })}
                />
                <Label className="min-w-32">Срочные задачи</Label>
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                  пн–пт в&nbsp;8:00 и&nbsp;16:00 — исполнителю в&nbsp;личку бота и&nbsp;по&nbsp;каждой
                  задаче в&nbsp;группу (приоритет «Срочно»/«Высокий» или слово «срочно» в&nbsp;тексте)
                </span>
              </div>
              <div className={cn('space-y-2 py-3', GROUP_CLASS)}>
                <div>
                  <Label>Дни отправки</Label>
                  <p className="text-xs text-muted-foreground">
                    Одинаково для таблицы, личной сводки, сверки коммитов и вечернего
                    напоминания.
                  </p>
                </div>
                <ScheduleDayPicker
                  value={draft.daysOfWeek}
                  disabled={!canManage}
                  onChange={(daysOfWeek) => update({ daysOfWeek })}
                />
              </div>
            </div>

            <div className="space-y-3 border-bs pbs-4">
              <Label>Проекты для всех рассылок</Label>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    className="accent-primary"
                    name={`assignee-digest-projects-${workspaceId}`}
                    checked={draft.projectMode === 'all'}
                    disabled={!canManage}
                    onChange={() => update({ projectMode: 'all' })}
                  />
                  Все проекты
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    className="accent-primary"
                    name={`assignee-digest-projects-${workspaceId}`}
                    checked={draft.projectMode === 'selected'}
                    disabled={!canManage}
                    onChange={() => update({ projectMode: 'selected' })}
                  />
                  Только выбранные
                </label>
              </div>
              {draft.projectMode === 'selected' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {projects.map((project) => (
                    <label
                      key={project.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"
                    >
                      <Checkbox
                        checked={draft.projectIds.includes(project.id)}
                        disabled={!canManage}
                        onCheckedChange={() => toggleProject(project.id)}
                      />
                      <span className="grid size-4 shrink-0 place-items-center overflow-hidden rounded-sm text-sm">
                                {project.icon ? <ProjectIconView icon={project.icon} pixelSize={14} /> : <Folder className="size-3.5" aria-hidden="true" />}
                              </span>
                      <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3 border-bs pbs-4">
              <Label>Кому формировать сообщения</Label>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    className="accent-primary"
                    name={`assignee-digest-recipients-${workspaceId}`}
                    checked={draft.recipientMode === 'all'}
                    disabled={!canManage}
                    onChange={() => update({ recipientMode: 'all' })}
                  />
                  Всем участникам с задачами
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    className="accent-primary"
                    name={`assignee-digest-recipients-${workspaceId}`}
                    checked={draft.recipientMode === 'selected'}
                    disabled={!canManage}
                    onChange={() => update({ recipientMode: 'selected' })}
                  />
                  Только выбранным
                </label>
              </div>

              {draft.recipientMode === 'selected' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {members.map((member) => {
                    const label = member.displayName ?? member.email ?? 'Участник';
                    return (
                      <label
                        key={member.userId}
                        className={cn(
                          'flex items-center gap-2 rounded-md border px-3 py-2 text-sm',
                          member.hasTelegram
                            ? 'cursor-pointer'
                            : 'cursor-not-allowed opacity-55',
                        )}
                      >
                        <Checkbox
                          checked={draft.recipientUserIds.includes(member.userId)}
                          disabled={!canManage || !member.hasTelegram}
                          onCheckedChange={() => toggleRecipient(member.userId)}
                        />
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {member.telegramUsername
                            ? `@${member.telegramUsername.replace(/^@/, '')}`
                            : member.hasTelegram
                              ? 'Telegram подключён'
                              : 'Нет Telegram'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {canManage && (
              <div className="flex flex-wrap justify-end gap-2 border-bs pbs-4">
                <Button
                  variant="outline"
                  disabled={saving || sending}
                  onClick={() => void save()}
                >
                  {saving && !sending ? <Loader2 className="size-4 motion-safe:animate-spin" /> : null}
                  Сохранить
                </Button>
                <Button disabled={saving || sending} onClick={() => void sendNow()}>
                  {sending ? (
                    <Loader2 className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                  Отправить сейчас
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ProjectsCard({ workspaceId }: { workspaceId: string }): React.ReactElement {
  const { projects, loading, move } = useWorkspaceProjects(workspaceId);
  const { data: workspaces } = useWorkspaces();
  const targets = (workspaces ?? []).filter((w) => w.id !== workspaceId);

  const handleMove = async (projectId: string, targetId: string): Promise<void> => {
    if (!targetId) return;
    try {
      await move(projectId, targetId);
      toast.success('Проект перенесён');
    } catch (e) {
      toast.error((e as Error).message || 'Не удалось перенести проект');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Проекты</CardTitle>
        <CardDescription>Проекты этого пространства. Перенос — только для&nbsp;владельца проекта.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-16" />
        ) : (projects?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">В&nbsp;пространстве пока нет проектов.</p>
        ) : (
          <ul className="divide-y">
            {(projects ?? []).map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <WorkspaceIcon name={p.name} icon={p.icon} className="size-6" />
                <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                {targets.length > 0 && (
                  <select
                    className={ROLE_SELECT_CLASS}
                    defaultValue=""
                    onChange={(e) => {
                      const target = e.target.value;
                      e.target.value = '';
                      void handleMove(p.id, target);
                    }}
                    aria-label={`Перенести проект «${p.name}»`}
                  >
                    <option value="" disabled>
                      Перенести в…
                    </option>
                    {targets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function DangerZoneCard({
  workspaceId,
  workspaceName,
  projectCount,
  isLast,
  onDeleted,
}: {
  workspaceId: string;
  workspaceName: string;
  projectCount: number;
  isLast: boolean;
  onDeleted: () => void;
}): React.ReactElement {
  const { submit, saving } = useDeleteWorkspace();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const blockedReason =
    projectCount > 0
      ? 'Сначала перенесите или удалите проекты пространства.'
      : isLast
        ? 'Нельзя удалить единственное пространство.'
        : null;

  const doDelete = async (): Promise<void> => {
    try {
      await submit(workspaceId);
      toast.success('Пространство удалено');
      setConfirmOpen(false);
      onDeleted();
    } catch (e) {
      toast.error((e as Error).message || 'Не удалось удалить пространство');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-destructive">Опасная зона</CardTitle>
        <CardDescription>Удаление пространства необратимо.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Button
          variant="outline"
          className="gap-2 text-destructive hover:bg-destructive-soft hover:text-destructive"
          disabled={blockedReason !== null}
          onClick={() => setConfirmOpen(true)}
        >
          <Trash2 className="size-4" />
          Удалить пространство
        </Button>
        {blockedReason && <p className="text-xs text-muted-foreground">{blockedReason}</p>}
      </CardContent>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Удалить «{workspaceName}»?</DialogTitle>
            <DialogDescription>
              Пространство будет удалено безвозвратно. Это действие нельзя отменить.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Отмена
            </Button>
            <Button
              variant="destructive"
              className="gap-2"
              disabled={saving}
              onClick={() => void doDelete()}
            >
              {saving ? <Loader2 className="size-4 motion-safe:animate-spin" /> : <Trash2 className="size-4" />}
              Удалить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
