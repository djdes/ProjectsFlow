// LIVE-вкладка, корзина, чат пространства.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { ChatEventHub } from '../infrastructure/realtime/ChatEventHub.js';
import { ChatService } from '../application/chat/ChatService.js';
import { DEFAULT_TRASH_RETENTION_DAYS, PurgeTrashedTasks } from '../application/task/PurgeTrashedTasks.js';
import { DispatchChatMentionNotifications } from '../application/chat/DispatchChatMentionNotifications.js';
import { DrizzleChatRepository } from '../infrastructure/repositories/DrizzleChatRepository.js';
import { DrizzleLiveRepository } from '../infrastructure/repositories/DrizzleLiveRepository.js';
import { DrizzleWorkerBudgetRepository } from '../infrastructure/repositories/DrizzleWorkerBudgetRepository.js';
import { EvaluateWorkerBudgetGuard } from '../application/worker-budget/EvaluateWorkerBudgetGuard.js';
import { GetTaskRunDiffs } from '../application/live/GetTaskRunDiffs.js';
import { InMemoryAgentDeviceCodeStore } from '../application/agent/AgentDeviceCodeStore.js';
import { LiveEventHub } from '../infrastructure/realtime/LiveEventHub.js';
import { LiveService } from '../application/live/LiveService.js';
import { QueryAppLogs, createAppLogSources } from '../application/app-backend/QueryAppLogs.js';
import { Sha256AgentTokenHasher } from '../infrastructure/crypto/Sha256AgentTokenHasher.js';
import { WorkspaceEventBroadcaster } from '../application/realtime/WorkspaceEventBroadcaster.js';
import { db } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { taskMergeAccess } from '../application/task/taskMergeAccess.js';
import { now, projectMemberRepo, projectRepo, userRepo, workspaceRepo } from './core.js';
import { notificationRepo, notifyCommentAdded, notifyStatusChanged, notifyTaskChanged, projectEventBroadcaster, realtimeHub } from './notifications.js';
import { checkBudget, gitTokenDelegationRepo, githubApi, githubTokenRepo, recordUsage, taskBillingAttributionRepo, taskCommentRepo, taskCommitRepo, taskRepo } from './taskServices.js';
import { reportTelegramWorkerResult } from './telegramComposer.js';
import { appAdminAuditRepo, appBackendRepo, appDatabaseStore, siteEditorService } from './sitesAndApps.js';

// ===== LIVE-вкладка задачи (db/053): стрим действий Ralph-воркера =====
// Task-scoped firehose live-событий (только для открытых SSE-вкладок; НЕ per-user bus).
export const liveEventHub = new LiveEventHub();
export const liveRepo = new DrizzleLiveRepository(db);
export const workerBudgetRepo = new DrizzleWorkerBudgetRepository(db);
export const evaluateWorkerBudgetGuard = new EvaluateWorkerBudgetGuard({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  budgets: workerBudgetRepo,
  idGen: idGenerator,
  now,
  notifyTaskChanged,
  notifyStatusChanged,
  notifyCommentAdded,
});
export const taskMergeAccessCheck = taskMergeAccess({ projects: projectRepo, members: projectMemberRepo, tasks: taskRepo });
// Единая лента логов дашборда (срез 2): сливает административный аудит (MariaDB, db/136),
// рантайм-аудит приложения (per-project SQLite) и события воркера (live-сессии) в одну
// ленту с чисткой detail от секретов. publish-источник пока не подключён — категория пустая.
export const queryAppLogs = new QueryAppLogs({
  projects: projectRepo,
  members: projectMemberRepo,
  sources: createAppLogSources({
    adminAudit: appAdminAuditRepo,
    appBackends: appBackendRepo,
    appDb: appDatabaseStore,
    live: liveRepo,
  }),
  now,
});
export const liveService = new LiveService({
  runDiffs: new GetTaskRunDiffs({ projects: projectRepo, tokens: githubTokenRepo, delegations: gitTokenDelegationRepo,
    users: userRepo, api: githubApi, commits: taskCommitRepo }),
  workerResults: reportTelegramWorkerResult,
  repo: liveRepo,
  access: { projects: projectRepo, members: projectMemberRepo },
  broadcaster: projectEventBroadcaster,
  liveEventHub,
  idGen: idGenerator,
  recordUsage,
  checkBudget,
  legacyAttribution: taskBillingAttributionRepo,
  tasks: taskRepo,
  budgetGuard: evaluateWorkerBudgetGuard,
});
// Startup-sweep: зависшие running-сессии (процесс упал, finish не доехал) → timeout.
// Best-effort: ошибка не должна мешать старту сервера.
void liveService.sweepStaleRunning().catch(() => {});

// То же для job'ов визуального редактора: воркер диспетчера мог умереть, не отчитавшись,
// и тогда job навсегда остаётся running, а у пользователя вечно крутится «Сохраняем правки
// в проект…». Подметаем на старте и раз в 5 минут — правки при этом возвращаются в черновик.
// Второй случай — job, который вообще никто не забрал (раннер выключен или у проекта нет
// живого диспетчера). Он опаснее running: публикация черновиков отказывается стартовать,
// пока висит очередь, поэтому один непринятый job навсегда блокирует сохранение правок
// в проект. Порог больше — занятый воркер имеет право подумать.
export const sweepSiteEditorJobs = (): void => {
  void siteEditorService.sweepStaleRunningJobs().catch(() => {});
  void siteEditorService.sweepStaleQueuedJobs().catch(() => {});
};
sweepSiteEditorJobs();
setInterval(sweepSiteEditorJobs, 5 * 60_000).unref();

// Автоочистка корзины задач (db/134): без неё мягко удалённые задачи копились бы в tasks
// бессрочно вместе с комментариями, версиями и вложениями. Срок хранения настраивается
// через TASK_TRASH_RETENTION_DAYS. Подметаем на старте и раз в час — задержка в час
// на фоне 30 дней хранения не значима.
export const trashRetentionDays =
  Number(process.env['TASK_TRASH_RETENTION_DAYS']) || DEFAULT_TRASH_RETENTION_DAYS;
export const purgeTrashedTasks = new PurgeTrashedTasks({ tasks: taskRepo });
void purgeTrashedTasks.execute(trashRetentionDays).catch(() => {});
setInterval(() => {
  void purgeTrashedTasks.execute(trashRetentionDays).catch(() => {});
}, 60 * 60_000).unref();

// ===== Чат пространства (db/075): общий канал участников пространства =====
// Workspace-scoped firehose событий чата (только для открытых SSE-вкладок; НЕ per-user bus).
export const chatEventHub = new ChatEventHub();
export const workspaceEventBroadcaster = new WorkspaceEventBroadcaster({
  members: workspaceRepo,
  publisher: realtimeHub,
});
export const chatService = new ChatService({
  repo: new DrizzleChatRepository(db),
  workspaces: workspaceRepo,
  chatEventHub,
  broadcaster: workspaceEventBroadcaster,
  mentions: new DispatchChatMentionNotifications({ notifications: notificationRepo, idGen: idGenerator }),
  idGen: idGenerator,
});

export const agentTokenHasher = new Sha256AgentTokenHasher();
export const agentDeviceCodeStore = new InMemoryAgentDeviceCodeStore();

// Periodic cleanup истёкших pending device-code'ов (10 min TTL → каждые 5 min достаточно).
// Если процесс рестартится — все pending'и теряются, что норм: юзер просто запросит новый.
setInterval(
  () => {
    const pruned = agentDeviceCodeStore.pruneExpired(new Date());
    if (pruned > 0) console.log(`[projectsflow] device-code: pruned ${pruned} expired`);
  },
  5 * 60 * 1000,
).unref();

