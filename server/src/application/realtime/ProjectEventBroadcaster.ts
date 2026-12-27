import type { RealtimeEvent } from '../../domain/realtime/RealtimeEvent.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { RealtimePublisher } from './RealtimePublisher.js';

type Deps = {
  readonly members: ProjectMemberRepository;
  readonly publisher: RealtimePublisher;
  // Общий проект (db/182): кому из участников видна задача события. Без него — всем.
  readonly taskAudience?: (projectId: string, taskId: string, userIds: readonly string[]) => Promise<string[]>;
  // Resolves project workspace scopes once per broadcast so SSE fanout executes 0 DB queries per tab.
  readonly getProjectWorkspaceIds?: (projectId: string) => Promise<readonly string[]>;
  // Optional per-request tab identifier (`X-Tab-Id`) so the originating tab recognises its own SSE echo.
  readonly currentTabId?: () => string | null;
};

// Транслирует доменное событие проекта всем его участникам (по их userId). Так чужие
// вкладки/сессии узнают об изменении и рефетчат данные. Best-effort: ошибки резолва
// участников не должны влиять на основной запрос (вызывающий код глотает reject).
export class ProjectEventBroadcaster {
  constructor(private readonly deps: Deps) {}

  private resolveWorkspaceIds(projectId: string): Promise<readonly string[] | undefined> {
    return this.deps.getProjectWorkspaceIds
      ? this.deps.getProjectWorkspaceIds(projectId)
      : Promise.resolve(undefined);
  }

  // Участники проекта, которым видна задача (id задач скрытых правилами не рассылаем).
  private async taskMembers(projectId: string, taskId: string): Promise<{ ids: string[]; all: Awaited<ReturnType<ProjectMemberRepository['listByProject']>> }> {
    const all = await this.deps.members.listByProject(projectId);
    const userIds = all.map((m) => m.userId);
    const ids = this.deps.taskAudience ? await this.deps.taskAudience(projectId, taskId, userIds) : userIds;
    return { ids, all };
  }

  async broadcast(
    projectId: string,
    kind: 'task_changed' | 'project_changed',
    // Адресаты СВЕРХ участников проекта. Нужны для делегированных задач: задача может
    // лежать во «Входящих» делегатора, где единственный участник — он сам, а видит её и
    // ответственный. Без этого правка (например срочный приоритет) не доезжала до того,
    // кому задача назначена.
    extraUserIds: readonly string[] = [],
  ): Promise<void> {
    const sourceTabId = kind === 'task_changed' ? (this.deps.currentTabId?.() ?? null) : null;
    const [members, workspaceIds] = await Promise.all([
      this.deps.members.listByProject(projectId),
      this.resolveWorkspaceIds(projectId),
    ]);
    const userIds = new Set([...members.map((m) => m.userId), ...extraUserIds]);
    const payload = {
      kind,
      projectId,
      ...(sourceTabId ? { sourceTabId } : {}),
      ...(workspaceIds ? { workspaceIds } : {}),
    } as RealtimeEvent;
    for (const userId of userIds) {
      this.deps.publisher.publish(userId, payload);
    }
  }

  async broadcastTaskVersionCreated(event: {
    readonly projectId: string;
    readonly taskId: string;
    readonly actorUserId: string | null;
    readonly changedFields: readonly string[];
    readonly createdAt: Date;
    readonly recipientUserIds: readonly string[];
  }): Promise<void> {
    const [{ ids, all: members }, workspaceIds] = await Promise.all([
      this.taskMembers(event.projectId, event.taskId),
      this.resolveWorkspaceIds(event.projectId),
    ]);
    const actorDisplayName = event.actorUserId
      ? (members.find((member) => member.userId === event.actorUserId)?.user.displayName ?? null)
      : null;
    const recipientUserIds = new Set([...ids, ...event.recipientUserIds]);
    const payload: RealtimeEvent = {
      kind: 'task_version_created',
      projectId: event.projectId,
      taskId: event.taskId,
      actorUserId: event.actorUserId,
      actorDisplayName,
      changedFields: event.changedFields,
      createdAt: event.createdAt.toISOString(),
      ...(workspaceIds ? { workspaceIds } : {}),
    };
    for (const userId of recipientUserIds) {
      this.deps.publisher.publish(userId, payload);
    }
  }

  // Отдельный метод для comment_added — нужны taskId/commentId/ownerUserId, чтобы Ralph
  // диспетчер мгновенно подхватывал ответы юзера без 30с polling'а GET .../comments.
  async broadcastCommentAdded(
    projectId: string,
    taskId: string,
    commentId: string,
    ownerUserId: string,
    actorKind?: 'user' | 'agent' | 'system',
    agentName?: string | null,
  ): Promise<void> {
    const [{ ids }, workspaceIds] = await Promise.all([
      this.taskMembers(projectId, taskId),
      this.resolveWorkspaceIds(projectId),
    ]);
    const payload: RealtimeEvent = {
      kind: 'comment_added',
      projectId,
      taskId,
      commentId,
      ownerUserId,
      actorKind,
      agentName,
      ...(workspaceIds ? { workspaceIds } : {}),
    };
    for (const userId of ids) {
      this.deps.publisher.publish(userId, payload);
    }
  }

  // Смена статуса задачи (через move или авто-возврат awaiting_clarification → in_progress).
  // old/new нужны клиенту чтобы анимировать переезд между колонками канбана и подсветить
  // @mention'ы попавшие на awaiting_clarification.
  async broadcastStatusChanged(
    projectId: string,
    taskId: string,
    oldStatus: string,
    newStatus: string,
    actorUserId: string,
  ): Promise<void> {
    const [{ ids }, workspaceIds] = await Promise.all([
      this.taskMembers(projectId, taskId),
      this.resolveWorkspaceIds(projectId),
    ]);
    const payload: RealtimeEvent = {
      kind: 'task_status_changed',
      projectId,
      taskId,
      oldStatus,
      newStatus,
      actorUserId,
      ...(workspaceIds ? { workspaceIds } : {}),
    };
    for (const userId of ids) {
      this.deps.publisher.publish(userId, payload);
    }
  }

  // Сохранён снимок мониторинга — участники проекта мгновенно перекрашивают статус сервера.
  async broadcastSnapshotStored(projectId: string, serverId: string, status: string): Promise<void> {
    const [members, workspaceIds] = await Promise.all([
      this.deps.members.listByProject(projectId),
      this.resolveWorkspaceIds(projectId),
    ]);
    const payload: RealtimeEvent = {
      kind: 'snapshot_stored',
      projectId,
      serverId,
      status,
      ...(workspaceIds ? { workspaceIds } : {}),
    };
    for (const m of members) {
      this.deps.publisher.publish(m.userId, payload);
    }
  }

  // LIVE-сессия стартовала/завершилась — бейдж 🔴 на карточке задачи всем участникам.
  // Лёгкое событие (без firehose ленты — та идёт в task-scoped LiveEventHub).
  async broadcastLiveSessionChanged(
    projectId: string,
    taskId: string,
    sessionId: string,
    status: 'running' | 'completed' | 'failed' | 'timeout' | 'canceled',
    recipientUserIds: readonly string[] = [],
  ): Promise<void> {
    // Инициатор воркера получает сигнал до загрузки полного списка участников. Это важно
    // для его уже открытого drawer и также покрывает root-admin, который видит проект через
    // admin-bypass, но не состоит в members.
    const sent = new Set<string>();
    const emit = (userIds: Iterable<string>, workspaceIds?: readonly string[]): void => {
      const payload: RealtimeEvent = {
        kind: 'live_session_changed',
        projectId,
        taskId,
        sessionId,
        status,
        ...(workspaceIds ? { workspaceIds } : {}),
      };
      for (const userId of userIds) {
        if (sent.has(userId)) continue;
        sent.add(userId);
        this.deps.publisher.publish(userId, payload);
      }
    };

    if (!this.deps.getProjectWorkspaceIds) {
      emit(recipientUserIds);
      const { ids } = await this.taskMembers(projectId, taskId);
      emit(ids);
      return;
    }

    const membersPromise = this.taskMembers(projectId, taskId);
    const workspaceIds = await this.deps.getProjectWorkspaceIds(projectId);
    emit(recipientUserIds, workspaceIds);
    const { ids } = await membersPromise;
    emit(ids, workspaceIds);
  }
}
