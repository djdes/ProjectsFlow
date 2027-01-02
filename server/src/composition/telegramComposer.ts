// Telegram-конструктор задач, предложения закрыть задачу, рабочие группы.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { dispatchSignals } from './dispatchSignals.js';
import { AcceptAndMergeTaskPr } from '../application/approval-summary/AcceptAndMergeTaskPr.js';
import { BroadcastTelegramNotificationByTask } from '../application/telegram/BroadcastTelegramNotificationByTask.js';
import { CompleteAiPromptJob } from '../application/ai-prompt/CompleteAiPromptJob.js';
import { ConfirmCloseProposal } from '../application/close-proposal/ConfirmCloseProposal.js';
import { CreateCloseProposals } from '../application/close-proposal/CreateCloseProposals.js';
import { CreateTask } from '../application/task/CreateTask.js';
import { DeleteTask } from '../application/task/DeleteTask.js';
import { DismissCloseProposal } from '../application/close-proposal/DismissCloseProposal.js';
import { DrizzleApprovalSummaryRepository } from '../infrastructure/repositories/DrizzleApprovalSummaryRepository.js';
import { DrizzleCloseProposalRepository } from '../infrastructure/repositories/DrizzleCloseProposalRepository.js';
import { DrizzleTelegramChatWorkspaceRepository } from '../infrastructure/repositories/DrizzleTelegramChatWorkspaceRepository.js';
import { DrizzleTelegramGroupOnboardingRepository } from '../infrastructure/repositories/DrizzleTelegramGroupOnboardingRepository.js';
import { DrizzleTelegramTaskDraftRepository } from '../infrastructure/repositories/DrizzleTelegramTaskDraftRepository.js';
import { EnqueueAiPromptJob } from '../application/ai-prompt/EnqueueAiPromptJob.js';
import { GetAiPromptKbBundle } from '../application/ai-prompt/GetAiPromptKbBundle.js';
import { GetKbDocument } from '../application/kb/GetKbDocument.js';
import { GetOrCreateInbox } from '../application/project/GetOrCreateInbox.js';
import { HandleTelegramWebhook } from '../application/telegram/HandleTelegramWebhook.js';
import { LinkCommit } from '../application/task/LinkCommit.js';
import { ListKbDocuments } from '../application/kb/ListKbDocuments.js';
import { MoveTask } from '../application/task/MoveTask.js';
import { MysqlTelegramTaskOriginRepository } from '../infrastructure/repositories/MysqlTelegramTaskOriginRepository.js';
import { MysqlTelegramWorkerResultOutbox } from '../infrastructure/repositories/MysqlTelegramWorkerResultOutbox.js';
import { NotifyIncidentGroup } from '../application/telegram/NotifyIncidentGroup.js';
import { ReportTelegramWorkerResult } from '../application/telegram/ReportTelegramWorkerResult.js';
import { ResolveWorkerResultDestination } from '../application/telegram/ResolveWorkerResultDestination.js';
import { RunAiConversationRunWithLlm } from '../application/ai-conversation/RunAiConversationRunWithLlm.js';
import { RunAiPromptJobWithLlm } from '../application/ai-prompt/RunAiPromptJobWithLlm.js';
import { TelegramComposerService } from '../application/telegram/composer/TelegramComposerService.js';
import { TelegramGroupOnboarding } from '../application/telegram/TelegramGroupOnboarding.js';
import { TelegramPoller } from '../application/telegram/TelegramPoller.js';
import { UpdateTask } from '../application/task/UpdateTask.js';
import { UploadTaskAttachment } from '../application/task/UploadTaskAttachment.js';
import { WaitForAiPromptJob } from '../application/ai-prompt/WaitForAiPromptJob.js';
import { aiConversationServerQueue } from '../application/ai-conversation/aiConversationServerQueue.js';
import { aiPromptServerQueue } from '../application/ai-prompt/aiPromptServerQueue.js';
import { configureAdminBypass } from '../application/project/projectAccess.js';
import { db, pool } from '../infrastructure/db/index.js';
import { idGenerator, shortIdGenerator } from '../infrastructure/id/idGenerator.js';
import { randomBytes } from 'node:crypto';
import { requestScopedAdminCheck } from '../infrastructure/request/RequestMemo.js';
import { late, requireLate } from './late.js';
import { now, projectMemberRepo, projectRepo, requestMemo, resolveActiveWorkspace, resolveWorkspaceId, taskVisibility, userRepo, workerPolicy, workspaceInviteRepo, workspaceRepo } from './core.js';
import { activityRecorder, dispatchWebhook, notificationRepo, notifyCommentAdded, notifyStatusChanged, notifyTaskChanged, workflowEffects } from './notifications.js';
import { MAX_ATTACHMENT_BYTES, advanceUnblockedDependents, agentRateLimiter, aiConversationRepo, aiConversationService, aiPromptJobRepo, aiPromptLlm, appBaseUrl, attachmentStorage, automationRepo, digestSettingsRepo, gitTokenDelegationRepo, githubApi, githubTokenRepo, groqVoiceTranscriber, kbStore, llmQueueAdapters, llmTextGenerator, pairTelegramAccount, repoAccessSecret, resolveDefaultAiDispatcherUserId, resolveTaskOrigin, sendAgentTelegramNotification, workerTaskNotifications, serverHandlesAiPromptMode, taskApprovalService, taskAttachmentRepo, taskCommentRepo, taskCommitRepo, taskRepo, taskVersionRecorder, telegramBotUsername, telegramClient, telegramGroupMembers, telegramGroupOwnerRepo, telegramMessageTaskRepo, telegramRalphQuestionRepo, telegramTaskMessageRepo, telegramWorkGroups, workspaceAssigneeDigestRepo } from './taskServices.js';
import { createTaskCommentUseCase, dispatchCommentNotifications, maybeReopenForClarification } from './messaging.js';

// --- Telegram-конструктор задач (+проект текст @ответственный) ---
// Свои репо для черновиков конструктора (db/048) и маппинга task-сообщений (db/049).
export const telegramTaskDraftRepo = new DrizzleTelegramTaskDraftRepository(db);
export const telegramTaskOriginRepo = new MysqlTelegramTaskOriginRepository(pool);
export const reportTelegramWorkerResult = new ReportTelegramWorkerResult({
  origins: telegramTaskOriginRepo,
  outbox: new MysqlTelegramWorkerResultOutbox(pool),
  destinations: new ResolveWorkerResultDestination({
    origins: telegramTaskOriginRepo, projects: projectRepo, settings: digestSettingsRepo,
    workspaceSettings: workspaceAssigneeDigestRepo, automation: automationRepo,
  }),
  tasks: taskRepo,
  commits: taskCommitRepo,
  comments: taskCommentRepo,
  projects: projectRepo,
  members: projectMemberRepo,
  client: telegramClient,
  users: userRepo,
  incidentChats: {
    isIncident: async (chatId) => (await telegramWorkGroups.resolveChat(chatId))?.mode === 'incident',
    isMixed: async (chatId) => (await telegramWorkGroups.resolveChat(chatId))?.mode === 'mixed',
  },
  now,
  idGen: idGenerator,
});
// Durable retries and reconciliation also recover completions missed during a deploy.
// Startup runs full reconciliation; the 15s timer polls due outbox rows and only
// runs listRecoverable reconciliation every 5 minutes (see ReportTelegramWorkerResult).
reportTelegramWorkerResult.wake();
export const notifyIncidentGroup = new NotifyIncidentGroup({
  tasks: taskRepo,
  projects: projectRepo,
  members: projectMemberRepo,
  client: telegramClient,
  // Смешанная группа (db/193) — тоже: в группу пишем только по подписанному источнику задачи воркеру.
  incidentChats: {
    isIncident: async (chatId) => {
      const mode = (await telegramWorkGroups.resolveChat(chatId))?.mode;
      return mode === 'incident' || mode === 'mixed';
    },
  },
  ralphQuestionMessages: telegramRalphQuestionRepo,
});
export const telegramWorkerResultTimer = setInterval(reportTelegramWorkerResult.wake, 15_000).unref();
// Пространства пользователя для выбора, куда бот кладёт задачи без проекта (db/164).
export const listWorkspaceOptionsForUser = async (userId: string) =>
  (await workspaceRepo.listForUser(userId)).map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    icon: workspace.icon,
    kind: workspace.kind,
  }));
export const isWorkspaceMember = async (userId: string, workspaceId: string): Promise<boolean> =>
  (await workspaceRepo.getMembership(workspaceId, userId)) !== null;
// Конструктору нужны те же use-case'ы что и HTTP/agent-роутерам; они собираются инлайн
// внутри createApp(), а здесь нам нужны собственные экземпляры (use-case'ы stateless —
// дубль безопасен). Делим только репозитории.
// AI-перефраз сообщений бота в задачи (простой/быстрый compose pass-1). Те же use-case'ы
// переиспользуются HTTP-роутами ниже (см. createApp). Best-effort — если AI недоступен,
// конструктор откатывается на ручной флоу.
export const enqueueAiPromptJob = new EnqueueAiPromptJob({
  onQueued: dispatcher => dispatchSignals.notify(dispatcher, 'queue'),
  resolveActiveWorkspace,
  listWorkspacesForUser: listWorkspaceOptionsForUser,
  projects: projectRepo,
  members: projectMemberRepo,
  aiPromptJobs: aiPromptJobRepo,
  listKbDocuments: new ListKbDocuments({ projects: projectRepo, members: projectMemberRepo, kb: kbStore }),
  getKbDocument: new GetKbDocument({ projects: projectRepo, members: projectMemberRepo, kb: kbStore }),
  tasks: taskRepo,
  rateLimiter: agentRateLimiter,
  resolveDefaultDispatcherUserId: resolveDefaultAiDispatcherUserId,
  serverHandlesMode: serverHandlesAiPromptMode,
});
llmQueueAdapters.push(
  aiPromptServerQueue({
    aiPromptJobs: aiPromptJobRepo,
    run: new RunAiPromptJobWithLlm({
      complete: new CompleteAiPromptJob({ aiPromptJobs: aiPromptJobRepo }),
      llm: aiPromptLlm,
      // KB читается от имени создателя job'а, как у диспетчера (GetAiPromptKbBundle).
      loadKbBundles: (job, projectIds) =>
        new GetAiPromptKbBundle({
          aiPromptJobs: aiPromptJobRepo,
          projects: projectRepo,
          members: projectMemberRepo,
          listKbDocuments: new ListKbDocuments({ projects: projectRepo, members: projectMemberRepo, kb: kbStore }),
          getKbDocument: new GetKbDocument({ projects: projectRepo, members: projectMemberRepo, kb: kbStore }),
        })
          .execute({ userId: job.dispatcherUserId, jobId: job.id, projectIds })
          .then((r) => r.bundles),
    }),
  }),
);
llmQueueAdapters.push(
  aiConversationServerQueue({
    runs: aiConversationRepo,
    conversations: aiConversationService,
    run: new RunAiConversationRunWithLlm({ conversations: aiConversationService, llm: llmTextGenerator }),
  }),
);
export const waitForAiPromptJob = new WaitForAiPromptJob({
  aiPromptJobs: aiPromptJobRepo,
  isAdmin: async (userId) => (await userRepo.getById(userId))?.isAdmin ?? false,
});
export const telegramComposer = new TelegramComposerService({
  workerPolicy,
  groupProjects: telegramWorkGroups,
  groupOrigins: taskRepo,
  taskOrigins: telegramTaskOriginRepo,
  drafts: telegramTaskDraftRepo,
  taskMessages: telegramTaskMessageRepo,
  members: projectMemberRepo,
  projects: projectRepo,
  users: userRepo,
  createTaskComment: createTaskCommentUseCase,
  tasks: taskRepo,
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
  getOrCreateInbox: new GetOrCreateInbox({
    repo: projectRepo,
    members: projectMemberRepo,
    idGen: idGenerator,
    resolveWorkspaceId,
    isWorkspaceMember,
  }),
  workspaces: {
    listForUser: listWorkspaceOptionsForUser,
    isMember: (workspaceId, userId) => isWorkspaceMember(userId, workspaceId),
    chats: new DrizzleTelegramChatWorkspaceRepository(db),
  },
  // Делегированная из Telegram задача — во «Входящие» ответственного там, где он работает
  // (его текущее пространство), если отправитель тоже в нём состоит. Запасной путь, когда
  // пространство черновика не решено (см. resolveDraftWorkspace).
  resolveDelegatedInboxWorkspace: async (ownerUserId, actorUserId) => {
    const workspaceId = await workspaceRepo.getCurrentWorkspaceId(ownerUserId);
    if (!workspaceId) return null;
    return (await workspaceRepo.getMembership(workspaceId, actorUserId)) ? workspaceId : null;
  },
  sendNotification: sendAgentTelegramNotification,
  client: telegramClient,
  idGen: idGenerator,
  shortIdGen: shortIdGenerator,
  appUrl: appBaseUrl,
  llm: aiPromptLlm,
  enqueueAiPromptJob,
  waitForAiPromptJob,
  uploadAttachment: new UploadTaskAttachment({
    approval: taskApprovalService,
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    attachments: taskAttachmentRepo,
    storage: attachmentStorage,
    idGen: idGenerator,
    maxBytes: MAX_ATTACHMENT_BYTES,
    versions: taskVersionRecorder,
  }),
  updateTask: new UpdateTask({
    approval: taskApprovalService,
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    activity: activityRecorder,
  }),
  moveTask: new MoveTask({
    projects: projectRepo, members: projectMemberRepo, tasks: taskRepo,
    approval: taskApprovalService, workerPolicy, activityRecorder,
    advanceUnblockedDependents,
  }),
});
export let telegramDraftAutoCreateRunning = false;
export const runTelegramDraftAutoCreate = (): void => {
  if (telegramDraftAutoCreateRunning) return;
  telegramDraftAutoCreateRunning = true;
  void telegramComposer
    .processDueAutoCreate()
    .then((count) => {
      if (count > 0) console.log(`[tg-draft-auto-create] processed=${count}`);
    })
    .catch((err) => console.warn('[tg-draft-auto-create] failed:', err))
    .finally(() => {
      telegramDraftAutoCreateRunning = false;
    });
};
// Первый проход подхватывает просроченные черновики сразу после рестарта, затем — каждые 15с.
runTelegramDraftAutoCreate();
export const telegramDraftAutoCreateTimer = setInterval(runTelegramDraftAutoCreate, 15_000).unref();
// v2: адресная отправка по taskId — грузит задачу и шлёт её ответственному через
// sendAgentTelegramNotification (там уже все gates — link/started/prefs/dedup/audit).
export const broadcastTelegramByTask = new BroadcastTelegramNotificationByTask({
  workerResults: reportTelegramWorkerResult,
  workerLifecycle: workerTaskNotifications,
  tasks: taskRepo,
  send: sendAgentTelegramNotification,
  members: projectMemberRepo,
});
// Подключаем боевые эффекты действий workflow (см. холдер выше, у RunWorkflow). Telegram —
// адресно ответственному по задаче события; исходящий вебхук — фан-аут события среза 6.
// Оба эффекта best-effort: их ошибки локализованы внутри движка и не роняют исходную операцию.
workflowEffects.sendTelegram = async (_projectId, message, taskId) => {
  if (!taskId) return; // без задачи адресата нет — правило-триггер без задачи Telegram не шлёт
  await broadcastTelegramByTask.execute({
    taskId,
    text: message,
    kind: 'workflow',
    respectPrefs: true,
  });
};
workflowEffects.triggerWebhook = async (projectId, event) => {
  await dispatchWebhook.dispatch(projectId, event, { source: 'workflow' });
};
// Собирается после composer + dispatchCommentNotifications — зависит от обоих.
// --- Предложения закрыть задачу (db/101, EOD Фаза 1) ---
export const closeProposalRepo = new DrizzleCloseProposalRepository(db);
export const createCloseProposals = new CreateCloseProposals({
  visibility: taskVisibility,
  closeProposals: closeProposalRepo,
  createComment: createTaskCommentUseCase,
  notifications: notificationRepo,
  members: projectMemberRepo,
  projects: projectRepo,
  tasks: taskRepo,
  tgSend: sendAgentTelegramNotification,
  telegram: telegramClient,
  workspaceDigestSettings: workspaceAssigneeDigestRepo,
  idGen: idGenerator,
  appUrl: appBaseUrl,
});
export const confirmCloseProposal = new ConfirmCloseProposal({
  closeProposals: closeProposalRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  projects: projectRepo,
  approval: taskApprovalService,
  linkCommit: new LinkCommit({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    taskCommits: taskCommitRepo,
    tokens: githubTokenRepo,
    api: githubApi,
    delegations: gitTokenDelegationRepo,
    users: userRepo,
    versions: taskVersionRecorder,
  }),
});
export const dismissCloseProposal = new DismissCloseProposal({
  closeProposals: closeProposalRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
});

// Подключение людей из рабочих Telegram-групп (db/181): инструкция в группе, персональное
// приглашение в личке бота, после вступления — задача из запомненного текста.
export const telegramGroupOnboarding: TelegramGroupOnboarding = new TelegramGroupOnboarding({
  repo: new DrizzleTelegramGroupOnboardingRepository(db),
  users: userRepo,
  workspaces: workspaceRepo,
  invites: workspaceInviteRepo,
  workGroups: telegramWorkGroups,
  // Telegram привязывает сам владелец аккаунта обычной ссылкой подключения — не при
  // принятии приглашения (ссылку-приглашение мог открыть кто угодно).
  pairing: pairTelegramAccount,
  client: telegramClient,
  appUrl: appBaseUrl,
  botUsername: telegramBotUsername,
  shortIdGen: shortIdGenerator,
  idGen: idGenerator,
  randomToken: () => randomBytes(32).toString('hex'),
  now,
  // Не ждём перефраз: принятие приглашения (HTTP) и кнопки бота отвечают сразу.
  startTask: async (input) => {
    void telegramComposer
      .startFromMessage(
        input.tgUserId,
        input.chatId,
        input.text,
        {
          ownerUserId: await telegramGroupOwnerRepo.getOwnerUserId(input.chatId).catch(() => null),
          senderName: input.senderName,
          groupTitle: input.groupTitle,
        },
        [],
        { sourceKey: input.sourceKey, background: true },
      )
      .catch((err) => console.warn('[tg-onboarding] pending task failed:', err));
  },
});
late.telegramGroupOnboarding = telegramGroupOnboarding;

export const handleTelegramWebhook = new HandleTelegramWebhook({
  pairing: pairTelegramAccount,
  users: userRepo,
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  attachments: taskAttachmentRepo,
  attachmentStorage,
  client: telegramClient,
  appUrl: appBaseUrl,
  signingSecret: repoAccessSecret,
  botUsername: telegramBotUsername,
  ralphQuestionMessages: telegramRalphQuestionRepo,
  taskMessages: telegramTaskMessageRepo,
  messageTasks: telegramMessageTaskRepo,
  groupOwners: telegramGroupOwnerRepo,
  drafts: telegramTaskDraftRepo,
  workGroups: telegramWorkGroups,
  groupMembers: telegramGroupMembers,
  onboarding: telegramGroupOnboarding,
  isWorkspaceMember: (workspaceId, userId) => isWorkspaceMember(userId, workspaceId),
  createComment: createTaskCommentUseCase,
  deleteTask: new DeleteTask({
    projects: projectRepo, members: projectMemberRepo, tasks: taskRepo,
    comments: taskCommentRepo, activityRecorder,
  }),
  sendPersonalDigestPage: async (workspaceId, userId, chatId, messageId) => {
    const remaining = await telegramMessageTaskRepo.listByMessage(chatId, messageId);
    return requireLate('sendWorkspacePersonalDigest').execute(workspaceId, {
      force: true, onlyUserId: userId, taskIds: remaining.map((task) => task.taskId),
    });
  },
  // Инлайн «Завершить/Отменить» на задачных уведомлениях (nd:/nu: callback).
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
    advanceUnblockedDependents,
  }),
  // Инлайн «Принять и смержить PR» на задачах на утверждении (am: callback, db/201).
  acceptAndMergeTaskPr: new AcceptAndMergeTaskPr({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    approval: taskApprovalService,
    summaries: new DrizzleApprovalSummaryRepository(db),
    comments: taskCommentRepo,
    taskCommits: taskCommitRepo,
    tokens: githubTokenRepo,
    delegations: gitTokenDelegationRepo,
    users: userRepo,
    githubApi,
    moveTask: new MoveTask({
      projects: projectRepo,
      approval: taskApprovalService,
      workerPolicy,
      members: projectMemberRepo,
      tasks: taskRepo,
      activityRecorder,
    }),
    createComment: createTaskCommentUseCase,
  }),
  // Инлайн «✅ Закрыть» / «✕ Не она» на предложениях закрыть (pd:/px:, db/101).
  confirmCloseProposal,
  dismissCloseProposal,
  dispatchCommentNotifications,
  composer: telegramComposer,
  voiceTranscriber: groqVoiceTranscriber,
  maybeReopenForClarification,
  notifyTaskChanged,
  notifyCommentAdded,
  notifyStatusChanged,
});
// Polling-fallback: для хостингов где inbound от Telegram блокируется (типично RU).
// Сам long-poll'ит getUpdates через тот же proxy.
export const telegramPoller = new TelegramPoller({
  client: telegramClient,
  handler: handleTelegramWebhook,
});

// Admin-bypass: системный админ (users.is_admin) получает доступ ко всем проектам
// через requireProjectAccess. The flag is read once per request (lists check it for every
// task) and never cached across requests, so revoking admin rights applies to the next request.
configureAdminBypass(requestScopedAdminCheck(requestMemo, userRepo));

