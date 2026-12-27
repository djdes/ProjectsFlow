// Зависимости HTTP-слоя для createApp (см. index.ts): approvalSummary, workspaceTaskTemplates, push, desktopNotes, projectSharing, workspaces, activity, notifications, recentTaskViews, projectAnalytics, help, invites, public, site, appBackend, appTraffic.
import type { AppDeps } from '../../presentation/http.js';
import { AcceptAndMergeTaskPr } from '../../application/approval-summary/AcceptAndMergeTaskPr.js';
import { AcceptProjectInvite } from '../../application/project/AcceptProjectInvite.js';
import { AcceptWorkspaceInvite } from '../../application/workspace/AcceptWorkspaceInvite.js';
import { BulkManageWorkspaceKanbanColumns } from '../../application/kanban/BulkManageWorkspaceKanbanColumns.js';
import { ClonePublicBoard } from '../../application/project/ClonePublicBoard.js';
import { CountUnreadNotifications } from '../../application/notifications/CountUnreadNotifications.js';
import { CreateProject } from '../../application/project/CreateProject.js';
import { CreateTask } from '../../application/task/CreateTask.js';
import { DeleteWorkspaceInvite } from '../../application/workspace/DeleteWorkspaceInvite.js';
import { DesktopNotesService } from '../../application/desktop-notes/DesktopNotesService.js';
import { DrizzleApprovalSummaryRepository } from '../../infrastructure/repositories/DrizzleApprovalSummaryRepository.js';
import { DrizzleContentTranslationRepository } from '../../infrastructure/repositories/DrizzleContentTranslationRepository.js';
import { DrizzleDesktopNoteRepository } from '../../infrastructure/repositories/DrizzleDesktopNoteRepository.js';
import { DrizzleIntakeRepository } from '../../infrastructure/repositories/DrizzleIntakeRepository.js';
import { DrizzleMilestoneRepository } from '../../infrastructure/repositories/DrizzleMilestoneRepository.js';
import { DrizzleWorkspaceTaskTemplateRepository } from '../../infrastructure/repositories/DrizzleWorkspaceTaskTemplateRepository.js';
import { ManageIntakeForms } from '../../application/intake/ManageIntakeForms.js';
import { SubmitIntakeForm } from '../../application/intake/SubmitIntakeForm.js';
import { TrackIntakeSubmission } from '../../application/intake/TrackIntakeSubmission.js';
import { GetApprovalSummary } from '../../application/approval-summary/GetApprovalSummary.js';
import { GetWorkerAnalytics } from '../../application/worker-budget/GetWorkerAnalytics.js';
import { ManageWorkerBudget } from '../../application/worker-budget/ManageWorkerBudget.js';
import { TranslateContent } from '../../application/translation/TranslateContent.js';
import { ApplyIdeaPlan } from '../../application/ai-planner/ApplyIdeaPlan.js';
import { PlanIdeaIntoGraph } from '../../application/ai-planner/PlanIdeaIntoGraph.js';
import { GetKbDocument } from '../../application/kb/GetKbDocument.js';
import { ListKbDocuments } from '../../application/kb/ListKbDocuments.js';
import { GetInviteByToken } from '../../application/project/GetInviteByToken.js';
import { GetProjectActivity } from '../../application/project/GetProjectActivity.js';
import { GetProjectViewsAnalytics } from '../../application/project/GetProjectViewsAnalytics.js';
import { GetPublicAttachment } from '../../application/project/GetPublicAttachment.js';
import { GetPublicBoard } from '../../application/project/GetPublicBoard.js';
import { GetPublicRoadmap } from '../../application/milestone/GetPublicRoadmap.js';
import { ManageMilestones } from '../../application/milestone/ManageMilestones.js';
import { GetPublicTaskAccess } from '../../application/project/GetPublicTaskAccess.js';
import { GetPublicTaskDetail } from '../../application/project/GetPublicTaskDetail.js';
import { GetTask } from '../../application/task/GetTask.js';
import { InviteNeighbors, ListWorkspaceInviteCandidates } from '../../application/workspace/InviteNeighbors.js';
import { ListNotifications } from '../../application/notifications/ListNotifications.js';
import { ListRecentTaskViews } from '../../application/task/ListRecentTaskViews.js';
import { ListTaskAttachments } from '../../application/task/ListTaskAttachments.js';
import { ListTaskComments } from '../../application/task/ListTaskComments.js';
import { ListWorkspaceInvites } from '../../application/workspace/ListWorkspaceInvites.js';
import { ManageProjectSharing } from '../../application/project/ManageProjectSharing.js';
import { ManagePushSubscriptions } from '../../application/push/ManagePushSubscriptions.js';
import { ManageWorkspaceInvite } from '../../application/workspace/ManageWorkspaceInvite.js';
import { ManageWorkspaceProjectAccess } from '../../application/workspace/ManageWorkspaceProjectAccess.js';
import { ManageWorkspaceTaskTemplates } from '../../application/task/ManageWorkspaceTaskTemplates.js';
import { MarkAllNotificationsRead } from '../../application/notifications/MarkAllNotificationsRead.js';
import { MarkNotificationRead } from '../../application/notifications/MarkNotificationRead.js';
import { MoveTask } from '../../application/task/MoveTask.js';
import { PublishSiteArtifact } from '../../application/site/PublishSiteArtifact.js';
import { RecordProjectView } from '../../application/project/RecordProjectView.js';
import { RecordTaskView } from '../../application/task/RecordTaskView.js';
import { db } from '../../infrastructure/db/index.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { now, projectInviteRepo, projectMemberRepo, projectRepo, projectSharingRepo, projectViewRepo, recentTaskViewRepo, resolveActiveWorkspace, resolveWorkspaceId, userRepo, workerPolicy, workspaceInviteRepo, workspaceProjectAccessRepo, workspaceRepo, workspaceService } from '../core.js';
import { activityRecorder, activityRepo, getActivityFeed, notificationActionStates, notificationAlerts, notificationHub, notificationRepo, notifyCommentAdded, notifyProjectChanged, notifyStatusChanged, notifyTaskChanged, pushNotificationDispatcher, pushSubscriptionRepo, realtimeHub, vapidKeys } from '../notifications.js';
import { advanceUnblockedDependents, agentRateLimiter, aiPromptLlm, appBaseUrl, attachmentStorage, automationRepo, commentAcknowledgementRepo, createWorkspaceInvite, deliverWorkspaceInvites, gitTokenDelegationRepo, githubApi, githubTokenRepo, hiddenTaskIds, kbStore, llmTextGenerator, manageProjectRepositoryCode, projectNotifier, resolveDefaultDispatcher, resolveTaskOrigin, taskApprovalService, taskAttachmentRepo, taskCommentRepo, taskCommitRepo, taskRepo, taskVersionRepo, telegramGroupMembers, telegramWorkGroups, workspaceNeighborsRepo, mayEmailInvite } from '../taskServices.js';
import { createTaskCommentUseCase, submitSupportTicket } from '../messaging.js';
import { telegramGroupOnboarding } from '../telegramComposer.js';
import { MAX_SITE_BYTES, SITE_BASE_DOMAIN, appAnalyticsRuntime, appBackendRepo, appDashboardSettingsRepo, appRuntime, getAppBackendStatus, getAppTraffic, manageAppAuthProviders, provisionAppBackend, siteArtifactRepo, siteArtifactStorage } from '../sitesAndApps.js';
import { liveRepo, queryAppLogs, workerBudgetRepo } from '../liveAndChat.js';
import { manageAppBackendData, manageAppDashboardSettings } from '../automationJobs.js';
import { bulkSetWorkspaceCommitSync, listWorkspaceCommitSyncProjects, manageWorkspaceAssigneeDigest, setWorkspaceCommitSyncProjects } from '../digests.js';
import { createdPublicBoardSnapshotCache } from '../aiActions.js';

const approvalSummaryRepo = new DrizzleApprovalSummaryRepository(db);

export const acceptAndMergeTaskPrUseCase = new AcceptAndMergeTaskPr({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  approval: taskApprovalService,
  summaries: approvalSummaryRepo,
  comments: taskCommentRepo,
  taskCommits: taskCommitRepo,
  live: liveRepo,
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
});

export const approvalSummaryHttpDeps: AppDeps['approvalSummary'] = {
  get: new GetApprovalSummary({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    live: liveRepo,
    taskCommits: taskCommitRepo,
    comments: taskCommentRepo,
    attachments: taskAttachmentRepo,
    summaries: approvalSummaryRepo,
    // Только подписка платформы, без запасной модели: недоступна — карточка без сводки.
    llm: llmTextGenerator,
    githubApi,
    tokens: githubTokenRepo,
    delegations: gitTokenDelegationRepo,
    users: userRepo,
    log: (message) => console.warn(message),
  }),
  acceptAndMerge: acceptAndMergeTaskPrUseCase,
  notifyTaskChanged,
  notifyCommentAdded,
  notifyStatusChanged,
};

export const translationHttpDeps: AppDeps['translation'] = {
  translate: new TranslateContent({
    translations: new DrizzleContentTranslationRepository(db),
    llm: aiPromptLlm,
    now,
    log: (message) => console.warn(message),
  }),
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  rateLimiter: agentRateLimiter,
};

export const aiPlannerHttpDeps: AppDeps['aiPlanner'] = {
  planIdea: new PlanIdeaIntoGraph({
    projects: projectRepo,
    members: projectMemberRepo,
    llm: aiPromptLlm,
    repositoryCode: manageProjectRepositoryCode,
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
  applyPlan: new ApplyIdeaPlan({
    projects: projectRepo,
    members: projectMemberRepo,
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
    notifyTaskChanged,
  }),
  rateLimiter: agentRateLimiter,
};

export const workerBudgetHttpDeps: AppDeps['workerBudget'] = {
  manage: new ManageWorkerBudget({
    projects: projectRepo,
    members: projectMemberRepo,
    budgets: workerBudgetRepo,
  }),
  getAnalytics: new GetWorkerAnalytics({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    budgets: workerBudgetRepo,
    now,
  }),
};

export const workspaceTaskTemplatesHttpDeps: AppDeps['workspaceTaskTemplates'] = {
  manage: new ManageWorkspaceTaskTemplates({
    templates: new DrizzleWorkspaceTaskTemplateRepository(db),
    workspaces: workspaceRepo,
    idGen: idGenerator,
  }),
};

export const pushHttpDeps: AppDeps['push'] = {
  manage: new ManagePushSubscriptions({ repo: pushSubscriptionRepo, vapid: vapidKeys }),
  tester: pushNotificationDispatcher,
};

export const desktopNotesHttpDeps: AppDeps['desktopNotes'] = new DesktopNotesService({
  repo: new DrizzleDesktopNoteRepository(db),
  tasks: taskRepo,
  getTask: new GetTask({ projects: projectRepo, members: projectMemberRepo, tasks: taskRepo }),
  projects: projectRepo,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
    advanceUnblockedDependents,
  }),
  workerPolicy,
  notify: { taskChanged: notifyTaskChanged, statusChanged: notifyStatusChanged },
  listComments: new ListTaskComments({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    comments: taskCommentRepo,
    attachments: taskAttachmentRepo,
    acknowledgements: commentAcknowledgementRepo,
  }),
  listAttachments: new ListTaskAttachments({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    attachments: taskAttachmentRepo,
  }),
  users: userRepo,
});

export const projectSharingHttpDeps: AppDeps['projectSharing'] = new ManageProjectSharing({
  projects: projectRepo,
  sharing: projectSharingRepo,
  workspaces: workspaceRepo,
  members: projectMemberRepo,
  // Проект появился/исчез в пространствах — сайдбары их участников перечитывают проекты.
  onChanged: (projectId, workspaceIds) => {
    void (async () => {
      // Событие с пространством: поток каждого пространства пропускает своё, даже если
      // проект от него только что отключили (сайдбар должен убрать проект).
      for (const workspaceId of workspaceIds) {
        for (const member of await workspaceRepo.listMembers(workspaceId)) {
          realtimeHub.publish(member.userId, { kind: 'project_changed', projectId, workspaceId });
        }
      }
    })().catch((err) => console.warn('[project-sharing] notify failed:', err));
  },
});

export const workspacesHttpDeps: AppDeps['workspaces'] = {
  service: workspaceService,
  projectAccess: new ManageWorkspaceProjectAccess({
    workspaces: workspaceRepo,
    access: workspaceProjectAccessRepo,
    changed: async (workspaceId, projectId) => {
      for (const member of await workspaceRepo.listMembers(workspaceId)) {
        realtimeHub.publish(member.userId, { kind: 'project_changed', projectId, workspaceId });
      }
    },
  }),
  assigneeDigest: manageWorkspaceAssigneeDigest,
  bulkCommitSync: bulkSetWorkspaceCommitSync,
  listCommitSyncProjects: listWorkspaceCommitSyncProjects,
  setCommitSyncProjects: setWorkspaceCommitSyncProjects,
  bulkKanbanColumns: new BulkManageWorkspaceKanbanColumns({
    workspaces: workspaceRepo,
    projects: projectRepo,
    tasks: taskRepo,
  }),
  telegramGroups: telegramWorkGroups,
  telegramGroupMembers,
  neighborInvites: {
    list: new ListWorkspaceInviteCandidates({ neighbors: workspaceNeighborsRepo, workspaces: workspaceRepo, now }),
    invite: new InviteNeighbors({
      neighbors: workspaceNeighborsRepo,
      workspaces: workspaceRepo,
      createInvite: createWorkspaceInvite,
      now,
    }),
  },
  invites: {
    create: createWorkspaceInvite,
    manage: new ManageWorkspaceInvite({
      workspaces: workspaceRepo, invites: workspaceInviteRepo, now,
      ttlMs: 7 * 24 * 60 * 60 * 1000, appUrl: appBaseUrl, onQueued: deliverWorkspaceInvites.wake,
      mayEmailInvite,
    }),
    list: new ListWorkspaceInvites({
      workspaces: workspaceRepo,
      invites: workspaceInviteRepo,
      now,
    }),
    delete: new DeleteWorkspaceInvite({
      workspaces: workspaceRepo,
      invites: workspaceInviteRepo,
    }),
  },
  appUrl: appBaseUrl,
};

export const activityHttpDeps: AppDeps['activity'] = {
  getFeed: getActivityFeed,
  workspaces: workspaceRepo,
  users: userRepo,
  taskVersions: taskVersionRepo,
  tasks: taskRepo,
};

export const notificationsHttpDeps: AppDeps['notifications'] = {
  resolveActiveWorkspace,
  getProjectWorkspaceIds: (projectId) => projectSharingRepo.workspaceIdsOf(projectId),
  tasks: taskRepo,
  list: new ListNotifications({ repo: notificationRepo, resolveActiveWorkspace, actionStates: notificationActionStates }),
  alerts: notificationAlerts,
  countUnread: new CountUnreadNotifications({
    repo: notificationRepo,
    resolveActiveWorkspace,
    actionStates: notificationActionStates,
  }),
  markRead: new MarkNotificationRead({ repo: notificationRepo, now, resolveActiveWorkspace }),
  markAllRead: new MarkAllNotificationsRead({ repo: notificationRepo, now, resolveActiveWorkspace }),
  subscribe: (userId, fn) => notificationHub.subscribe(userId, fn),
  subscribeRealtime: (userId, fn) => realtimeHub.subscribe(userId, fn),
  projectNotifier,
};

export const recentTaskViewsHttpDeps: AppDeps['recentTaskViews'] = {
  list: new ListRecentTaskViews({ repo: recentTaskViewRepo, resolveActiveWorkspace, hiddenTaskIds }),
  record: new RecordTaskView({ repo: recentTaskViewRepo }),
};

export const projectAnalyticsHttpDeps: AppDeps['projectAnalytics'] = {
  record: new RecordProjectView({
    projects: projectRepo,
    members: projectMemberRepo,
    views: projectViewRepo,
  }),
  getAnalytics: new GetProjectViewsAnalytics({
    projects: projectRepo,
    members: projectMemberRepo,
    views: projectViewRepo,
  }),
  getActivity: new GetProjectActivity({
    projects: projectRepo,
    members: projectMemberRepo,
    activity: activityRepo,
    users: userRepo,
    taskVersions: taskVersionRepo,
    tasks: taskRepo,
    hiddenTaskIds,
  }),
};

export const helpHttpDeps: AppDeps['help'] = {
  submit: submitSupportTicket,
  rateLimiter: agentRateLimiter,
};

export const invitesHttpDeps: AppDeps['invites'] = {
  getByToken: new GetInviteByToken({
    invites: projectInviteRepo,
    workspaceInvites: workspaceInviteRepo,
    projects: projectRepo,
    workspaces: workspaceRepo,
    users: userRepo,
    now,
  }),
  acceptWorkspace: new AcceptWorkspaceInvite({
    users: userRepo,
    invites: workspaceInviteRepo,
    workspaces: workspaceRepo,
    now,
    // Приглашение бота из рабочей Telegram-группы: до вступления — группа ещё рабочая и
    // человека не удаляли; после — подсказать подключение Telegram (задача создастся после него).
    beforeAccept: ({ inviteId, userId }) => telegramGroupOnboarding.guardInviteAcceptance({ inviteId, userId }),
    onAccepted: ({ inviteId, userId }) => telegramGroupOnboarding.completeFromInvite({ inviteId, userId }),
  }),
  acceptProject: new AcceptProjectInvite({
    users: userRepo,
    invites: projectInviteRepo,
    projects: projectRepo,
    workspaces: workspaceRepo,
    now,
    activityRecorder,
  }),
};

const milestoneRepo = new DrizzleMilestoneRepository(db);

export const milestonesHttpDeps: AppDeps['milestones'] = {
  manage: new ManageMilestones({
    projects: projectRepo,
    members: projectMemberRepo,
    milestones: milestoneRepo,
    tasks: taskRepo,
    idGen: idGenerator,
  }),
  notifyProjectChanged,
  notifyTaskChanged,
};

// Публичная доска (Publish to web, db/096) — анонимный доступ по slug.
export const publicHttpDeps: AppDeps['public'] = {
  getPublicBoard: new GetPublicBoard({ projects: projectRepo, tasks: taskRepo }),
  getPublicRoadmap: new GetPublicRoadmap({
    projects: projectRepo,
    milestones: milestoneRepo,
    tasks: taskRepo,
  }),
  getPublicTaskDetail: new GetPublicTaskDetail({
    projects: projectRepo,
    tasks: taskRepo,
    comments: taskCommentRepo,
    users: userRepo,
  }),
  getPublicTaskAccess: new GetPublicTaskAccess({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
  }),
  getPublicAttachment: new GetPublicAttachment({
    projects: projectRepo,
    tasks: taskRepo,
    attachments: taskAttachmentRepo,
    storage: attachmentStorage,
  }),
  clonePublicBoard: new ClonePublicBoard({
    projects: projectRepo,
    tasks: taskRepo,
    createProject: new CreateProject({
      repo: projectRepo,
      members: projectMemberRepo,
      idGen: idGenerator,
      resolveWorkspaceId,
      resolveDefaultDispatcher,
      activityRecorder,
      ensureAutomationRow: (id) => automationRepo.ensureDefaultRow(id),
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
  }),
  projects: projectRepo,
  coverStorage: attachmentStorage,
  snapshotCache: createdPublicBoardSnapshotCache,
};

// Задеплоенные статические сайты проектов (self-serve воркер-раннер, db/098).
export const siteHttpDeps: AppDeps['site'] = {
  storage: siteArtifactStorage,
  baseDomain: SITE_BASE_DOMAIN,
  maxSiteBytes: MAX_SITE_BYTES,
  publishSiteArtifact: new PublishSiteArtifact({
    projects: projectRepo,
    members: projectMemberRepo,
    sites: siteArtifactRepo,
    storage: siteArtifactStorage,
    dashboardSettings: appDashboardSettingsRepo,
  }),
  // Заглушка «сайт в разработке» на ещё-не-задеплоенном <site_slug>.<baseDomain> (db/100).
  lookupSiteSlug: async (slug) => {
    const p = await projectRepo.findBySiteSlug(slug);
    return p ? { id: p.id, name: p.name } : null;
  },
};

export const appBackendHttpDeps: AppDeps['appBackend'] = {
  repository: appBackendRepo,
  runtime: appRuntime,
  provision: provisionAppBackend,
  getStatus: getAppBackendStatus,
  dashboard: manageAppBackendData,
  settings: manageAppDashboardSettings,
  queryLogs: queryAppLogs,
  authProviders: manageAppAuthProviders,
};

export const appTrafficHttpDeps: AppDeps['appTraffic'] = {
  getAppTraffic,
  recordRuntime: appAnalyticsRuntime,
};

// Портал обращений клиентов (db/208): публичные формы, ИИ-триаж в Backlog и read-only трекинг.
const intakeRepo = new DrizzleIntakeRepository(db);
export const intakeHttpDeps: NonNullable<AppDeps['intake']> = {
  manage: new ManageIntakeForms({
    intake: intakeRepo,
    projects: projectRepo,
    members: projectMemberRepo,
    idGen: idGenerator,
    appUrl: appBaseUrl,
  }),
  submit: new SubmitIntakeForm({
    intake: intakeRepo,
    projects: projectRepo,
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
    attachments: taskAttachmentRepo,
    storage: attachmentStorage,
    llm: aiPromptLlm,
    idGen: idGenerator,
    appUrl: appBaseUrl,
    notifyTaskChanged,
    log: (message) => console.warn(message),
  }),
  track: new TrackIntakeSubmission({
    intake: intakeRepo,
    tasks: taskRepo,
  }),
  rateLimiter: agentRateLimiter,
  appUrl: appBaseUrl,
};
