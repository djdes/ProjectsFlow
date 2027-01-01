// Зависимости HTTP-слоя для createApp (см. index.ts): agent, github.
import { dispatchSignals } from '../dispatchSignals.js';
import type { AppDeps } from '../../presentation/http.js';
import { AckRalphCancel } from '../../application/task/AckRalphCancel.js';
import { ApproveAgentDeviceCode } from '../../application/agent/ApproveAgentDeviceCode.js';
import { AuthenticateAgentToken } from '../../application/agent/AuthenticateAgentToken.js';
import { CheckDispatchAllowed } from '../../application/usage/CheckDispatchAllowed.js';
import { CheckRepoUsage } from '../../application/agent/CheckRepoUsage.js';
import { ClaimAiPromptJob } from '../../application/ai-prompt/ClaimAiPromptJob.js';
import { CompleteAiPromptJob } from '../../application/ai-prompt/CompleteAiPromptJob.js';
import { CreateAgentCredential } from '../../application/agent/CreateAgentCredential.js';
import { CreateAgentToken } from '../../application/agent/CreateAgentToken.js';
import { CreateProject } from '../../application/project/CreateProject.js';
import { CreateProjectWithGit } from '../../application/project/CreateProjectWithGit.js';
import { CreateTask } from '../../application/task/CreateTask.js';
import { DeleteKbDocument } from '../../application/kb/DeleteKbDocument.js';
import { DeleteProject } from '../../application/project/DeleteProject.js';
import { DeleteTask } from '../../application/task/DeleteTask.js';
import { DisconnectGithub } from '../../application/github/DisconnectGithub.js';
import { GetAgentCredential } from '../../application/agent/GetAgentCredential.js';
import { GetAgentDeviceCodeInfo } from '../../application/agent/GetAgentDeviceCodeInfo.js';
import { GetAgentTask } from '../../application/agent/GetAgentTask.js';
import { GetAiPromptKbBundle } from '../../application/ai-prompt/GetAiPromptKbBundle.js';
import { GetAutomationConfig } from '../../application/automation/GetAutomationConfig.js';
import { GetAutomationForDispatcher } from '../../application/automation/GetAutomationForDispatcher.js';
import { GetDelegatedGitToken } from '../../application/project/GetDelegatedGitToken.js';
import { GetKbDocument } from '../../application/kb/GetKbDocument.js';
import { GetMyAccount } from '../../application/agent/GetMyAccount.js';
import { GetProject } from '../../application/project/GetProject.js';
import { GetProjectFinance } from '../../application/finance/GetProjectFinance.js';
import { InitLocalKb } from '../../application/kb/InitLocalKb.js';
import { IssueProjectWorkerCapability } from '../../application/agent/IssueProjectWorkerCapability.js';
import { LinkCommit } from '../../application/task/LinkCommit.js';
import { ListAgentTokens } from '../../application/agent/ListAgentTokens.js';
import { ListKbDocuments } from '../../application/kb/ListKbDocuments.js';
import { ListMyDispatchedProjects } from '../../application/agent/ListMyDispatchedProjects.js';
import { GetDispatchChanges } from '../../application/agent/GetDispatchChanges.js';
import { DrizzleDispatchChangeReader } from '../../infrastructure/repositories/DrizzleDispatchChangeReader.js';
import { GithubDispatchChanges } from '../../infrastructure/kb/GithubDispatchChanges.js';
import { db } from '../../infrastructure/db/index.js';
import { GetDispatchedProjectsSignature } from '../../application/agent/GetDispatchedProjectsSignature.js';
import { ListPendingAiPromptJobs } from '../../application/ai-prompt/ListPendingAiPromptJobs.js';
import { ListProjectMembers } from '../../application/project/ListProjectMembers.js';
import { ListProjects } from '../../application/project/ListProjects.js';
import { ListTaskCommentsForAgent } from '../../application/task/ListTaskCommentsForAgent.js';
import { ListTaskCommits } from '../../application/task/ListTaskCommits.js';
import { ListTasks } from '../../application/task/ListTasks.js';
import { ListUserRepos } from '../../application/github/ListUserRepos.js';
import { ManageProjectFinance } from '../../application/finance/ManageProjectFinance.js';
import { MoveTask } from '../../application/task/MoveTask.js';
import { PollAgentDeviceToken } from '../../application/agent/PollAgentDeviceToken.js';
import { PollDeviceFlow } from '../../application/github/PollDeviceFlow.js';
import { RecordAutomationTask } from '../../application/automation/RecordAutomationTask.js';
import { RequestAgentDeviceCode } from '../../application/agent/RequestAgentDeviceCode.js';
import { RequestRepoAccess } from '../../application/agent/RequestRepoAccess.js';
import { RevokeAgentToken } from '../../application/agent/RevokeAgentToken.js';
import { RevokeProjectWorkerCapability } from '../../application/agent/RevokeProjectWorkerCapability.js';
import { RunCommitSyncNow } from '../../application/commit-sync/RunCommitSyncNow.js';
import { SERVER_AI_PROMPT_MODES } from '../../application/ai-prompt/aiPromptServerQueue.js';
import { SaveAutomationConfig } from '../../application/automation/SaveAutomationConfig.js';
import { SearchTasks } from '../../application/task/SearchTasks.js';
import { SetProjectDispatcher } from '../../application/project/SetProjectDispatcher.js';
import { StartDeviceFlow } from '../../application/github/StartDeviceFlow.js';
import { SyncTaskCommits } from '../../application/task/SyncTaskCommits.js';
import { UpdateProject } from '../../application/project/UpdateProject.js';
import { UpdateTask } from '../../application/task/UpdateTask.js';
import { WriteKbDocument } from '../../application/kb/WriteKbDocument.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { randomBytes } from 'node:crypto';
import { now, projectMemberRepo, projectRepo, resolveActiveWorkspace, resolveWorkspaceId, userRepo, workerPolicy } from '../core.js';
import { activityRecorder, notificationRepo, projectJoinRequestRepo } from '../notifications.js';
import { advanceUnblockedDependents, agentRateLimiter, agentTokenRepo, aiPromptJobRepo, appBaseUrl, attachmentStorage, automationRepo, checkBudget, deviceFlowStore, emailSender, employeeRepo, gitTokenDelegationRepo, githubApi, githubTokenRepo, kbStore, llmServerPolicy, mayUsePlatformDispatcher, projectFinanceRepo, repoAccessSecret, resolveDefaultDispatcher, resolveTaskOrigin, secretsRepo, sendAgentTelegramNotification, taskApprovalService, taskAttachmentRepo, taskBillingAttributionRepo, taskCommentRepo, taskCommitRepo, taskRepo, taskSearchRepo, taskVersionRecorder, visibleTaskIds } from '../taskServices.js';
import { createTaskCommentUseCase, dispatchCommentNotifications } from '../messaging.js';
import { authorizeAgentNotification } from '../../application/telegram/authorizeAgentNotification.js';
import { broadcastTelegramByTask, enqueueAiPromptJob, notifyIncidentGroup, waitForAiPromptJob } from '../telegramComposer.js';
import { agentDeviceCodeStore, agentTokenHasher, evaluateWorkerBudgetGuard } from '../liveAndChat.js';
import { claimMonitoringAnalysisJob, completeMonitoringAnalysisJob, ingestAgentSnapshot, listMonitoredServers, listPendingMonitoringAnalysisJobs } from '../monitoring.js';
import { claimCommitSyncJob, commitSyncJobRepo, completeCommitSyncJob, enqueueCommitSyncJob, listPendingCommitSyncJobs } from '../automationJobs.js';

export const agentHttpDeps: AppDeps['agent'] = {
  dispatchSignals,
  createAgentToken: new CreateAgentToken({
    tokens: agentTokenRepo,
    hasher: agentTokenHasher,
    idGen: idGenerator,
    // 32-byte (256-bit) entropy — крипто-случайный токен hex 64 char'а.
    randomToken: () => randomBytes(32).toString('hex'),
  }),
  listAgentTokens: new ListAgentTokens({ tokens: agentTokenRepo }),
  revokeAgentToken: new RevokeAgentToken({ tokens: agentTokenRepo, projects: projectRepo }),
  authenticateAgentToken: new AuthenticateAgentToken({
    tokens: agentTokenRepo,
    hasher: agentTokenHasher,
    users: userRepo,
  }),
  issueWorkerCapability: new IssueProjectWorkerCapability({
    projects: projectRepo,
    tasks: taskRepo,
    createToken: new CreateAgentToken({
      tokens: agentTokenRepo,
      hasher: agentTokenHasher,
      idGen: idGenerator,
      randomToken: () => randomBytes(32).toString('hex'),
    }),
  }),
  revokeWorkerCapability: new RevokeProjectWorkerCapability({ tokens: agentTokenRepo }),
  getAgentCredential: new GetAgentCredential({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
    secrets: secretsRepo,
  }),
  getAgentTask: new GetAgentTask({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    attachments: taskAttachmentRepo,
    comments: taskCommentRepo,
    storage: attachmentStorage,
  }),
  createAgentCredential: new CreateAgentCredential({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
    secrets: secretsRepo,
  }),
  // Переиспользуем существующие use-cases для agent-эндпоинтов
  listProjects: new ListProjects({ members: projectMemberRepo, resolveActiveWorkspace }),
  createProjectWithGit: new CreateProjectWithGit({
    createProject: new CreateProject({
      repo: projectRepo,
      members: projectMemberRepo,
      idGen: idGenerator,
      resolveWorkspaceId,
      resolveDefaultDispatcher,
      activityRecorder,
      ensureAutomationRow: (id) => automationRepo.ensureDefaultRow(id),
    }),
    updateProject: new UpdateProject({ projects: projectRepo, members: projectMemberRepo, activity: activityRecorder }),
    tokens: githubTokenRepo,
    api: githubApi,
  }),
  updateProject: new UpdateProject({ projects: projectRepo, members: projectMemberRepo, activity: activityRecorder }),
  listUserRepos: new ListUserRepos({ tokens: githubTokenRepo, api: githubApi }),
  listKbDocuments: new ListKbDocuments({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  listTasks: new ListTasks({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    taskCommits: taskCommitRepo,
    attachments: taskAttachmentRepo,
    comments: taskCommentRepo,
  }),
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
  createComment: createTaskCommentUseCase,
  // Чтение комментариев задачи (Ralph F11 polling): фильтры since/limit/marker
  // + ownerDisplayName. Не использует ListTaskComments из tasks-блока (та тянет
  // attachments-батч лишний раз).
  listTaskCommentsForAgent: new ListTaskCommentsForAgent({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    comments: taskCommentRepo,
    users: userRepo,
  }),
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
    advanceUnblockedDependents,
  }),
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
  writeKbDocument: new WriteKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  requestDeviceCode: new RequestAgentDeviceCode({
    store: agentDeviceCodeStore,
    now,
    ttlMs: 10 * 60 * 1000, // 10 min
    intervalSec: 3,
    // verificationBaseUrl: APP_URL (без '/api'), на проде https://projectsflow.ru.
    // Используем env-vars напрямую — конфиг-объект тут не хочется захламлять,
    // и значение нужно один раз на старте.
    verificationBaseUrl:
      process.env['APP_URL'] ?? process.env['PUBLIC_APP_URL'] ?? 'http://localhost:5173',
  }),
  approveDeviceCode: new ApproveAgentDeviceCode({
    store: agentDeviceCodeStore,
    createAgentToken: new CreateAgentToken({
      tokens: agentTokenRepo,
      hasher: agentTokenHasher,
      idGen: idGenerator,
      randomToken: () => randomBytes(32).toString('hex'),
    }),
    now,
  }),
  pollDeviceToken: new PollAgentDeviceToken({ store: agentDeviceCodeStore, now }),
  getDeviceCodeInfo: new GetAgentDeviceCodeInfo({ store: agentDeviceCodeStore, now }),
  // AI prompt-improvement (см. spec 2026-05-28-ai-prompt-improvement-design.md)
  enqueueAiPromptJob,
  waitForAiPromptJob,
  listPendingAiPromptJobs: new ListPendingAiPromptJobs({
    aiPromptJobs: aiPromptJobRepo,
    serverHandledModes: async () =>
      (await llmServerPolicy.handles('ai_prompt')) ? SERVER_AI_PROMPT_MODES : [],
  }),
  claimAiPromptJob: new ClaimAiPromptJob({ aiPromptJobs: aiPromptJobRepo }),
  completeAiPromptJob: new CompleteAiPromptJob({ aiPromptJobs: aiPromptJobRepo }),
  listPendingMonitoringAnalysisJobs,
  claimMonitoringAnalysisJob,
  completeMonitoringAnalysisJob,
  listPendingCommitSyncJobs,
  claimCommitSyncJob,
  completeCommitSyncJob,
  dispatchAllowed: new CheckDispatchAllowed({
    tasks: taskRepo,
    legacyAttribution: taskBillingAttributionRepo,
    checkBudget,
  }),
  evaluateWorkerBudgetGuard,
  getAiPromptKbBundle: new GetAiPromptKbBundle({
    aiPromptJobs: aiPromptJobRepo,
    projects: projectRepo,
    members: projectMemberRepo,
    listKbDocuments: new ListKbDocuments({
      projects: projectRepo,
      members: projectMemberRepo,
      kb: kbStore,
    }),
    getKbDocument: new GetKbDocument({
      projects: projectRepo,
      members: projectMemberRepo,
      kb: kbStore,
    }),
  }),
  ackRalphCancel: new AckRalphCancel({ tasks: taskRepo }),
  checkRepoUsage: new CheckRepoUsage({
    projects: projectRepo,
    members: projectMemberRepo,
    tokenSecret: repoAccessSecret,
  }),
  requestRepoAccess: new RequestRepoAccess({
    projects: projectRepo,
    members: projectMemberRepo,
    joinRequests: projectJoinRequestRepo,
    users: userRepo,
    notifications: notificationRepo,
    email: emailSender,
    idGen: idGenerator,
    appUrl: appBaseUrl,
    tokenSecret: repoAccessSecret,
  }),
  initLocalKb: new InitLocalKb({ projects: projectRepo, members: projectMemberRepo }),
  // Расширенный набор agent-операций (MCP 0.10) — те же use-case'ы, что у web-API.
  updateTask: new UpdateTask({
    approval: taskApprovalService,
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    activity: activityRecorder,
  }),
  deleteTask: new DeleteTask({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    comments: taskCommentRepo,
    activityRecorder,
  }),
  listTaskCommits: new ListTaskCommits({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    taskCommits: taskCommitRepo,
  }),
  syncTaskCommits: new SyncTaskCommits({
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
  searchTasks: new SearchTasks({ search: taskSearchRepo, visibleTaskIds }),
  getProject: new GetProject({ projects: projectRepo, members: projectMemberRepo }),
  listProjectMembers: new ListProjectMembers({ projects: projectRepo, members: projectMemberRepo }),
  getKbDocument: new GetKbDocument({ projects: projectRepo, members: projectMemberRepo, kb: kbStore }),
  deleteKbDocument: new DeleteKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
  getProjectFinance: new GetProjectFinance({
    projects: projectRepo,
    members: projectMemberRepo,
    employees: employeeRepo,
    finance: projectFinanceRepo,
    now,
  }),
  manageProjectFinance: new ManageProjectFinance({
    projects: projectRepo,
    members: projectMemberRepo,
    employees: employeeRepo,
    finance: projectFinanceRepo,
    idGen: idGenerator,
    now,
  }),
  getMyAccount: new GetMyAccount({
    users: userRepo,
    githubTokens: githubTokenRepo,
    agentTokens: agentTokenRepo,
  }),
  deleteProject: new DeleteProject({
    projects: projectRepo,
    members: projectMemberRepo,
    attachments: taskAttachmentRepo,
    storage: attachmentStorage,
  }),
  listMyDispatchedProjects: new ListMyDispatchedProjects({
    projects: projectRepo,
    tasks: taskRepo,
    aiPromptJobs: aiPromptJobRepo,
    automation: automationRepo,
  }),
  getDispatchChanges: new GetDispatchChanges({
    projects: projectRepo,
    members: projectMemberRepo,
    reader: new DrizzleDispatchChangeReader(db),
    github: new GithubDispatchChanges({
      api: githubApi, projects: projectRepo, users: userRepo, delegations: gitTokenDelegationRepo, tokens: githubTokenRepo,
    }),
  }),
  getDispatchedProjectsSignature: new GetDispatchedProjectsSignature({
    projects: projectRepo,
  }),
  // Автоматизация проектов (см. план virtual-exploring-pascal.md). Site-side (config/save)
  // и agent-side (dispatcher view / record-task) use-case'ы — все через automationRepo.
  getAutomationConfig: new GetAutomationConfig({
    projects: projectRepo,
    members: projectMemberRepo,
    automation: automationRepo,
  }),
  saveAutomationConfig: new SaveAutomationConfig({
    projects: projectRepo,
    members: projectMemberRepo,
    automation: automationRepo,
  }),
  // Ручной запуск сверки коммитов «Сверить сейчас» (кнопка в окне автоматизации).
  runCommitSyncNow: new RunCommitSyncNow({
    projects: projectRepo,
    members: projectMemberRepo,
    enqueue: enqueueCommitSyncJob,
    commitSyncJobs: commitSyncJobRepo,
  }),
  getAutomationForDispatcher: new GetAutomationForDispatcher({
    projects: projectRepo,
    members: projectMemberRepo,
    automation: automationRepo,
    users: userRepo,
    now,
  }),
  recordAutomationTask: new RecordAutomationTask({
    projects: projectRepo,
    members: projectMemberRepo,
    automation: automationRepo,
    users: userRepo,
    now,
  }),
  ingestAgentSnapshot,
  listMonitoredServers,
  setProjectDispatcher: new SetProjectDispatcher({
    projects: projectRepo,
    members: projectMemberRepo,
    agentTokens: agentTokenRepo,
    users: userRepo,
    mayUsePlatformDispatcher,
  }),
  getDelegatedGitToken: new GetDelegatedGitToken({
    projects: projectRepo,
    delegations: gitTokenDelegationRepo,
    githubTokens: githubTokenRepo,
    users: userRepo,
  }),
  rateLimiter: agentRateLimiter,
  dispatchCommentNotifications,
  sendTelegramNotification: sendAgentTelegramNotification,
  broadcastTelegramByTask,
  authorizeAgentNotification: authorizeAgentNotification({ tasks: taskRepo, projects: projectRepo, members: projectMemberRepo }),
  notifyIncidentGroup,
  projects: projectRepo,
};

export const githubHttpDeps: AppDeps['github'] = {
  startDeviceFlow: new StartDeviceFlow({
    api: githubApi,
    storeDeviceCode: (userId, deviceCode, interval, expiresAt) =>
      deviceFlowStore.store(userId, deviceCode, interval, expiresAt),
    now,
  }),
  pollDeviceFlow: new PollDeviceFlow({
    api: githubApi,
    tokens: githubTokenRepo,
    getDeviceCode: (userId) => deviceFlowStore.get(userId),
    updateInterval: (userId, ms) => deviceFlowStore.setInterval(userId, ms),
    clearDeviceCode: (userId) => deviceFlowStore.clear(userId),
    now,
  }),
  disconnectGithub: new DisconnectGithub(githubTokenRepo),
  listUserRepos: new ListUserRepos({ tokens: githubTokenRepo, api: githubApi }),
  tokens: githubTokenRepo,
};
