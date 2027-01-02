import { MysqlTelegramWorkerResultOutbox } from '../infrastructure/repositories/MysqlTelegramWorkerResultOutbox.js';
import { WorkerTaskNotifications } from '../application/telegram/WorkerTaskNotifications.js';
import { MysqlWorkerMilestoneOutbox } from '../infrastructure/repositories/MysqlWorkerMilestoneOutbox.js';
// Почта, приёмка, повторы, вложения, ИИ-метеринг, KB, Telegram-уведомления, LLM.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { dispatchSignals } from './dispatchSignals.js';
import { AiConversationEventHub } from '../infrastructure/realtime/AiConversationEventHub.js';
import { AiConversationService } from '../application/ai-conversation/AiConversationService.js';
import { AiPromptJobCleanup } from '../application/ai-prompt/AiPromptJobCleanup.js';
import { BuyPlan } from '../application/usage/BuyPlan.js';
import { ChatGptCodexTransport } from '../infrastructure/llm/ChatGptCodexTransport.js';
import { ChatGptDeviceAuthClient } from '../infrastructure/llm/ChatGptDeviceAuthClient.js';
import { CheckBudget } from '../application/usage/CheckBudget.js';
import { ConnectTelegramAccount } from '../application/telegram/ConnectTelegramAccount.js';
import { CreateTask } from '../application/task/CreateTask.js';
import { CreateWorkspaceInvite } from '../application/workspace/CreateWorkspaceInvite.js';
import { DeliverWorkspaceInvites } from '../application/workspace/DeliverWorkspaceInvites.js';
import { DeviceFlowStore } from '../infrastructure/github/DeviceFlowStore.js';
import { DispatchTaskChangeNotifications } from '../application/notifications/DispatchTaskChangeNotifications.js';
import { DispatchingKbStore } from '../infrastructure/kb/DispatchingKbStore.js';
import { DrizzleAdminAuditLog } from '../infrastructure/repositories/DrizzleAdminAuditLog.js';
import { DrizzleAdminRepository } from '../infrastructure/repositories/DrizzleAdminRepository.js';
import { DrizzleAgentTokenRepository } from '../infrastructure/repositories/DrizzleAgentTokenRepository.js';
import { DrizzleAiConversationRepository } from '../infrastructure/repositories/DrizzleAiConversationRepository.js';
import { DrizzleAiPromptJobRepository } from '../infrastructure/repositories/DrizzleAiPromptJobRepository.js';
import { DrizzleApprovalSummaryRepository } from '../infrastructure/repositories/DrizzleApprovalSummaryRepository.js';
import { DrizzleAutomationRepository } from '../infrastructure/repositories/DrizzleAutomationRepository.js';
import { DrizzleDigestSettingsRepository } from '../infrastructure/repositories/DrizzleDigestSettingsRepository.js';
import { DrizzleEmployeeRepository } from '../infrastructure/repositories/DrizzleEmployeeRepository.js';
import { DrizzleTimeEntryRepository } from '../infrastructure/repositories/DrizzleTimeEntryRepository.js';
import { DrizzleGitTokenDelegationRepository } from '../infrastructure/repositories/DrizzleGitTokenDelegationRepository.js';
import { DrizzleGithubTokenRepository } from '../infrastructure/repositories/DrizzleGithubTokenRepository.js';
import { DrizzleKbDocumentRepository } from '../infrastructure/repositories/DrizzleKbDocumentRepository.js';
import { DrizzleLlmConnectionRepository } from '../infrastructure/repositories/DrizzleLlmConnectionRepository.js';
import { DrizzleLlmDeviceLoginRepository } from '../infrastructure/repositories/DrizzleLlmDeviceLoginRepository.js';
import { DrizzleLlmSettingsRepository } from '../infrastructure/repositories/DrizzleLlmSettingsRepository.js';
import { DrizzlePlatformStatsRepository } from '../infrastructure/repositories/DrizzlePlatformStatsRepository.js';
import { DrizzleProjectFinanceRepository } from '../infrastructure/repositories/DrizzleProjectFinanceRepository.js';
import { DrizzleSecretsRepository } from '../infrastructure/repositories/DrizzleSecretsRepository.js';
import { DrizzleTaskAttachmentRepository } from '../infrastructure/repositories/DrizzleTaskAttachmentRepository.js';
import { DrizzleTaskBillingAttributionRepository } from '../infrastructure/repositories/DrizzleTaskBillingAttributionRepository.js';
import { DrizzleTaskCommentRepository } from '../infrastructure/repositories/DrizzleTaskCommentRepository.js';
import { DrizzleTaskCommitRepository } from '../infrastructure/repositories/DrizzleTaskCommitRepository.js';
import { DrizzleTaskDependencyRepository } from '../infrastructure/repositories/DrizzleTaskDependencyRepository.js';
import { DrizzleTaskRepository } from '../infrastructure/repositories/DrizzleTaskRepository.js';
import { DrizzleTaskSearchRepository } from '../infrastructure/repositories/DrizzleTaskSearchRepository.js';
import { DrizzleTaskVersionRepository } from '../infrastructure/repositories/DrizzleTaskVersionRepository.js';
import { DrizzleTelegramGroupMemberRepository } from '../infrastructure/repositories/DrizzleTelegramGroupMemberRepository.js';
import { DrizzleTelegramGroupOwnerRepository } from '../infrastructure/repositories/DrizzleTelegramGroupOwnerRepository.js';
import { DrizzleTelegramMessageTaskRepository } from '../infrastructure/repositories/DrizzleTelegramMessageTaskRepository.js';
import { DrizzleTelegramOutboundRepository } from '../infrastructure/repositories/DrizzleTelegramOutboundRepository.js';
import { DrizzleTelegramPairingRepository } from '../infrastructure/repositories/DrizzleTelegramPairingRepository.js';
import { DrizzleTelegramRalphQuestionRepository } from '../infrastructure/repositories/DrizzleTelegramRalphQuestionRepository.js';
import { DrizzleTelegramTaskMessageRepository } from '../infrastructure/repositories/DrizzleTelegramTaskMessageRepository.js';
import { DrizzleTelegramWorkGroupRepository } from '../infrastructure/repositories/DrizzleTelegramWorkGroupRepository.js';
import { DrizzleUsageLedgerRepository } from '../infrastructure/repositories/DrizzleUsageLedgerRepository.js';
import { DrizzleUserActivityRepository } from '../infrastructure/repositories/DrizzleUserActivityRepository.js';
import { DrizzleWorkspaceAssigneeDigestRepository } from '../infrastructure/repositories/DrizzleWorkspaceAssigneeDigestRepository.js';
import { DrizzleWorkspaceNeighborsRepository } from '../infrastructure/repositories/DrizzleWorkspaceNeighborsRepository.js';
import { type EmailSender } from '../application/notifications/EmailSender.js';
import { FallbackLlmTextGenerator } from '../application/llm/FallbackLlmTextGenerator.js';
import { FetchGithubApiClient } from '../infrastructure/github/FetchGithubApiClient.js';
import { FileSystemAttachmentStorage } from '../infrastructure/storage/FileSystemAttachmentStorage.js';
import { GetTelegramStatus } from '../application/telegram/GetTelegramStatus.js';
import { GetUserUsage } from '../application/usage/GetUserUsage.js';
import { GithubKbBackend } from '../infrastructure/kb/GithubKbBackend.js';
import { GithubKbRepository } from '../infrastructure/kb/GithubKbRepository.js';
import { GithubProjectPackageJsonReader } from '../infrastructure/github/GithubProjectPackageJsonReader.js';
import { GroqTextGenerator } from '../infrastructure/groq/GroqTextGenerator.js';
import { GroqVoiceTranscriber } from '../infrastructure/groq/GroqVoiceTranscriber.js';
import { HttpTelegramClient } from '../infrastructure/telegram/HttpTelegramClient.js';
import { InMemoryRateLimiter } from '../infrastructure/ratelimit/InMemoryRateLimiter.js';
import { LlmAccessService } from '../application/llm/LlmAccessService.js';
import { LlmConnectionService } from '../application/llm/LlmConnectionService.js';
import { LlmGateway } from '../application/llm/LlmGateway.js';
import { LlmRouter } from '../application/llm/LlmRouter.js';
import { LlmSettingsService } from '../application/llm/LlmSettingsService.js';
import { LlmTextGenerator } from '../application/llm/LlmTextGenerator.js';
import { LocalKbBackend } from '../infrastructure/kb/LocalKbBackend.js';
import { LoggingEmailSender } from '../infrastructure/email/LoggingEmailSender.js';
import { ManageProjectRepositoryCode } from '../application/github/ManageProjectRepositoryCode.js';
import { ManageTaskDependencies } from '../application/task/ManageTaskDependencies.js';
import { AdvanceUnblockedDependents } from '../application/task/AdvanceUnblockedDependents.js';
import { ManageTelegramWorkGroups } from '../application/telegram/ManageTelegramWorkGroups.js';
import { MysqlCommentAcknowledgementRepository } from '../infrastructure/repositories/MysqlCommentAcknowledgementRepository.js';
import { PairTelegramAccount } from '../application/telegram/PairTelegramAccount.js';
import { type PlanMonthlyOverride } from '../domain/usage/Plan.js';
import { ProjectNotificationService } from '../application/notifications/ProjectNotificationService.js';
import { RecordUsage } from '../application/usage/RecordUsage.js';
import { SERVER_AI_CONVERSATION_MODES } from '../application/ai-conversation/aiConversationServerQueue.js';
import { SERVER_AI_PROMPT_MODES } from '../application/ai-prompt/aiPromptServerQueue.js';
import { SendAgentTelegramNotification } from '../application/telegram/SendAgentTelegramNotification.js';
import { ServerExecutionPolicy } from '../application/llm/ServerExecutionPolicy.js';
import { type ServerQueueAdapter, ServerQueueRunner } from '../application/llm/ServerQueueRunner.js';
import { SmtpEmailSender } from '../infrastructure/email/SmtpEmailSender.js';
import { SpawnNextRecurringTask } from '../application/task/SpawnNextRecurringTask.js';
import { SyncTelegramGroupMembers } from '../application/telegram/SyncTelegramGroupMembers.js';
import { TaskApprovalService } from '../application/task/TaskApprovalService.js';
import { TaskVersionRecorder } from '../application/task/TaskVersionRecorder.js';
import { TokenCipher } from '../infrastructure/llm/TokenCipher.js';
import { config } from '../presentation/config.js';
import { db, pool } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { pickDefaultDispatcherUserId } from '../application/project/pickDefaultDispatcher.js';
import { platformDispatcherTrust } from '../application/project/platformDispatcherTrust.js';
import { aiGatewayAccess } from '../application/llm/aiGatewayAccess.js';
import { randomBytes } from 'node:crypto';
import { resolveDefaultAiDispatcher } from '../application/ai-prompt/resolveDefaultAiDispatcher.js';
import { resolve as resolvePath } from 'node:path';
import { late, requireLate } from './late.js';
import { now, projectMemberRepo, projectRepo, projectSharingRepo, requestMemo, requestWorkspaceContext, taskVisibility, userRepo, workerPolicy, workspaceInviteRepo, workspaceProjectAccessRepo, workspaceRepo } from './core.js';
import { activityRecorder, notificationRepo, notifyCommentAdded, notifyStatusChanged, notifyTaskChanged, projectEventBroadcaster } from './notifications.js';

export const githubTokenRepo = new DrizzleGithubTokenRepository(db);

// Email: SMTP если задан SMTP_HOST, иначе логирующая заглушка (dev без почтовика).
export const emailSender: EmailSender = process.env['SMTP_HOST']
  ? new SmtpEmailSender({
      host: process.env['SMTP_HOST'],
      port: Number(process.env['SMTP_PORT'] ?? 587),
      user: process.env['SMTP_USER'] ?? '',
      password: process.env['SMTP_PASSWORD'] ?? '',
      from: process.env['SMTP_FROM'] ?? process.env['SMTP_USER'] ?? 'no-reply@projectsflow.ru',
      secure: Number(process.env['SMTP_PORT'] ?? 587) === 465,
      // Строгая проверка cert по умолчанию; SMTP_TLS_REJECT_UNAUTHORIZED=false —
      // для self-hosted MTA с самоподписанным сертификатом.
      rejectUnauthorized: process.env['SMTP_TLS_REJECT_UNAUTHORIZED'] !== 'false',
    })
  : new LoggingEmailSender();
export const appBaseUrl =
  process.env['APP_URL'] ?? process.env['PUBLIC_APP_URL'] ?? 'http://localhost:5173';

// Приёмка задач руководителем (db/150): одна политика для MoveTask и системных потоков
// закрытия задач (close-proposal, commit-sync, Telegram-композер).
export const taskApprovalService = new TaskApprovalService({
  workspaces: workspaceRepo,
  projectWorkspaceIds: (projectId) => projectSharingRepo.workspaceIdsOf(projectId),
});
// Пространство создания задачи общего проекта (db/182): явно переданное или пространство
// запроса (X-Workspace-Id), если человек в нём участник; иначе основное, если он участник
// основного; иначе его единственное подключённое пространство. null — основное.
export const resolveTaskOrigin = async (input: {
  readonly projectId: string;
  readonly homeWorkspaceId: string;
  readonly userId: string;
  readonly requested: string | null | undefined;
}): Promise<string | null> => {
  const workspaceIds = await projectSharingRepo.workspaceIdsOf(input.projectId);
  if (workspaceIds.length <= 1) return null;
  const memberships = await projectSharingRepo.memberships(
    [input.userId],
    [{ projectId: input.projectId, workspaceIds }],
  );
  const mine = memberships.filter((m) => !m.excluded || m.role === 'owner' || m.role === 'lead').map((m) => m.workspaceId);
  const preferred = input.requested ?? requestWorkspaceContext.get(input.userId)?.workspace?.id ?? null;
  if (preferred && mine.includes(preferred)) return preferred === input.homeWorkspaceId ? null : preferred;
  if (mine.includes(input.homeWorkspaceId)) return null;
  const linked = mine.filter((id) => id !== input.homeWorkspaceId);
  return linked.length === 1 ? linked[0]! : null;
};

export const githubApi = new FetchGithubApiClient(config.github.clientId);

// Один экземпляр на процесс — внутри TTL-кэш package.json. Второй экземпляр означал бы
// второй кэш и удвоенный поход в GitHub: читатель нужен и «Сайту проекта», и кнопке перевода.
export const projectPackageJsonReader = new GithubProjectPackageJsonReader({
  projects: projectRepo,
  tokens: githubTokenRepo,
  api: githubApi,
});
export const deviceFlowStore = new DeviceFlowStore();
export const kbRepo = new GithubKbRepository(githubApi);
export const kbDocumentRepo = new DrizzleKbDocumentRepository(db);

export const secretsRepo = new DrizzleSecretsRepository(db);
export const taskVersionRepo = new DrizzleTaskVersionRepository(db);
export let workerTaskNotifications: WorkerTaskNotifications;
export let taskChangeNotifications: DispatchTaskChangeNotifications | undefined;
// Повторяющиеся задачи (db/185): следующий повтор ставится из того же центрального потока
// изменений, что и уведомления, — так его ставит любой путь перевода задачи в 'done'.
export let recurringTasks: SpawnNextRecurringTask | undefined;
export const taskVersionRecorder = new TaskVersionRecorder({
  onChanged: async (change) => {
    // Независимые подписчики: сбой рассылки не должен отменять повтор и наоборот.
    const results = await Promise.allSettled([
      taskChangeNotifications?.execute(change),
      workerTaskNotifications?.onTaskChanged(change),
      recurringTasks?.onTaskChanged(change),
    ]);
    for (const result of results) {
      if (result.status === 'rejected') console.warn('[task-changes] subscriber failed', result.reason);
    }
  },
  versions: taskVersionRepo,
  idGen: idGenerator,
  onRecorded: (event) => projectEventBroadcaster.broadcastTaskVersionCreated(event),
});
export const taskRepo = new DrizzleTaskRepository(db, taskVersionRecorder, requestMemo);
late.taskRepo = taskRepo;
// Видимые человеку задачи общих проектов (db/182) — для пост-фильтра поиска.
export const visibleTaskIds = async (userId: string, taskIds: readonly string[]): Promise<ReadonlySet<string>> => {
  const list = await taskRepo.listByIds(taskIds);
  return new Set((await taskVisibility.filterTasks(userId, list)).map((task) => task.id));
};
// Общие проекты (db/182): задачи из ссылок, скрытые от человека правилами. Ссылка
// оценивается в своём проекте: задача, уехавшая в другой проект, — как задача основного
// пространства (автор и ответственный — прежние); удалённая насовсем — задача основного
// пространства без автора и ответственного. Задачи обычных проектов не скрыты.
export const hiddenTaskIds = async (
  userId: string,
  refs: ReadonlyArray<{ readonly projectId: string; readonly taskId: string }>,
): Promise<ReadonlySet<string>> => {
  if (refs.length === 0) return new Set();
  const shared = await projectSharingRepo.loadMany(refs.map((ref) => ref.projectId));
  const sharedRefs = refs.filter((ref) => shared.has(ref.projectId));
  const ids = [...new Set(sharedRefs.map((ref) => ref.taskId))];
  if (ids.length === 0) return new Set();
  const found = new Map((await taskRepo.listByIds(ids)).map((task) => [task.id, task] as const));
  const deleted = await Promise.all(ids.filter((id) => !found.has(id)).map((id) => taskRepo.getByIdIncludingDeleted(id)));
  for (const task of deleted) if (task) found.set(task.id, task);
  const candidates = sharedRefs.map((ref) => {
    const task = found.get(ref.taskId);
    const sameProject = task?.projectId === ref.projectId;
    return {
      id: ref.taskId,
      projectId: ref.projectId,
      createdBy: task?.createdBy ?? null,
      assignee: { userId: task?.assignee.userId ?? '' },
      originWorkspaceId: sameProject ? (task?.originWorkspaceId ?? null) : null,
    };
  });
  const visible = await taskVisibility.filterTasks(userId, candidates);
  const shown = new Set(visible.map((c) => `${c.projectId}|${c.id}`));
  return new Set(candidates.filter((c) => !shown.has(`${c.projectId}|${c.id}`)).map((c) => c.id));
};
late.hiddenTaskIds = hiddenTaskIds;
export const taskCommitRepo = new DrizzleTaskCommitRepository(db);
export const taskAttachmentRepo = new DrizzleTaskAttachmentRepository(db);
// Бинарные вложения живут вне каталога релиза и переиспользуются HTTP-роутами и Telegram.
export const uploadsDir = resolvePath(process.env['UPLOADS_DIR'] ?? 'uploads');
export const attachmentStorage = new FileSystemAttachmentStorage(uploadsDir);
export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;
export const MAX_COVER_BYTES = 20 * 1024 * 1024;
console.log(`[projectsflow] attachments dir: ${uploadsDir}`);
export const taskCommentRepo = new DrizzleTaskCommentRepository(db);
export const taskDependencyRepo = new DrizzleTaskDependencyRepository(db);
export const manageTaskDependencies = new ManageTaskDependencies({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  dependencies: taskDependencyRepo,
});
export const advanceUnblockedDependents = new AdvanceUnblockedDependents({
  dependencies: taskDependencyRepo,
  tasks: taskRepo,
  taskCommits: taskCommitRepo,
  comments: taskCommentRepo,
  idGen: idGenerator,
  workerPolicy,
  activityRecorder,
  onTaskChanged: notifyTaskChanged,
  onStatusChanged: notifyStatusChanged,
  onCommentAdded: notifyCommentAdded,
});
export const commentAcknowledgementRepo = new MysqlCommentAcknowledgementRepository(pool);
export const taskBillingAttributionRepo = new DrizzleTaskBillingAttributionRepository(db);
export const digestSettingsRepo = new DrizzleDigestSettingsRepository(db, projectMemberRepo);
export const workspaceAssigneeDigestRepo = new DrizzleWorkspaceAssigneeDigestRepository(db);
export const agentTokenRepo = new DrizzleAgentTokenRepository(db);
export const aiPromptJobRepo = new DrizzleAiPromptJobRepository(db);
// Метеринг расхода ИИ (db/082): единый ledger + хаб RecordUsage, который зовут все
// completion-пути (live / ai_prompt / monitoring / commit_sync). См. план gleaming-munching-locket.
export const usageLedgerRepo = new DrizzleUsageLedgerRepository(db);
export const recordUsage = new RecordUsage({ ledger: usageLedgerRepo, idGen: idGenerator });
// Env-оверрайд МЕСЯЧНОГО лимита плана в USD (для тестов/тюнинга без деплоя). Пусто →
// PLAN_MONTHLY_USD ($50 Prime / $100 VIP). Недельный = месяц/4, 5ч = недельный×0.4.
// Напр. USAGE_PRIME_MONTHLY_USD=2 → блок Prime ловится в тесте почти сразу.
export const usageCapsOverride = ((): PlanMonthlyOverride | undefined => {
  const num = (name: string): number | undefined => {
    const raw = process.env[name];
    if (!raw) return undefined;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 ? v : undefined;
  };
  const prime = num('USAGE_PRIME_MONTHLY_USD');
  const vip = num('USAGE_VIP_MONTHLY_USD');
  if (prime === undefined && vip === undefined) return undefined;
  return {
    ...(prime !== undefined ? { prime } : {}),
    ...(vip !== undefined ? { vip } : {}),
  };
})();
export const getUserUsage = new GetUserUsage({
  ledger: usageLedgerRepo,
  users: userRepo,
  now,
  capsOverride: usageCapsOverride,
  unlimitedUserIds: new Set((process.env.USAGE_UNLIMITED_USER_IDS ?? '')
    .split(',').map((id) => id.trim()).filter(Boolean)),
});
export const buyPlan = new BuyPlan({ users: userRepo, now });
export const checkBudget = new CheckBudget({ getUserUsage });
export const automationRepo = new DrizzleAutomationRepository(db);
export const taskSearchRepo = new DrizzleTaskSearchRepository(db, projectMemberRepo);
export const adminRepo = new DrizzleAdminRepository(db);
export const adminAuditLog = new DrizzleAdminAuditLog(db, idGenerator);
export const userActivityRepo = new DrizzleUserActivityRepository(db);
export const platformStatsRepo = new DrizzlePlatformStatsRepository(db);
export const employeeRepo = new DrizzleEmployeeRepository(db);
export const projectFinanceRepo = new DrizzleProjectFinanceRepository(db);
export const timeEntryRepo = new DrizzleTimeEntryRepository(db);

export const gitTokenDelegationRepo = new DrizzleGitTokenDelegationRepository(db, idGenerator);
export const manageProjectRepositoryCode = new ManageProjectRepositoryCode({
  projects: projectRepo,
  members: projectMemberRepo,
  tokens: githubTokenRepo,
  api: githubApi,
  delegations: gitTokenDelegationRepo,
  users: userRepo,
  activity: activityRecorder,
});

// KB-store: единый фасад, выбирающий github↔local-бэкенд по project.kbKind.
// v0.16+: GithubKbBackend получает `delegations`/`projects`/`users` для
// fallback'а на делегированный токен в `resolveEffectiveGithubToken`.
export const kbStore = new DispatchingKbStore({
  onChange: dispatcher => dispatchSignals.notify(dispatcher, 'kb'),
  github: new GithubKbBackend({
    kb: kbRepo,
    tokens: githubTokenRepo,
    projects: projectRepo,
    delegations: gitTokenDelegationRepo,
    users: userRepo,
  }),
  local: new LocalKbBackend({ docs: kbDocumentRepo, idGen: idGenerator }),
});

// In-memory rate-limiter для agent repo-usage / repo-access-requests.
export const agentRateLimiter = new InMemoryRateLimiter();
setInterval(() => agentRateLimiter.pruneExpired(), 10 * 60 * 1000).unref();

// Invitation emails can go to any address, so each account has a budget: 50 an hour, 200 a day.
export const mayEmailInvite = (userId: string): boolean =>
  agentRateLimiter.hit(`invite-mail:h:${userId}`, 50, 60 * 60 * 1000) &&
  agentRateLimiter.hit(`invite-mail:d:${userId}`, 200, 24 * 60 * 60 * 1000);

// Who may use the platform dispatcher: admins and members of admin-owned workspaces.
// AUTO_DISPATCH_ALL_PROJECTS=1 restores the old "everyone".
export const mayUsePlatformDispatcher = platformDispatcherTrust({
  users: userRepo,
  workspaces: workspaceRepo,
  trustEveryone: process.env['AUTO_DISPATCH_ALL_PROJECTS'] === '1',
});

// Shared AI spend (LLM gateway, text and image jobs, speech to text): see aiGatewayAccess.
export const aiSpend = {
  access: aiGatewayAccess({
    users: userRepo,
    projects: projectRepo,
    isTeammate: platformDispatcherTrust({ users: userRepo, workspaces: workspaceRepo }),
    extraUserIds: new Set((process.env['LLM_GATEWAY_USER_IDS'] ?? '')
      .split(',').map((id) => id.trim()).filter(Boolean)),
  }),
  rateLimiter: agentRateLimiter,
};

// Default Ralph dispatcher policy for new projects: the first admin
// with an active agent token, only for projects of trusted creators; otherwise null and the project
// stays manual. Used by CreateProject (web and agent flows).
export const resolveDefaultDispatcher = async (creatorUserId: string): Promise<string | null> =>
  (await mayUsePlatformDispatcher(creatorUserId))
    ? pickDefaultDispatcherUserId(userRepo, agentTokenRepo)
    : null;

// AI prompt-improvement: дефолтный диспетчер для Inbox-задач (без projectId).
// Логика — в resolveDefaultAiDispatcher: явный AI_PROMPT_DEFAULT_DISPATCHER_EMAIL (если
// у юзера есть активный токен) → иначе фоллбэк на первого админа с активным токеном
// (дежурный Ralph-диспетчер). Фоллбэк = «работает из коробки» даже без env.
// Кешируем на 60 сек: не лазим в БД на каждый enqueue, но подхватываем revoke токенов
// и переименования email'а.
export const aiPromptDefaultDispatcherEmail = (
  process.env['AI_PROMPT_DEFAULT_DISPATCHER_EMAIL'] ?? ''
).trim().toLowerCase();
export let aiPromptDispatcherCache: { userId: string | null; cachedAt: number } | null = null;
export const AI_PROMPT_DISPATCHER_CACHE_TTL_MS = 60 * 1000;
export const resolveDefaultAiDispatcherUserId = async (): Promise<string | null> => {
  const now = Date.now();
  if (aiPromptDispatcherCache && now - aiPromptDispatcherCache.cachedAt < AI_PROMPT_DISPATCHER_CACHE_TTL_MS) {
    return aiPromptDispatcherCache.userId;
  }
  const userId = await resolveDefaultAiDispatcher({
    email: aiPromptDefaultDispatcherEmail,
    users: userRepo,
    agentTokens: agentTokenRepo,
  });
  aiPromptDispatcherCache = { userId, cachedAt: now };
  return userId;
};

// Долговечные ИИ-чаты используют собственные таблицы/очередь и realtime hub. Они не
// наследуют cleanup коротких prompt-jobs, поэтому разговор и ответы переживают reload.
export const aiConversationRepo = new DrizzleAiConversationRepository(db);
export const aiConversationEventHub = new AiConversationEventHub();
export const aiConversationService = new AiConversationService({
  repo: aiConversationRepo,
  projectAccess: { projects: projectRepo, members: projectMemberRepo },
  eventHub: aiConversationEventHub,
  idGen: idGenerator,
  resolvePersonalDispatcher: async () => resolveDefaultAiDispatcherUserId(),
  // Режимы, которые исполняет сервер (подписка ChatGPT): прячутся из очереди диспетчера и не
  // требуют диспетчера при отправке. llmServerPolicy объявлен ниже — замыкание вызывается
  // только на запросах, после старта.
  serverHandledModes: async () =>
    (await llmServerPolicy.handles('ai_conversation')) ? SERVER_AI_CONVERSATION_MODES : [],
});

// Periodic cleanup для ai_prompt_jobs (каждые 60 сек). Лог только когда что-то сделано —
// чтобы не засорять stdout.
export const aiPromptJobCleanup = new AiPromptJobCleanup({ aiPromptJobs: aiPromptJobRepo });
setInterval(
  () => {
    void aiPromptJobCleanup
      .runOnce(new Date())
      .then((r) => {
        if (r.cancelled > 0 || r.deleted > 0) {
          console.log(
            `[ai-prompt-cleanup] cancelled=${r.cancelled} deleted=${r.deleted}`,
          );
        }
      })
      .catch((err) => console.warn('[ai-prompt-cleanup] failed:', err));
  },
  60 * 1000,
).unref();

// Секрет для непрозрачного requestTarget (HMAC). Отдельный env → fallback на vault-ключ.
// ВАЖНО: в prod refuse-to-boot если оба env не заданы — иначе fallback на
// захардкоженый 'dev-repo-access-secret' (виден в исходниках) позволил бы любому
// форджить requestTarget'ы и DDOS'ить notifications.
export const envRepoAccessSecret = process.env['REPO_ACCESS_HMAC_SECRET'] ?? process.env['SECRETS_MASTER_KEY'];
if (!envRepoAccessSecret && process.env['NODE_ENV'] === 'production') {
  throw new Error(
    'REPO_ACCESS_HMAC_SECRET (or SECRETS_MASTER_KEY) must be set in production — refusing to start with the dev fallback.',
  );
}
export const repoAccessSecret = envRepoAccessSecret ?? 'dev-repo-access-secret';

// Рассылка email-оповещений команде по активности проекта (с учётом пер-участниковых
// настроек и источника team/mcp). Используется роутами fire-and-forget.
export const projectNotifier = new ProjectNotificationService({
  members: projectMemberRepo,
  projects: projectRepo,
  tasks: taskRepo,
  email: emailSender,
  appUrl: appBaseUrl,
});

// ===== Telegram multi-user notifications (Phase 1) =====
// Конфиг: см. .env / spec multi-user-telegram-notifications.md. Все поля опциональны —
// без token'а сервис в graceful-режиме: GET /api/me/telegram отвечает connected=false,
// connect-попытки фейлятся при verify (нечем подписывать HMAC), агентский send
// возвращает 'error: no token'. Webhook не регистрируется автоматически.
export const telegramBotToken = process.env['TELEGRAM_BOT_TOKEN'] ?? '';
export const telegramBotUsername = process.env['TELEGRAM_BOT_USERNAME'] ?? null;
export const telegramWebhookSecret = process.env['TELEGRAM_WEBHOOK_SECRET'] ?? null;
export const telegramWebhookUrl = process.env['TELEGRAM_WEBHOOK_URL'] ?? null;
// TELEGRAM_API_BASE_URL — опциональный relay (например, CF-worker), если хостинг не
// маршрутизирует api.telegram.org (типично RU-провайдеры: часть подсетей даёт ETIMEDOUT).
// Без env — прямой канал на api.telegram.org.
export const telegramApiBaseUrl =
  process.env['TELEGRAM_API_BASE_URL'] ?? 'https://api.telegram.org';
// TELEGRAM_HTTP_PROXY — HTTP(S)-proxy URL (стандарт http://user:pass@host:port) для
// всех исходящих к Telegram. Самый простой способ обойти провайдерскую блокировку.
export const telegramHttpProxy = process.env['TELEGRAM_HTTP_PROXY'] || undefined;
// TELEGRAM_PROXY_CONNECT_HOST — IP, к которому прокси открывает туннель вместо api.telegram.org,
// если прокси режет Telegram по имени хоста (наш отвечает 403 с 24.09.2026).
export const telegramProxyConnectHost = process.env['TELEGRAM_PROXY_CONNECT_HOST'] || undefined;

export const telegramClient = new HttpTelegramClient(
  telegramBotToken,
  telegramApiBaseUrl,
  telegramHttpProxy,
  telegramProxyConnectHost,
);
export const groqVoiceTranscriber = new GroqVoiceTranscriber({
  apiKey: process.env['GROQ_API_KEY'] ?? '',
  apiBaseUrl: process.env['GROQ_API_BASE_URL'],
  model: process.env['GROQ_VOICE_MODEL'] ?? 'whisper-large-v3-turbo',
  language: process.env['GROQ_VOICE_LANGUAGE'] ?? 'ru',
  maxBytes: Number(process.env['GROQ_VOICE_MAX_BYTES'] ?? 25 * 1024 * 1024),
  // The production host is outside Groq's direct service region. Reuse the already configured
  // outbound Telegram proxy unless speech has its own route.
  proxyUrl: process.env['GROQ_HTTP_PROXY'] || telegramHttpProxy,
});

// --- LLM: подписка ChatGPT по коду (db/157) ---
// Сервер сам держит токены подписки: короткие AI-задания выполняет напрямую, а codex на
// машине диспетчера ходит через шлюз /api/agent/llm/v1. OpenAI не обслуживает часть регионов,
// поэтому исходящие к OpenAI идут через OPENAI_HTTP_PROXY, а без него — через тот же прокси,
// что у Telegram (как у Groq выше). LLM_TOKEN_KEY шифрует токены в БД.
export const llmProxyUrl = process.env['OPENAI_HTTP_PROXY'] || telegramHttpProxy;
export const llmTokenCipher = new TokenCipher(process.env['LLM_TOKEN_KEY']);
if (!llmTokenCipher.encrypting) {
  console.warn('[llm] LLM_TOKEN_KEY не задан — токены подписки хранятся в БД без шифрования');
}
export const llmConnectionRepo = new DrizzleLlmConnectionRepository(db, llmTokenCipher);
export const llmDeviceLoginRepo = new DrizzleLlmDeviceLoginRepository(db);
export const llmSettingsService = new LlmSettingsService({ settings: new DrizzleLlmSettingsRepository(db) });
export const llmAuthClient = new ChatGptDeviceAuthClient({
  issuer: process.env['CHATGPT_AUTH_ISSUER'],
  proxyUrl: llmProxyUrl,
});
export const llmTransport = new ChatGptCodexTransport({
  baseUrl: process.env['CHATGPT_CODEX_BASE_URL'],
  proxyUrl: llmProxyUrl,
});
export const llmAccessService = new LlmAccessService({ connections: llmConnectionRepo, authClient: llmAuthClient });
export const llmRouter = new LlmRouter({ connections: llmConnectionRepo, provider: 'chatgpt' });
export const llmConnectionService = new LlmConnectionService({
  provider: 'chatgpt',
  connections: llmConnectionRepo,
  deviceLogins: llmDeviceLoginRepo,
  authClient: llmAuthClient,
  access: llmAccessService,
  transport: llmTransport,
  settings: llmSettingsService,
});
export const llmGateway = new LlmGateway({
  router: llmRouter,
  access: llmAccessService,
  transport: llmTransport,
  connections: llmConnectionRepo,
  onToolCallBlocked: (event) =>
    console.warn(
      `[llm-gateway] вызов модели заблокирован: ${event.violation} (workspace=${event.workspaceRoot ?? '—'}, user=${event.billedUserId ?? '—'})`,
    ),
});
export const llmTextGenerator = new LlmTextGenerator({
  router: llmRouter,
  access: llmAccessService,
  transport: llmTransport,
  settings: llmSettingsService,
  connections: llmConnectionRepo,
});
// Разбор задач (compose, «Улучшить»): подписка ChatGPT в лимите или не подключена — запасная
// модель Groq (ключ тот же, что у расшифровки голоса), чтобы бот не ставил задачи без разбора.
export const groqTextGenerator = new GroqTextGenerator({
  apiKey: process.env['GROQ_API_KEY'] ?? '',
  apiBaseUrl: process.env['GROQ_API_BASE_URL'],
  model: process.env['GROQ_TEXT_MODEL'],
  proxyUrl: process.env['GROQ_HTTP_PROXY'] || process.env['TELEGRAM_HTTP_PROXY'],
});
export const aiPromptLlm = groqTextGenerator.enabled
  ? new FallbackLlmTextGenerator({
      primary: llmTextGenerator,
      fallback: groqTextGenerator,
      log: (message) => console.warn(message),
    })
  : llmTextGenerator;
// Короткие задания, которые админ перевёл на сервер (llm_settings.server_queues), сервер
// забирает сам; при недоступной подписке они завершаются ошибкой, а не уходят диспетчеру.
export const llmServerPolicy = new ServerExecutionPolicy({ settings: llmSettingsService });
export const llmQueueAdapters: ServerQueueAdapter[] = [];
export const llmQueueRunner = new ServerQueueRunner({
  policy: llmServerPolicy,
  adapters: llmQueueAdapters,
  concurrencyPerQueue: Math.max(1, Number(process.env['LLM_SERVER_CONCURRENCY'] ?? 3) || 3),
  log: (message, error) => console.warn(message, error instanceof Error ? error.message : error ?? ''),
});
export const stopLlmQueueRunner = llmQueueRunner.start(1_500);
export const serverHandlesAiPromptMode = async (mode: (typeof SERVER_AI_PROMPT_MODES)[number]): Promise<boolean> =>
  SERVER_AI_PROMPT_MODES.includes(mode) && (await llmServerPolicy.handles('ai_prompt'));
export const telegramOutboundRepo = new DrizzleTelegramOutboundRepository(db);
export const telegramRalphQuestionRepo = new DrizzleTelegramRalphQuestionRepository(db);

export const connectTelegramAccount = new ConnectTelegramAccount({
  users: userRepo,
  botToken: telegramBotToken,
  maxAuthAgeSeconds: 86_400,
});
export const getTelegramStatus = new GetTelegramStatus({
  users: userRepo,
  botUsername: telegramBotUsername,
  // bot_id = часть токена до «:» (публичная). Нужен фронту для кастомной login-кнопки.
  botId: telegramBotToken ? (telegramBotToken.split(':')[0] ?? null) : null,
});
export const pairTelegramAccount = new PairTelegramAccount({
  repository: new DrizzleTelegramPairingRepository(db),
  botUsername: telegramBotUsername,
  enabled: Boolean(telegramBotToken),
});
// Маппинг agent-kind → user pref-toggle. Неизвестные kinds шлются без pref-чека.
// v2: добавлены ralph_answer_accepted/comment_on_my_task/task_blocked + task_done
// перемаплен на statusChange (а не taskDone) по spec multi-user-telegram-...-v2-delta.
export const TG_KIND_TO_PREF = {
  worker_started: 'statusChange',
  worker_finished: 'statusChange',
  worker_question: 'ralphQuestion',
  task_changed: 'statusChange',
  team_task_changed: 'teamStatusChange',
  comment: 'commentOnMyTask',
  comment_on_my_task: 'commentOnMyTask',
  mention: 'mention',
  status_change: 'statusChange',
  task_done: 'statusChange',
  task_blocked: 'statusChange',
  ralph_question: 'ralphQuestion',
  ralph_question_reminder: 'ralphQuestion',
  ralph_answer: 'ralphAnswer',
  ralph_answer_accepted: 'ralphAnswer',
  server_alert: 'serverAlert',
  // Командная копия события руководителю (team_* — см. teamKind в
  // BroadcastTelegramNotificationByTask). Один pref-ключ на все командные kinds:
  // руководитель либо следит за работой команды, либо нет.
  team_status_change: 'teamStatusChange',
  team_task_done: 'teamStatusChange',
  team_task_blocked: 'teamStatusChange',
  team_ralph_question: 'teamStatusChange',
} as const;
// Маппинг task-сообщений бота → задача (db/049). Общий экземпляр: сендеру нужен для
// reply→комментарий на задачных уведомлениях, конструктору/вебхуку — для тех же reply'ев.
export const telegramTaskMessageRepo = new DrizzleTelegramTaskMessageRepository(db);
// Задачи сообщений бота со списком (db/160): reply на сводку → комментарий к задаче.
export const telegramMessageTaskRepo = new DrizzleTelegramMessageTaskRepository(db);
// Хвост старше 30 дней: на месячной давности сводку уже не комментируют.
setInterval(() => {
  void telegramMessageTaskRepo
    .deleteOlderThan(new Date(Date.now() - 30 * 24 * 3600 * 1000))
    .catch((e) => console.warn('[telegram-message-tasks] cleanup failed', e));
}, 6 * 3600 * 1000).unref();
// Привязка групповых чатов к владельцу (db/099) — для гибрид-маршрутизации задач из групп.
export const telegramGroupOwnerRepo = new DrizzleTelegramGroupOwnerRepository(db);
// Рабочие Telegram-группы пространства (db/181): подключение по deep link, ручное добавление,
// «чья это группа» для бота.
export const telegramWorkGroupRepo = new DrizzleTelegramWorkGroupRepository(db);
// Участники рабочих групп (db/191): снимок админов, chat_member, авторы сообщений; связанные с
// PF молча добавляются в пространство редактором.
export const telegramGroupMembers = new SyncTelegramGroupMembers({
  repo: new DrizzleTelegramGroupMemberRepository(db),
  groups: telegramWorkGroupRepo,
  workspaces: workspaceRepo,
  users: userRepo,
  notifications: notificationRepo,
  telegram: telegramClient,
  botUsername: telegramBotUsername,
  idGen: idGenerator,
  now,
});
export const telegramWorkGroups: ManageTelegramWorkGroups = new ManageTelegramWorkGroups({
  repo: telegramWorkGroupRepo,
  workspaces: workspaceRepo,
  users: userRepo,
  projects: projectRepo,
  telegram: telegramClient,
  botUsername: telegramBotUsername,
  randomToken: () => randomBytes(32).toString('base64url'),
  now,
  // Группу отключили — закрыть ждущие подключения людей и отозвать их приглашения.
  onRemoved: (workspaceId: string, chatId: number): Promise<void> =>
    requireLate('telegramGroupOnboarding').cancelForGroup(workspaceId, chatId),
  onActivated: async (chatId: number): Promise<void> => {
    await telegramGroupMembers.snapshotAdmins(chatId);
  },
});
export const sendAgentTelegramNotification = new SendAgentTelegramNotification({
  users: userRepo,
  client: telegramClient,
  outbound: telegramOutboundRepo,
  ralphQuestionMessages: telegramRalphQuestionRepo,
  taskMessages: telegramTaskMessageRepo,
  tasks: taskRepo,
  approvalSummaries: new DrizzleApprovalSummaryRepository(db),
  idGen: idGenerator,
  kindToPref: TG_KIND_TO_PREF,
});
const workerMilestoneOutbox = new MysqlWorkerMilestoneOutbox(pool);
workerTaskNotifications = new WorkerTaskNotifications({ tasks: taskRepo, projects: projectRepo, members: projectMemberRepo, users: userRepo, send: sendAgentTelegramNotification, outbox: workerMilestoneOutbox, completions: new MysqlTelegramWorkerResultOutbox(pool), comments: taskCommentRepo, appUrl: appBaseUrl });
setInterval(() => { void workerTaskNotifications.drain().catch(error => console.warn('[worker-lifecycle] drain failed', error)); }, 5000).unref();
setInterval(() => { void workerMilestoneOutbox.prune().catch(error => console.warn('[worker-lifecycle] cleanup failed', error)); }, 3600_000).unref();
taskChangeNotifications = new DispatchTaskChangeNotifications({
  projects: projectRepo, members: projectMemberRepo, users: userRepo,
  notifications: notificationRepo, email: emailSender, telegram: sendAgentTelegramNotification,
  appUrl: appBaseUrl, idGen: idGenerator,
});
recurringTasks = new SpawnNextRecurringTask({
  ledger: taskRepo,
  createTask: new CreateTask({
    resolveOrigin: resolveTaskOrigin,
    approval: taskApprovalService,
    workerPolicy,
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    idGen: idGenerator,
    activityRecorder,
  }),
  idGen: idGenerator,
  onCreated: (task) => notifyTaskChanged(task.projectId, [task.assignee.userId]),
});


export const deliverWorkspaceInvites = new DeliverWorkspaceInvites({
  invites: workspaceInviteRepo, workspaces: workspaceRepo, users: userRepo,
  notifications: notificationRepo, email: emailSender, emailConfigured: Boolean(process.env['SMTP_HOST']),
  telegram: sendAgentTelegramNotification, appUrl: appBaseUrl, now,
});
setInterval(deliverWorkspaceInvites.wake, 15_000).unref();
// Приглашение в пространство: по почте и пакетом «из соседних» — один и тот же use-case.
export const createWorkspaceInvite = new CreateWorkspaceInvite({
  workspaces: workspaceRepo, projectAccess: workspaceProjectAccessRepo,
  invites: workspaceInviteRepo, users: userRepo, onQueued: deliverWorkspaceInvites.wake, mayEmailInvite,
  idGen: idGenerator, randomToken: () => randomBytes(32).toString('hex'), now,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
});
export const workspaceNeighborsRepo = new DrizzleWorkspaceNeighborsRepository(db);
