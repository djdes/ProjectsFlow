// Уведомления, push, лента действий, вебхуки, workflow, realtime.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { dispatchSignals } from './dispatchSignals.js';
import { CompositeNotificationPublisher } from '../infrastructure/notifications/CompositeNotificationPublisher.js';
import { DispatchWebhook } from '../application/integrations/DispatchWebhook.js';
import { DrizzleActivityRepository } from '../infrastructure/repositories/DrizzleActivityRepository.js';
import { DrizzleNotificationRepository } from '../infrastructure/repositories/DrizzleNotificationRepository.js';
import { DrizzleProjectJoinRequestRepository } from '../infrastructure/repositories/DrizzleProjectJoinRequestRepository.js';
import { DrizzleProjectWebhookRepository } from '../infrastructure/repositories/DrizzleProjectWebhookRepository.js';
import { DrizzleProjectWorkflowRepository } from '../infrastructure/repositories/DrizzleProjectWorkflowRepository.js';
import { DrizzlePushSubscriptionRepository } from '../infrastructure/repositories/DrizzlePushSubscriptionRepository.js';
import { DrizzleVapidKeyStore } from '../infrastructure/repositories/DrizzleVapidKeyStore.js';
import { EffectWorkflowActionRunner, RunWorkflow, WorkflowDispatchingActivityRecorder } from '../application/automation/RunWorkflow.js';
import { FilePublicBoardSnapshotCache } from '../infrastructure/promo-cache/FilePublicBoardSnapshotCache.js';
import { GetActivityFeed } from '../application/activity/GetActivityFeed.js';
import { ManageWebhooks } from '../application/integrations/ManageWebhooks.js';
import { ManageWorkflows } from '../application/automation/ManageWorkflows.js';
import { NotificationActionStates } from '../application/notifications/NotificationActionStates.js';
import { NotificationAlerts } from '../application/notifications/NotificationAlerts.js';
import { NotificationHub } from '../infrastructure/notifications/NotificationHub.js';
import { ProjectEventBroadcaster } from '../application/realtime/ProjectEventBroadcaster.js';
import { PublishingNotificationRepository } from '../infrastructure/notifications/PublishingNotificationRepository.js';
import { PushNotificationDispatcher } from '../application/push/PushNotificationDispatcher.js';
import { RealtimeHub } from '../infrastructure/realtime/RealtimeHub.js';
import { type Task, type TaskPriority } from '../domain/task/Task.js';
import { TokenCipher } from '../infrastructure/llm/TokenCipher.js';
import { VapidKeyProvider } from '../application/push/VapidKeyProvider.js';
import { WebPushSender, WebPushVapidKeyGenerator } from '../infrastructure/push/WebPushSender.js';
import { type WebhookEvent } from '../domain/integrations/ProjectWebhook.js';
import { db } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { requestTabContext } from '../infrastructure/request/RequestTabContext.js';
import { requireLate } from './late.js';
import { now, projectInviteRepo, projectMemberRepo, projectRepo, projectSharingRepo, taskVisibility, workspaceInviteRepo, workspaceRepo } from './core.js';

// Real-time-доставка: хаб + декоратор поверх Drizzle-репозитория. Любое создание
// уведомления автоматически push'ится подписчикам SSE.
export const notificationHub = new NotificationHub();
// Web Push (db/184): every bell notification also goes to the recipient's devices. Without
// configuration the VAPID keys are generated on first use and stored in the DB; the private key
// is encrypted with the same secret as the LLM subscription tokens (plain without a secret).
export const pushSubscriptionRepo = new DrizzlePushSubscriptionRepository(db);
export const vapidKeys = new VapidKeyProvider({
  store: new DrizzleVapidKeyStore(
    db,
    new TokenCipher(process.env['LLM_TOKEN_KEY'] || process.env['SECRETS_MASTER_KEY'] || process.env['REPO_ACCESS_HMAC_SECRET']),
  ),
  generator: new WebPushVapidKeyGenerator(),
  env: { publicKey: process.env['VAPID_PUBLIC_KEY'], privateKey: process.env['VAPID_PRIVATE_KEY'] },
  onRotated: async () => {
    await pushSubscriptionRepo.removeAll();
  },
  log: (message) => console.warn(message),
});
// Push services (Apple included) require an https: or mailto: sender contact.
export const vapidSubject = ((): string => {
  const explicit = process.env['VAPID_SUBJECT']?.trim();
  if (explicit) return explicit;
  const app = process.env['APP_URL'] ?? process.env['PUBLIC_APP_URL'] ?? '';
  return /^https:\/\/(?!localhost[:/]|localhost$)/u.test(app) ? app.replace(/\/$/u, '') : 'https://projectsflow.ru';
})();
export const pushNotificationDispatcher = new PushNotificationDispatcher({
  subscriptions: pushSubscriptionRepo,
  sender: new WebPushSender({ proxy: process.env['WEB_PUSH_HTTP_PROXY'] || undefined }),
  vapid: vapidKeys,
  subject: vapidSubject,
  // The same recipient check as for toasts (notificationAlerts below).
  canReceive: (userId, notification): Promise<boolean> => notificationAlerts.canReceive(userId, notification),
});
export const notificationRepo = new PublishingNotificationRepository(
  new DrizzleNotificationRepository(db),
  new CompositeNotificationPublisher([notificationHub, pushNotificationDispatcher]),
);
export const notificationAlerts = new NotificationAlerts({ repo: notificationRepo, workspaces: workspaceRepo });

// === Лента действий (activity feed) ===
export const activityRepo = new DrizzleActivityRepository(db, projectMemberRepo);
// best-effort рекордер: инжектится в мутирующие use-case'ы (создание/статус/удаление задач,
// комментарии, создание проекта, изменения участников). Резолвит пространство по проекту.
// Исходящие вебхуки проекта (db/138, срез 6). DispatchWebhook фан-аутит события ленты
// подписанным вебхукам. activityRecorder — подкласс, который после записи события ленты
// делает best-effort доставку: так «создание задачи доставляет подписанный POST» достигается
// через wiring, без правки CreateTask и всех ~40 мест инъекции activityRecorder.
export const projectWebhookRepo = new DrizzleProjectWebhookRepository(db);
export const dispatchWebhook = new DispatchWebhook({
  webhooks: projectWebhookRepo,
  idGen: idGenerator,
});
export const manageWebhooks = new ManageWebhooks({
  projects: projectRepo,
  members: projectMemberRepo,
  webhooks: projectWebhookRepo,
  dispatcher: dispatchWebhook,
  idGen: idGenerator,
});

// Правила «событие → действие» (db/139, срез 8 Workflows). Движок RunWorkflow встраивается в
// ту же ленту действий, что и вебхуки: WorkflowDispatchingActivityRecorder после записи
// события и фан-аута вебхуков запускает подходящие правила. Так «задача → done ⇒ Telegram»
// достигается через wiring, без правки MoveTask.
//
// Эффекты действий (Telegram/вебхук) заполняются НИЖЕ, после конструирования реальных
// сервисов (broadcastTelegramByTask объявлен позже по файлу). Мутируемый холдер разрывает
// порядок инициализации: движок и рекордер строим здесь, эффекты подключаем как только они
// есть. delegate/set_priority подключаются в composition/http/assigneesDeps.ts (там собран
// ChangeTaskAssignee); до 26.12.2026 их эффекта не было вовсе — правило писало «ok», а задача
// оставалась у прежнего ответственного и с прежним приоритетом.
export const projectWorkflowRepo = new DrizzleProjectWorkflowRepository(db);
export const workflowEffects: {
  delegate?: (projectId: string, taskId: string, assigneeUserId: string) => Promise<void>;
  setPriority?: (projectId: string, taskId: string, priority: TaskPriority) => Promise<void>;
  sendTelegram?: (projectId: string, message: string, taskId: string | null) => Promise<void>;
  triggerWebhook?: (projectId: string, event: WebhookEvent) => Promise<void>;
} = {};
export const runWorkflow = new RunWorkflow({
  workflows: projectWorkflowRepo,
  runner: new EffectWorkflowActionRunner({
    // Без подключённого эффекта — ошибка, а не тихое «ok»: журнал правила не должен врать.
    delegate: (p, t, u) => {
      if (!workflowEffects.delegate) throw new Error('действие недоступно');
      return workflowEffects.delegate(p, t, u);
    },
    setPriority: (p, t, pr) => {
      if (!workflowEffects.setPriority) throw new Error('действие недоступно');
      return workflowEffects.setPriority(p, t, pr);
    },
    sendTelegram: (p, m, t) => workflowEffects.sendTelegram?.(p, m, t) ?? Promise.resolve(),
    triggerWebhook: (p, e) => workflowEffects.triggerWebhook?.(p, e) ?? Promise.resolve(),
  }),
});
export const activityRecorder = new WorkflowDispatchingActivityRecorder(
  {
    activity: activityRepo,
    resolveWorkspaceId: (projectId) => projectRepo.getWorkspaceId(projectId),
    idGen: idGenerator,
  },
  dispatchWebhook,
  runWorkflow,
);
export const manageWorkflows = new ManageWorkflows({
  projects: projectRepo,
  members: projectMemberRepo,
  workflows: projectWorkflowRepo,
  idGen: idGenerator,
});
export const projectJoinRequestRepo = new DrizzleProjectJoinRequestRepository(db);
// Живое состояние приглашений и запросов доступа: кнопки «Принять» только там, где ещё есть
// на что отвечать (колокольчик, лента «Действие», бейджи).
export const notificationActionStates = new NotificationActionStates({
  repo: notificationRepo,
  joinRequests: projectJoinRequestRepo,
  projectInvites: projectInviteRepo,
  workspaceInvites: workspaceInviteRepo,
  hasProjectAccess: async (projectId, userId) => (await projectMemberRepo.findForProject(projectId, userId)) !== null,
  isWorkspaceMember: async (workspaceId, userId) => (await workspaceRepo.getMembership(workspaceId, userId)) !== null,
  now,
});
export const getActivityFeed = new GetActivityFeed({
  activity: activityRepo,
  notifications: notificationRepo,
  actionStates: notificationActionStates,
  // Объявлен ниже — зовём через замыкание (к моменту запросов уже инициализирован).
  hiddenTaskIds: (userId, refs) => requireLate('hiddenTaskIds')(userId, refs),
});
// GC: чистим события старше 30 дней (на старте + раз в сутки).
export const ACTIVITY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const sweepActivity = (): void => {
  void activityRepo.deleteOlderThan(new Date(Date.now() - ACTIVITY_TTL_MS)).catch(() => {});
};
sweepActivity();
setInterval(sweepActivity, 24 * 60 * 60 * 1000).unref();
// Real-time-события (task/project changed) для live-обновления UI без перезагрузки.
// Транслируются всем участникам проекта по тому же SSE-коннекту, что и уведомления.
export const realtimeHub = new RealtimeHub((userId, event) => {
  switch (event.kind) {
    case 'task_changed':
    case 'task_version_created':
    case 'task_status_changed':
    case 'comment_added':
      dispatchSignals.notify(userId, 'tasks');
      break;
    case 'project_changed':
      dispatchSignals.notify(userId, 'kb');
      dispatchSignals.notify(userId, 'tasks');
  }
});
export const projectEventBroadcaster: ProjectEventBroadcaster = new ProjectEventBroadcaster({
  members: projectMemberRepo,
  publisher: realtimeHub,
  currentTabId: () => requestTabContext.current(),
  getProjectWorkspaceIds: (projectId: string) => projectSharingRepo.workspaceIdsOf(projectId),
  // Общий проект (db/182): события задачи — только тем, кому она видна. taskRepo объявлен
  // ниже — берём через замыкание (к моменту событий уже инициализирован).
  taskAudience: async (projectId: string, taskId: string, userIds: readonly string[]): Promise<string[]> => {
    if ((await projectSharingRepo.loadMany([projectId])).size === 0) return [...userIds];
    const task: Task | null = await requireLate('taskRepo').getByIdIncludingDeleted(taskId);
    return task ? taskVisibility.filterAudience(task, userIds) : [...userIds];
  },
});
// Дисковый JSON-кэш публичных досок (0 SELECT при выдаче /api/public/boards/* и /p/:slug.md).
// Ссылка объявляется до notify*, сам инстанс создаётся сразу после taskRepo/taskCommentRepo.
export let publicBoardSnapshotCache: FilePublicBoardSnapshotCache | null = null;

// Best-effort: ошибка резолва участников не должна влиять на основной запрос.
export const notifyTaskChanged = (projectId: string, extraUserIds: readonly string[] = []): void => {
  publicBoardSnapshotCache?.scheduleRefreshProject(projectId);
  void projectEventBroadcaster.broadcast(projectId, 'task_changed', extraUserIds).catch(() => {});
};
export const notifyProjectChanged = (projectId: string): void => {
  publicBoardSnapshotCache?.scheduleRefreshProject(projectId);
  void projectEventBroadcaster.broadcast(projectId, 'project_changed').catch(() => {});
};
// SSE comment_added — для Ralph-диспетчера (мгновенная реакция вместо polling'а).
export const notifyCommentAdded = (
  projectId: string,
  taskId: string,
  commentId: string,
  ownerUserId: string,
  actorKind?: 'user' | 'agent' | 'system',
  agentName?: string | null,
): void => {
  publicBoardSnapshotCache?.scheduleRefreshProject(projectId);
  void projectEventBroadcaster
    .broadcastCommentAdded(projectId, taskId, commentId, ownerUserId, actorKind, agentName)
    .catch(() => {});
};
// SSE task_status_changed — move и авто-возврат awaiting_clarification → in_progress.
export const notifyStatusChanged = (
  projectId: string,
  taskId: string,
  oldStatus: string,
  newStatus: string,
  actorUserId: string,
): void => {
  publicBoardSnapshotCache?.scheduleRefreshProject(projectId);
  void projectEventBroadcaster
    .broadcastStatusChanged(projectId, taskId, oldStatus, newStatus, actorUserId)
    .catch(() => {});
};

// Экземпляр создаётся позже (см. aiActions); notify* читают актуальное значение.
export function setPublicBoardSnapshotCache(value: FilePublicBoardSnapshotCache): void {
  publicBoardSnapshotCache = value;
}
