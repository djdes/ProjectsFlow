import type { PrepareTaskMerge } from '../application/task/PrepareTaskMerge.js';
import type { CommitTaskMerge } from '../application/task/CommitTaskMerge.js';
import type { GetPlatformStats } from '../application/admin/GetPlatformStats.js';
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express, type Request, type Response, type RequestHandler } from 'express';
import { mountBuildAssets } from './staticAssets.js';
import type { ImageGenerationService } from '../application/image-generation/ImageGenerationService.js';
import { imageGenerationRouter, imageGenerationAgentRouter } from './image-generation/routes.js';
import type { AppErrorReports } from '../application/app-errors/AppErrorReports.js';
import { appErrorIngestRouter, appErrorAgentRouter } from './app-errors/routes.js';
import { aiTextJobsRouter } from './ai-text/routes.js';
import type { VoiceTranscriber } from '../application/telegram/VoiceTranscriber.js';
import { voiceTranscriptionRouter } from './voice-transcription/routes.js';
import type { AppBackendRepository } from '../application/app-backend/AppBackendRepository.js';
import type { ProvisionAppBackend } from '../application/app-backend/ProvisionAppBackend.js';
import type { GetAppBackendStatus } from '../application/app-backend/GetAppBackendStatus.js';
import type { ManageAppBackendData } from '../application/app-backend/ManageAppBackendData.js';
import type { QueryAppLogs } from '../application/app-backend/QueryAppLogs.js';
import type { ManageAppDashboardSettings } from '../application/app-backend/AppDashboardSettings.js';
import type { ManageAppAuthProviders } from '../application/app-backend/AppAuthService.js';
import type { ManageProjectRepositoryCode } from '../application/github/ManageProjectRepositoryCode.js';
import { appBackendAgentRouter } from './app-backend/agentRoutes.js';
import { appBackendRouter } from './app-backend/routes.js';
import { appTrafficRouter } from './app-backend/appTrafficRoutes.js';
import type { GetAppTraffic } from '../application/app-backend/GetAppTraffic.js';
import { integrationsRouter } from './integrations/routes.js';
import type { ManageWebhooks } from '../application/integrations/ManageWebhooks.js';
import type { ManageWorkflows } from '../application/automation/ManageWorkflows.js';
import type { SiteEditorService } from '../application/site-editor/SiteEditorService.js';
import { siteEditorRouter } from './site-editor/routes.js';
import { siteEditorAgentRouter } from './site-editor/agentRoutes.js';
import { repositoryCodeRouter } from './repository-code/routes.js';
import { SITE_EDITOR_BRIDGE_PATH, SITE_EDITOR_BRIDGE_SCRIPT } from './site-editor/bridgeScript.js';
import cookieParser from 'cookie-parser';
import {
  createProxyMiddleware,
  type RequestHandler as ProxyRequestHandler,
} from 'http-proxy-middleware';
import type { GetCurrentUser } from '../application/auth/GetCurrentUser.js';
import type { Register } from '../application/auth/Register.js';
import type { Login } from '../application/auth/Login.js';
import type { Logout } from '../application/auth/Logout.js';
import type { Impersonation } from '../application/auth/Impersonation.js';
import type { RequestPasswordReset } from '../application/auth/RequestPasswordReset.js';
import type { ResetPassword } from '../application/auth/ResetPassword.js';
import type { UpdateProfile } from '../application/user/UpdateProfile.js';
import type { UploadUserAvatar } from '../application/user/UploadUserAvatar.js';
import type { GetUserUsage } from '../application/usage/GetUserUsage.js';
import type { BuyPlan } from '../application/usage/BuyPlan.js';
import type { ListProjects } from '../application/project/ListProjects.js';
import type { GetProject } from '../application/project/GetProject.js';
import type { CreateProject } from '../application/project/CreateProject.js';
import type { UpdateProject } from '../application/project/UpdateProject.js';
import type { DeleteProject } from '../application/project/DeleteProject.js';
import type { PublishProject } from '../application/project/PublishProject.js';
import type { UnpublishProject } from '../application/project/UnpublishProject.js';
import type { SetPublicIndexing } from '../application/project/SetPublicIndexing.js';
import type { SetPublicAppearance } from '../application/project/SetPublicAppearance.js';
import type { EnsureProjectAppRepo } from '../application/project/EnsureProjectAppRepo.js';
import type { CreateProjectRepo } from '../application/project/CreateProjectRepo.js';
import type { ImportProjectRepo } from '../application/project/ImportProjectRepo.js';
import type { ProjectImportAnalyzer } from '../application/project/ProjectImportAnalyzer.js';
import type { GetPublicBoard } from '../application/project/GetPublicBoard.js';
import type { GetPublicRoadmap } from '../application/milestone/GetPublicRoadmap.js';
import { milestonesRouter, type MilestonesRouterDeps } from './milestone/routes.js';
import type { ClonePublicBoard } from '../application/project/ClonePublicBoard.js';
import type { ProductTelemetryRepository } from '../application/telemetry/ProductTelemetryRepository.js';
import type { GetPublicTaskDetail } from '../application/project/GetPublicTaskDetail.js';
import type { GetPublicTaskAccess } from '../application/project/GetPublicTaskAccess.js';
import type { GetPublicAttachment } from '../application/project/GetPublicAttachment.js';
import {
  renderPublicBoardMarkdown,
  type PublicBoardSnapshotCache,
} from '../application/project/PublicBoardSnapshotCache.js';
import { publicBoardRouter } from './public/routes.js';
import {
  LANDING_LANG_COOKIE,
  buildMergedSitemapXml,
  decideRootLandingLocale,
  prefersMarkdown,
  resolveLandingMarkdownFile,
  sendLandingHtmlWithAuth,
  sendMarkdownFile,
  setLandingLangCookie,
} from './public/promoDelivery.js';
import { telemetryRouter } from './telemetry/routes.js';
import type { SetProjectDispatcher } from '../application/project/SetProjectDispatcher.js';
import type { SetProjectMultiTaskWorker } from '../application/project/SetProjectMultiTaskWorker.js';
import type { SetProjectGroupHints } from '../application/project/SetProjectGroupHints.js';
import type { ListDispatcherCandidates } from '../application/project/ListDispatcherCandidates.js';
import type { GetProjectWorkerOverview } from '../application/agent/GetProjectWorkerOverview.js';
import type { ListMyDispatchedProjects } from '../application/agent/ListMyDispatchedProjects.js';
import type { GetDispatchChanges } from '../application/agent/GetDispatchChanges.js';
import type { GetDispatchedProjectsSignature } from '../application/agent/GetDispatchedProjectsSignature.js';
import type { SetGitTokenDelegation } from '../application/project/SetGitTokenDelegation.js';
import type { ListGitTokenAccessLog } from '../application/project/ListGitTokenAccessLog.js';
import type { GetDelegatedGitToken } from '../application/project/GetDelegatedGitToken.js';
import type { GitTokenDelegationRepository } from '../application/project/GitTokenDelegationRepository.js';
import type { UserRepository } from '../application/user/UserRepository.js';
import type { ReorderProjects } from '../application/project/ReorderProjects.js';
import type { ToggleProjectFavorite } from '../application/project/ToggleProjectFavorite.js';
import type { ReorderFavoriteProjects } from '../application/project/ReorderFavoriteProjects.js';
import type { CreateProjectWithGit } from '../application/project/CreateProjectWithGit.js';
import type { GetOrCreateInbox } from '../application/project/GetOrCreateInbox.js';
import type { ListProjectMembers } from '../application/project/ListProjectMembers.js';
import type { ListSharedMembers } from '../application/project/ListSharedMembers.js';
import type { CheckGitCollision } from '../application/project/CheckGitCollision.js';
import type { RequestProjectJoin } from '../application/project/RequestProjectJoin.js';
import type { ResolveProjectJoinRequest } from '../application/project/ResolveProjectJoinRequest.js';
import type { GetInviteByToken } from '../application/project/GetInviteByToken.js';
import type { AcceptProjectInvite } from '../application/project/AcceptProjectInvite.js';
import type { ManageWorkspaceInvite } from '../application/workspace/ManageWorkspaceInvite.js';
import type { CreateWorkspaceInvite } from '../application/workspace/CreateWorkspaceInvite.js';
import type { ListWorkspaceInvites } from '../application/workspace/ListWorkspaceInvites.js';
import type { DeleteWorkspaceInvite } from '../application/workspace/DeleteWorkspaceInvite.js';
import type { AcceptWorkspaceInvite } from '../application/workspace/AcceptWorkspaceInvite.js';
import type { ListProjectCommits } from '../application/github/ListProjectCommits.js';
import type { StartDeviceFlow } from '../application/github/StartDeviceFlow.js';
import type { PollDeviceFlow } from '../application/github/PollDeviceFlow.js';
import type { DisconnectGithub } from '../application/github/DisconnectGithub.js';
import type { ListUserRepos } from '../application/github/ListUserRepos.js';
import type { GithubTokenRepository } from '../application/github/GithubTokenRepository.js';
import type { ProjectRepository } from '../application/project/ProjectRepository.js';
import type { PutSecret } from '../application/secrets/PutSecret.js';
import type { GetSecret } from '../application/secrets/GetSecret.js';
import type { DeleteSecret } from '../application/secrets/DeleteSecret.js';
import type { ListSecretKeys } from '../application/secrets/ListSecretKeys.js';
import type { InitKbRepo } from '../application/kb/InitKbRepo.js';
import type { InitLocalKb } from '../application/kb/InitLocalKb.js';
import type { CheckRepoUsage } from '../application/agent/CheckRepoUsage.js';
import type { RequestRepoAccess } from '../application/agent/RequestRepoAccess.js';
import type { GetMyAccount } from '../application/agent/GetMyAccount.js';
import type { RateLimiter } from '../application/ports/RateLimiter.js';
import type { ConnectKbRepo } from '../application/kb/ConnectKbRepo.js';
import type { DisconnectKb } from '../application/kb/DisconnectKb.js';
import type { ListKbDocuments } from '../application/kb/ListKbDocuments.js';
import type { GetKbDocument } from '../application/kb/GetKbDocument.js';
import type { WriteKbDocument } from '../application/kb/WriteKbDocument.js';
import type { DeleteKbDocument } from '../application/kb/DeleteKbDocument.js';
import type { BulkCreateCredential } from '../application/kb/BulkCreateCredential.js';
import type { GetTask } from '../application/task/GetTask.js';
import type { ListTasks } from '../application/task/ListTasks.js';
import type { AttachmentStorage } from '../application/task/AttachmentStorage.js';
import type { TaskVersionRepository } from '../application/task/TaskVersionRepository.js';
import type { ExportTasksDigest } from '../application/task/ExportTasksDigest.js';
import type { GetDigestSettings } from '../application/digest/GetDigestSettings.js';
import type { SaveDigestSettings } from '../application/digest/SaveDigestSettings.js';
import type { TriggerDailyDigestNow } from '../application/digest/TriggerDailyDigestNow.js';
import { digestRouter } from './digest/routes.js';
import type { SearchTasks } from '../application/task/SearchTasks.js';
import type { CreateTask } from '../application/task/CreateTask.js';
import type { UpdateTask } from '../application/task/UpdateTask.js';
import type { RejectTaskApproval } from '../application/task/RejectTaskApproval.js';
import type { WithdrawTaskApproval } from '../application/task/WithdrawTaskApproval.js';
import type { MoveTask } from '../application/task/MoveTask.js';
import type { DeleteTask } from '../application/task/DeleteTask.js';
import type { ListTrashedTasks } from '../application/task/ListTrashedTasks.js';
import type { RestoreDeletedTask } from '../application/task/RestoreDeletedTask.js';
import type { PurgeDeletedTask } from '../application/task/PurgeDeletedTask.js';
import type { GetTaskVersions } from '../application/task/GetTaskVersions.js';
import type { GetProjectTaskVersions } from '../application/task/GetProjectTaskVersions.js';
import type { RestoreTaskVersion } from '../application/task/RestoreTaskVersion.js';
import type { LinkCommit } from '../application/task/LinkCommit.js';
import type { UnlinkCommit } from '../application/task/UnlinkCommit.js';
import type { ListTaskCommits } from '../application/task/ListTaskCommits.js';
import type { SyncTaskCommits } from '../application/task/SyncTaskCommits.js';
import type { UploadTaskAttachment } from '../application/task/UploadTaskAttachment.js';
import type { DeleteTaskAttachment } from '../application/task/DeleteTaskAttachment.js';
import type { ListTaskAttachments } from '../application/task/ListTaskAttachments.js';
import type { GetTaskAttachment } from '../application/task/GetTaskAttachment.js';
import type { ListTaskComments } from '../application/task/ListTaskComments.js';
import type { AcknowledgeTaskComment } from '../application/task/AcknowledgeTaskComment.js';
import type { GetProjectWorkerActivity } from '../application/live/GetProjectWorkerActivity.js';
import type { ListTaskCommentsForAgent } from '../application/task/ListTaskCommentsForAgent.js';
import type { MaybeReopenForClarification } from '../application/task/MaybeReopenForClarification.js';
import type { TaskRepository } from '../application/task/TaskRepository.js';
import type { ConnectTelegramAccount } from '../application/telegram/ConnectTelegramAccount.js';
import type { GetTelegramStatus } from '../application/telegram/GetTelegramStatus.js';
import type { PairTelegramAccount } from '../application/telegram/PairTelegramAccount.js';
import type { HandleTelegramWebhook } from '../application/telegram/HandleTelegramWebhook.js';
import type { SendAgentTelegramNotification } from '../application/telegram/SendAgentTelegramNotification.js';
import type { AuthorizeAgentNotification } from '../application/telegram/authorizeAgentNotification.js';
import type { BroadcastTelegramNotificationByTask } from '../application/telegram/BroadcastTelegramNotificationByTask.js';
import type { NotifyIncidentGroup } from '../application/telegram/NotifyIncidentGroup.js';
import type { CreateTaskComment } from '../application/task/CreateTaskComment.js';
import type { UpdateTaskComment } from '../application/task/UpdateTaskComment.js';
import type { DeleteTaskComment } from '../application/task/DeleteTaskComment.js';
import type { RequestRalphCancel } from '../application/task/RequestRalphCancel.js';
import type { RevokeRalphCancel } from '../application/task/RevokeRalphCancel.js';
import type { BoardViewRepository } from '../application/project/BoardViewRepository.js';
import type { TaskTemplateRepository } from '../application/task/TaskTemplateRepository.js';
import type { TaskPropertyRepository } from '../application/task/TaskPropertyRepository.js';
import type { TaskVersionRecorder } from '../application/task/TaskVersionRecorder.js';
import type { CountMyCompletedToday } from '../application/stats/CountMyCompletedToday.js';
import type { ListUnreadTasks } from '../application/task/ListUnreadTasks.js';
import type { ListTasksAssignedToMe } from '../application/task/ListTasksAssignedToMe.js';
import type { ListTasksAssignedToOthers } from '../application/task/ListTasksAssignedToOthers.js';
import type { ListPersonalTasksOfColleagues } from '../application/task/ListPersonalTasksOfColleagues.js';
import type { ListApprovalQueue } from '../application/task/ListApprovalQueue.js';
import type { ListTasksAwaitingMyReply } from '../application/task/ListTasksAwaitingMyReply.js';
import type { GetInboxOverview } from '../application/task/GetInboxOverview.js';
import type { ListMemberTasksForLead } from '../application/task/ListMemberTasksForLead.js';
import type { MoveTaskToProject } from '../application/task/MoveTaskToProject.js';
import type { ChangeTaskAssignee } from '../application/task/ChangeTaskAssignee.js';
import type { ListNotifications } from '../application/notifications/ListNotifications.js';
import type { NotificationAlerts } from '../application/notifications/NotificationAlerts.js';
import type { CountUnreadNotifications } from '../application/notifications/CountUnreadNotifications.js';
import type { MarkNotificationRead } from '../application/notifications/MarkNotificationRead.js';
import type { MarkAllNotificationsRead } from '../application/notifications/MarkAllNotificationsRead.js';
import type { Notification as NotificationEntity } from '../domain/notifications/Notification.js';
import type { RealtimeEvent } from '../domain/realtime/RealtimeEvent.js';
import type { ProjectNotificationService } from '../application/notifications/ProjectNotificationService.js';
import type { DispatchCommentNotifications } from '../application/notifications/DispatchCommentNotifications.js';
import type { GetCommentNotifications } from '../application/task/GetCommentNotifications.js';
import type { ListCommentNotifyCandidates } from '../application/task/ListCommentNotifyCandidates.js';
import type { ListAllProjects } from '../application/admin/ListAllProjects.js';
import type { ListAllUsers } from '../application/admin/ListAllUsers.js';
import type { ListUserProjectsWithDispatcher } from '../application/admin/ListUserProjectsWithDispatcher.js';
import type { ListUserProjectsWithFavorites } from '../application/admin/ListUserProjectsWithFavorites.js';
import type { SetUserProjectFavorite } from '../application/admin/SetUserProjectFavorite.js';
import type { UpdateUserAsAdmin } from '../application/admin/UpdateUserAsAdmin.js';
import type { DeleteUserAsAdmin, GetUserDeletionPreview } from '../application/admin/DeleteUserAsAdmin.js';
import type { ManageEmployees } from '../application/finance/ManageEmployees.js';
import type { ManageProjectFinance } from '../application/finance/ManageProjectFinance.js';
import type { GetProjectFinance } from '../application/finance/GetProjectFinance.js';
import type { ManageTimeTracking } from '../application/time-tracking/ManageTimeTracking.js';
import type { CreateAgentToken } from '../application/agent/CreateAgentToken.js';
import type { ListAgentTokens } from '../application/agent/ListAgentTokens.js';
import type { RevokeAgentToken } from '../application/agent/RevokeAgentToken.js';
import type { AuthenticateAgentToken } from '../application/agent/AuthenticateAgentToken.js';
import type { IssueProjectWorkerCapability } from '../application/agent/IssueProjectWorkerCapability.js';
import type { RevokeProjectWorkerCapability } from '../application/agent/RevokeProjectWorkerCapability.js';
import type { GetAgentCredential } from '../application/agent/GetAgentCredential.js';
import type { GetAgentTask } from '../application/agent/GetAgentTask.js';
import type { CreateAgentCredential } from '../application/agent/CreateAgentCredential.js';
import type { RequestAgentDeviceCode } from '../application/agent/RequestAgentDeviceCode.js';
import type { ApproveAgentDeviceCode } from '../application/agent/ApproveAgentDeviceCode.js';
import type { PollAgentDeviceToken } from '../application/agent/PollAgentDeviceToken.js';
import type { GetAgentDeviceCodeInfo } from '../application/agent/GetAgentDeviceCodeInfo.js';
import type { EnqueueAiPromptJob } from '../application/ai-prompt/EnqueueAiPromptJob.js';
import type { WaitForAiPromptJob } from '../application/ai-prompt/WaitForAiPromptJob.js';
import type { ListPendingAiPromptJobs } from '../application/ai-prompt/ListPendingAiPromptJobs.js';
import type { ClaimAiPromptJob } from '../application/ai-prompt/ClaimAiPromptJob.js';
import type { CompleteAiPromptJob } from '../application/ai-prompt/CompleteAiPromptJob.js';
import type { GetAiPromptKbBundle } from '../application/ai-prompt/GetAiPromptKbBundle.js';
import type { AckRalphCancel } from '../application/task/AckRalphCancel.js';
import type { ProjectMemberRepository } from '../application/project/ProjectMemberRepository.js';
import { sessionFromCookie } from './middleware/sessionFromCookie.js';
import { errorHandler } from './middleware/errorHandler.js';
import { trustLocalProxy } from './middleware/trustLocalProxy.js';
import { commonJsonBody } from './middleware/commonJsonBody.js';
import { readSessionCookie } from './sessionCookie.js';
import { securityHeaders, csrfOriginGuard } from './middleware/securityHeaders.js';
import { config } from './config.js';
import { authRouter } from './auth/routes.js';
import { emailActionsRouter } from './emailActions/routes.js';
import type { EmailActionService } from '../application/email-action/EmailActionService.js';
import { telegramDigestActionsRouter } from './telegramDigestActions/routes.js';
import type { TelegramDigestActionService } from '../application/digest/TelegramDigestActionService.js';
import { avatarRouter } from './users/avatarRoutes.js';
import { projectsRouter } from './projects/routes.js';
import type { ManageKanbanColumns } from '../application/kanban/ManageKanbanColumns.js';
import type { BulkManageWorkspaceKanbanColumns } from '../application/kanban/BulkManageWorkspaceKanbanColumns.js';
import { workspacesRouter } from './workspaces/routes.js';
import { projectWorkspaceAccessRouter } from './projects/workspaceAccessRoutes.js';
import type { ManageProjectSharing } from '../application/project/ManageProjectSharing.js';
import type { ManageTelegramWorkGroups } from '../application/telegram/ManageTelegramWorkGroups.js';
import type { SyncTelegramGroupMembers } from '../application/telegram/SyncTelegramGroupMembers.js';
import type { InviteNeighbors, ListWorkspaceInviteCandidates } from '../application/workspace/InviteNeighbors.js';
import type { ManageWorkspaceProjectAccess } from '../application/workspace/ManageWorkspaceProjectAccess.js';
import type { WorkspaceService } from '../application/workspace/WorkspaceService.js';
import type { ManageWorkspaceAssigneeDigest } from '../application/digest/ManageWorkspaceAssigneeDigest.js';
import type { BulkSetWorkspaceCommitSync } from '../application/commit-sync/BulkSetWorkspaceCommitSync.js';
import type { ListWorkspaceCommitSyncProjects } from '../application/commit-sync/ListWorkspaceCommitSyncProjects.js';
import type { SetWorkspaceCommitSyncProjects } from '../application/commit-sync/SetWorkspaceCommitSyncProjects.js';
import type { WorkspaceRepository } from '../application/workspace/WorkspaceRepository.js';
import { activityFeedRouter } from './activity/routes.js';
import type { GetActivityFeed } from '../application/activity/GetActivityFeed.js';
import { githubRouter } from './integrations/github/routes.js';
import { secretsRouter } from './secrets/routes.js';
import { kbRouter } from './kb/routes.js';
import { tasksRouter } from './tasks/routes.js';
import {
  taskDependenciesRouter,
  type TaskDependenciesRouterDeps,
} from './tasks/dependencyRoutes.js';
import { searchRouter } from './search/routes.js';
import type { SemanticSearchAndAsk } from '../application/semantic-search/SemanticSearchAndAsk.js';
import {
  semanticSearchRouter,
  taskDuplicatesRouter,
} from './semantic-search/routes.js';
import type { EmailSender } from '../application/notifications/EmailSender.js';
import { seoRouter } from './seo/admin.js';
import { includeEditorialLinks, includeEditorialSitemap, mountArticles } from './seo/public.js';
import { adminRouter } from './admin/routes.js';
import { adminMailingRouter, mailingUnsubscribeRouter } from './mailing/routes.js';
import type { MailingService } from '../application/mailing/MailingService.js';
import type { ListAllSupportTickets } from '../application/admin/ListAllSupportTickets.js';
import type { SetSupportTicketStatus } from '../application/admin/SetSupportTicketStatus.js';
import type { SetUserPlanAsAdmin } from '../application/admin/SetUserPlanAsAdmin.js';
import { employeesRouter } from './finance/employeeRoutes.js';
import { financeRouter } from './finance/routes.js';
import { timeTrackingRouter } from './time-tracking/routes.js';
import { attachmentBinaryRouter } from './tasks/attachmentBinaryRoutes.js';
import { inboxRouter } from './inbox/routes.js';
import { meTelegramRouter } from './me/telegramRoutes.js';
import { meNotificationPrefsRouter } from './me/notificationPrefsRoutes.js';
import { meKanbanColorsRouter } from './me/kanbanColorsRoutes.js';
import { meUiPrefsRouter } from './me/uiPrefsRoutes.js';
import { meLocaleRouter } from './me/localeRoutes.js';
import { sharedMembersRouter } from './me/sharedMembersRoutes.js';
import { telegramWebhookRouter } from './telegram/webhookRoutes.js';
import { workflowRouter } from './automation/workflowRoutes.js';
import { invitesRouter } from './invites/routes.js';
import { taskAssigneesRouter } from './assignees/routes.js';
import { meStatsRouter } from './stats/routes.js';
import { desktopNotesRouter } from './desktop-notes/routes.js';
import { accountTokenOnTaskPaths } from './desktop-notes/accountTokenPaths.js';
import { antiCloneGuard, securityCheckRouter, type AntiCloneDeps } from './security/antiClone.js';
import type { DesktopNotesService } from '../application/desktop-notes/DesktopNotesService.js';
import { pushRouter } from './push/routes.js';
import type { ManagePushSubscriptions } from '../application/push/ManagePushSubscriptions.js';
import type { PushNotificationDispatcher } from '../application/push/PushNotificationDispatcher.js';
import type { GetMyCompletedStats } from '../application/stats/GetMyCompletedStats.js';
import { notificationsRouter } from './notifications/routes.js';
import { recentTaskViewsRouter } from './recent-task-views/routes.js';
import { projectAnalyticsRouter } from './project/analyticsRoutes.js';
import type { RecordProjectView } from '../application/project/RecordProjectView.js';
import type { GetProjectViewsAnalytics } from '../application/project/GetProjectViewsAnalytics.js';
import type { GetProjectActivity } from '../application/project/GetProjectActivity.js';
import type { ListRecentTaskViews } from '../application/task/ListRecentTaskViews.js';
import { buildHelpRouter } from './help/routes.js';
import type { SubmitSupportTicket } from '../application/help/SubmitSupportTicket.js';
import type { RecordTaskView } from '../application/task/RecordTaskView.js';
import { agentTokensRouter } from './agent/tokensRoutes.js';
import { agentApiRouter } from './agent/apiRoutes.js';
import { fileSyncRouter } from './file-sync/routes.js';
import type { FileSyncService } from '../application/file-sync/FileSyncService.js';
import { liveAgentRouter } from './live/agentRoutes.js';
import { liveUserRouter } from './live/routes.js';
import { approvalSummaryRouter, type ApprovalSummaryRouterDeps } from './approval-summary/routes.js';
import {
  publicTranslationRouter,
  translationRouter,
  type TranslationRouterDeps,
} from './translation/routes.js';
import { aiPlannerRouter, type AiPlannerRouterDeps } from './ai-planner/routes.js';
import { siteAgentRouter } from './site/agentRoutes.js';
import type { PublishSiteArtifact } from '../application/site/PublishSiteArtifact.js';
import type { GetProjectSite } from '../application/site/GetProjectSite.js';
import type { ConvertProjectToPlatformBackend } from '../application/site/ConvertProjectToPlatformBackend.js';
import type { LaunchProject } from '../application/site/LaunchProject.js';
import type { SiteArtifactStorage } from '../application/site/SiteArtifactStorage.js';
import type { LiveService } from '../application/live/LiveService.js';
import type { LiveEventSubscriber } from '../application/live/LiveEventPublisher.js';
import { chatRouter, type ChatRouterDeps } from './chat/routes.js';
import {
  workspaceTaskTemplatesRouter,
  type WorkspaceTaskTemplatesRouterDeps,
} from './task-templates/routes.js';
import type { AiConversationService } from '../application/ai-conversation/AiConversationService.js';
import type { AiConversationEventSubscriber } from '../application/ai-conversation/AiConversationEventPublisher.js';
import { aiConversationRouter, projectStudioConversationRouter } from './ai-conversation/routes.js';
import { aiActionBatchRouter, type AiActionBatchRouterDeps } from './ai-action/routes.js';
import { aiConversationAgentRouter } from './ai-conversation/agentRoutes.js';
import { agentDeviceRouter } from './agent/deviceRoutes.js';
import { buildAiPromptRouter } from './ai-prompt/routes.js';
import { buildAutomationRouter } from './automation/routes.js';
import type { GetAutomationConfig } from '../application/automation/GetAutomationConfig.js';
import type { SaveAutomationConfig } from '../application/automation/SaveAutomationConfig.js';
import type { RunCommitSyncNow } from '../application/commit-sync/RunCommitSyncNow.js';
import type { GetAutomationForDispatcher } from '../application/automation/GetAutomationForDispatcher.js';
import type { RecordAutomationTask } from '../application/automation/RecordAutomationTask.js';
import { monitoringRouter, monitoringOverviewRouter } from './monitoring/routes.js';
import { incidentsRouter } from './incidents/routes.js';
import type { ManageIncidentPolicy } from '../application/incidents/ManageIncidentPolicy.js';
import type { ListServers } from '../application/monitoring/ListServers.js';
import type { ManageServers } from '../application/monitoring/ManageServers.js';
import type { MonitoringQueries } from '../application/monitoring/MonitoringQueries.js';
import type { ManageAlertRules } from '../application/monitoring/ManageAlertRules.js';
import type { GetMonitoringOverview } from '../application/monitoring/GetMonitoringOverview.js';
import type { GetAlertCenter } from '../application/monitoring/GetAlertCenter.js';
import type { IngestAgentSnapshot } from '../application/monitoring/IngestAgentSnapshot.js';
import type { ListMonitoredServers } from '../application/monitoring/ListMonitoredServers.js';
import { monitoringAnalysisRouter } from './monitoring-analysis/routes.js';
import type { EnqueueMonitoringAnalysisJob } from '../application/monitoring-analysis/EnqueueMonitoringAnalysisJob.js';
import type { WaitForMonitoringAnalysisJob } from '../application/monitoring-analysis/WaitForMonitoringAnalysisJob.js';
import type { ListServerAnalysisHistory } from '../application/monitoring-analysis/ListServerAnalysisHistory.js';
import type { ListPendingMonitoringAnalysisJobs } from '../application/monitoring-analysis/ListPendingMonitoringAnalysisJobs.js';
import type { ClaimMonitoringAnalysisJob } from '../application/monitoring-analysis/ClaimMonitoringAnalysisJob.js';
import type { CompleteMonitoringAnalysisJob } from '../application/monitoring-analysis/CompleteMonitoringAnalysisJob.js';
import type { ListPendingCommitSyncJobs } from '../application/commit-sync/ListPendingCommitSyncJobs.js';
import type { ClaimCommitSyncJob } from '../application/commit-sync/ClaimCommitSyncJob.js';
import type { CompleteCommitSyncJob } from '../application/commit-sync/CompleteCommitSyncJob.js';
import type { CheckDispatchAllowed } from '../application/usage/CheckDispatchAllowed.js';
import type { LlmConnectionService } from '../application/llm/LlmConnectionService.js';
import type { LlmSettingsService } from '../application/llm/LlmSettingsService.js';
import type { LlmGateway } from '../application/llm/LlmGateway.js';
import type { GenerateLlmText } from '../application/llm/LlmTextGenerator.js';
import { llmAdminRouter } from './llm/adminRoutes.js';
import { llmGatewayRouter } from './llm/gatewayRoutes.js';
import type { AiSpend } from './middleware/requireAiGateway.js';
import './types.js'; // глобальное расширение Express.Request
import type { GetDeploymentStatus } from '../application/deployment/GetDeploymentStatus.js';
import { deploymentRouter } from './deployment/routes.js';
import type { ManageIntakeForms } from '../application/intake/ManageIntakeForms.js';
import type { SubmitIntakeForm } from '../application/intake/SubmitIntakeForm.js';
import type { TrackIntakeSubmission } from '../application/intake/TrackIntakeSubmission.js';
import { projectIntakeRouter, publicIntakeRouter } from './intake/routes.js';
import { workerBudgetRouter, type WorkerBudgetRouterDeps } from './worker-budget/routes.js';
import type { EvaluateWorkerBudgetGuard } from '../application/worker-budget/EvaluateWorkerBudgetGuard.js';
import { isSpaNotFound, shouldNoindexSpa } from './spaRoutes.js';

export type AppDeps = {
  readonly deployment?: GetDeploymentStatus;
  readonly imageGeneration?: ImageGenerationService;
  // Who may spend the shared AI subscription, and the per-account limiter.
  readonly aiSpend: AiSpend;
  // Copy protection for signed-in browser sessions.
  readonly antiClone?: AntiCloneDeps;
  readonly appErrors?: AppErrorReports;
  readonly voiceTranscriber?: VoiceTranscriber;
  readonly workspaceScope?: RequestHandler;
  // Per-request memo of read-only permission lookups (see requestMemoScope).
  readonly requestMemoScope?: RequestHandler;
  readonly requestTabScope?: RequestHandler;
  readonly emailActions: {
    readonly service: EmailActionService;
    readonly appUrl: string;
  };
  // Admin mailings (db/176) + the public unsubscribe page.
  readonly mailing: { readonly service: MailingService };
  readonly telegramDigestActions: {
    readonly service: TelegramDigestActionService;
  };
  readonly auth: {
    readonly register: Register;
    readonly login: Login;
    readonly logout: Logout;
    readonly impersonation: Impersonation;
    readonly getCurrentUser: GetCurrentUser;
    readonly requestPasswordReset: RequestPasswordReset;
    readonly resetPassword: ResetPassword;
  };
  readonly user: {
    readonly updateProfile: UpdateProfile;
    readonly uploadAvatar: UploadUserAvatar;
    readonly getUserUsage: GetUserUsage;
    readonly buyPlan: BuyPlan;
  };
  readonly fileSync: {
    readonly service: FileSyncService;
    readonly maxBlobBytes: number;
  };
  readonly live: {
    readonly activity: GetProjectWorkerActivity;
    readonly service: LiveService;
    readonly liveEventHub: LiveEventSubscriber;
  };
  // Задеплоенные статические сайты проектов (self-serve воркер-раннер, db/098).
  readonly site: {
    readonly storage: SiteArtifactStorage;
    readonly baseDomain: string;
    readonly maxSiteBytes: number;
    readonly publishSiteArtifact: PublishSiteArtifact;
    // Lookup проекта по его site_slug (db/100) — для заглушки «сайт в разработке» на
    // ещё-не-задеплоенном <site_slug>.<baseDomain>. null = слаг не принадлежит проекту.
    readonly lookupSiteSlug: (slug: string) => Promise<{ id: string; name: string } | null>;
  };
  // App-backend рантайм (SQLite-per-project, db/102): CRUD/auth-API для приложений проекта.
  // `runtime` — предсобранный appRuntimeRouter; диспатчим его вручную на site-поддоменах
  // (см. блок ниже), только когда у проекта есть активный бэкенд. `repository` — для гейта.
  readonly appBackend: {
    readonly repository: AppBackendRepository;
    readonly runtime: RequestHandler;
    readonly provision: ProvisionAppBackend;
    readonly getStatus: GetAppBackendStatus;
    readonly dashboard: ManageAppBackendData;
    readonly settings: ManageAppDashboardSettings;
    readonly queryLogs: QueryAppLogs;
    readonly authProviders: ManageAppAuthProviders;
  };
  // Трафик опубликованного приложения (db/137). `recordRuntime` — приём визитов на site-поддомене
  // (публично, диспатчим вручную ниже); `getAppTraffic` — чтение агрегатов в дашборде (cookie-auth).
  readonly appTraffic: {
    readonly getAppTraffic: GetAppTraffic;
    readonly recordRuntime: RequestHandler;
  };
  // Исходящие вебхуки проекта (db/138, срез 6 Integrations). Управление подписками (cookie-auth).
  readonly integrations: {
    readonly webhooks: ManageWebhooks;
  };
  // Правила «событие → действие» проекта (db/139, срез 8 Workflows). CRUD (cookie-auth).
  readonly automation: {
    readonly workflows: ManageWorkflows;
  };
  readonly repositoryCode: ManageProjectRepositoryCode;
  readonly chat: ChatRouterDeps;
  // Шаблоны задач пространства (db/187). Опционально — тестам не нужно.
  readonly workspaceTaskTemplates?: WorkspaceTaskTemplatesRouterDeps;
  readonly aiConversations: {
    readonly service: AiConversationService;
    readonly eventHub: AiConversationEventSubscriber;
  };
  readonly aiActionBatches: AiActionBatchRouterDeps;
  readonly projects: {
    readonly listProjects: ListProjects;
    readonly getProject: GetProject;
    readonly createProject: CreateProject;
    readonly updateProject: UpdateProject;
    readonly deleteProject: DeleteProject;
    readonly publishProject: PublishProject;
    readonly unpublishProject: UnpublishProject;
    readonly setPublicIndexing: SetPublicIndexing;
    readonly setPublicAppearance: SetPublicAppearance;
    readonly publicBoardCache?: PublicBoardSnapshotCache;
    readonly ensureAppRepo: EnsureProjectAppRepo;
    readonly createProjectRepo: CreateProjectRepo;
    readonly importProjectRepo: ImportProjectRepo;
    readonly projectImportAnalyzer: ProjectImportAnalyzer;
    readonly getProjectSite: GetProjectSite;
    readonly convertProjectToPlatformBackend: ConvertProjectToPlatformBackend;
    readonly launchProject: LaunchProject;
    readonly setProjectDispatcher: SetProjectDispatcher;
    readonly setMultiTaskWorker: SetProjectMultiTaskWorker;
    readonly setGroupHints: SetProjectGroupHints;
    readonly listDispatcherCandidates: ListDispatcherCandidates;
    readonly getWorkerOverview: GetProjectWorkerOverview;
    readonly setGitTokenDelegation: SetGitTokenDelegation;
    readonly listGitTokenAccessLog: ListGitTokenAccessLog;
    readonly gitTokenDelegations: GitTokenDelegationRepository;
    // UserRepository нужен для резолва displayName юзеров в access-log'е и
    // в `all`-блоке git-token-delegation.
    readonly users: UserRepository;
    // GithubTokenRepository — для резолва github-login'а каждого члена в UI
    // `all`-блока (owner видит «у кого подключён GH»).
    readonly githubTokens: GithubTokenRepository;
    // ProjectRepository.getById — нужен прямой lookup в GET-роуте делегации
    // (без обёртки use-case'а; чтение public-полей).
    readonly projects: ProjectRepository;
    // Пользовательские вью доски (Notion-style, db/103).
    readonly boardViews: BoardViewRepository;
    // Шаблоны задач (Notion Templates, db/108).
    readonly taskTemplates: TaskTemplateRepository;
    // Кастомные свойства задач (db/109) + tasks для IDOR-проверки value-роута.
    readonly taskProperties: TaskPropertyRepository;
    readonly tasks: TaskRepository;
    readonly taskVersions: TaskVersionRecorder;
    readonly reorderProjects: ReorderProjects;
    readonly toggleProjectFavorite: ToggleProjectFavorite;
    readonly reorderFavoriteProjects: ReorderFavoriteProjects;
    readonly listProjectCommits: ListProjectCommits;
    readonly getOrCreateInbox: GetOrCreateInbox;
    readonly listMembers: ListProjectMembers;
    readonly listSharedMembers: ListSharedMembers;
    readonly checkGitCollision: CheckGitCollision;
    readonly requestJoin: RequestProjectJoin;
    readonly resolveJoinRequest: ResolveProjectJoinRequest;
    readonly appUrl: string;
    readonly notifyProjectChanged: (projectId: string) => void;
    // Удаление кастомной колонки переселяет её задачи — доска должна перечитаться (db/154).
    readonly notifyTaskChanged: (projectId: string, extraUserIds?: readonly string[]) => void;
    readonly manageKanbanColumns: ManageKanbanColumns;
    // Deep-link авто-switch: при открытии проекта делает его пространство активным.
    readonly setActiveWorkspaceForProject: (userId: string, projectId: string) => Promise<void>;
    readonly members: ProjectMemberRepository;
    // Обложка проекта: то же локальное файловое хранилище, что и у аттачей задач + лимит.
    readonly coverStorage: AttachmentStorage;
    readonly maxCoverBytes: number;
    // Общий проект (db/182): какие задачи скрыты от человека правилами видимости.
    readonly hiddenTaskIds?: (
      userId: string,
      refs: ReadonlyArray<{ readonly projectId: string; readonly taskId: string }>,
    ) => Promise<ReadonlySet<string>>;
  };
  // «Доступ пространств» проекта (db/182).
  readonly projectSharing?: ManageProjectSharing;
  // Заметки на рабочем столе (приложение для Windows). Опционально — тестам не нужно.
  readonly desktopNotes?: DesktopNotesService;
  // ИИ-сводка «что сделано» на карточках полки «На утверждении» (db/186).
  readonly approvalSummary?: ApprovalSummaryRouterDeps;
  // Бюджеты воркера, маршрутизация моделей и аналитика эффективности (db/204).
  readonly workerBudget?: WorkerBudgetRouterDeps;
  // Зависимости задач (blocked_by) + автозапуск DAG-пайплайна (db/202).
  readonly taskDependencies?: TaskDependenciesRouterDeps;
  // Автоперевод описаний задач и комментариев с хэш-кэшем в БД (db/201).
  readonly translation?: TranslationRouterDeps;
  // ИИ-планировщик «Идея → план с графом задач» (DAG-декомпозиция + пакетное создание).
  readonly aiPlanner?: AiPlannerRouterDeps;
  // "Notifications on this device", Web Push (db/184). Optional: tests do not need it.
  readonly push?: {
    readonly manage: ManagePushSubscriptions;
    readonly tester: Pick<PushNotificationDispatcher, 'sendTest'>;
  };
  readonly workspaces: {
    readonly service: WorkspaceService;
    readonly projectAccess: ManageWorkspaceProjectAccess;
    readonly assigneeDigest: ManageWorkspaceAssigneeDigest;
    readonly bulkCommitSync: BulkSetWorkspaceCommitSync;
    readonly listCommitSyncProjects: ListWorkspaceCommitSyncProjects;
    readonly setCommitSyncProjects: SetWorkspaceCommitSyncProjects;
    // Кастомные колонки канбана на все проекты пространства (db/154).
    readonly bulkKanbanColumns: BulkManageWorkspaceKanbanColumns;
    // Рабочие Telegram-группы (db/181).
    readonly telegramGroups?: ManageTelegramWorkGroups;
    // Участники рабочих групп (db/191).
    readonly telegramGroupMembers?: Pick<SyncTelegramGroupMembers, 'summary'>;
    readonly neighborInvites?: {
      readonly list: ListWorkspaceInviteCandidates;
      readonly invite: InviteNeighbors;
    };
    readonly invites: {
      readonly create: CreateWorkspaceInvite;
    readonly manage: ManageWorkspaceInvite;
      readonly list: ListWorkspaceInvites;
      readonly delete: DeleteWorkspaceInvite;
    };
    readonly appUrl: string;
  };
  readonly activity: {
    readonly getFeed: GetActivityFeed;
    readonly workspaces: WorkspaceRepository;
    readonly users: UserRepository;
    readonly taskVersions: TaskVersionRepository;
    readonly tasks: TaskRepository;
  };
  readonly invites: {
    readonly getByToken: GetInviteByToken;
    readonly acceptWorkspace: AcceptWorkspaceInvite;
    readonly acceptProject: AcceptProjectInvite;
  };
  // Публичная доска (Publish to web, db/096) — анонимный доступ по slug, БЕЗ requireAuth.
  readonly public: {
    readonly getPublicBoard: GetPublicBoard;
    readonly getPublicRoadmap?: GetPublicRoadmap;
    readonly getPublicTaskDetail: GetPublicTaskDetail;
    readonly getPublicTaskAccess: GetPublicTaskAccess;
    readonly getPublicAttachment: GetPublicAttachment;
    // Дублировать публичную доску в аккаунт (authed POST /:slug/clone).
    readonly clonePublicBoard: ClonePublicBoard;
    // Для отдачи обложки-картинки опубликованной доски анониму (lookup проекта по slug).
    readonly projects: ProjectRepository;
    readonly coverStorage: AttachmentStorage;
    readonly snapshotCache?: PublicBoardSnapshotCache;
  };
  // Портал обращений клиентов (db/208): публичные формы + трекинг + настройки проекта.
  readonly intake?: {
    readonly manage: ManageIntakeForms;
    readonly submit: SubmitIntakeForm;
    readonly track: TrackIntakeSubmission;
    readonly rateLimiter: RateLimiter;
    readonly appUrl: string;
  };
  // Спринты и релизы проекта (db/206). Опционально — тестам без него не мешает.
  readonly milestones?: MilestonesRouterDeps;
  readonly siteEditor: {
    readonly service: SiteEditorService;
  };
  readonly telemetry: {
    readonly repo: ProductTelemetryRepository;
  };
  readonly search: {
    readonly searchTasks: SearchTasks;
  };
  readonly semanticSearch?: SemanticSearchAndAsk;
  readonly telegram: {
    readonly connect: ConnectTelegramAccount;
    readonly pairing: PairTelegramAccount;
    readonly status: GetTelegramStatus;
    readonly handler: HandleTelegramWebhook;
    readonly webhookSecret: string | null;
    readonly users: UserRepository;
  };
  // Подключение LLM-провайдера (подписка ChatGPT по коду) и шлюз для codex диспетчера.
  readonly llm: {
    readonly connections: LlmConnectionService;
    readonly settings: LlmSettingsService;
    readonly gateway: LlmGateway;
    readonly text: GenerateLlmText;
  };
  readonly admin: {
    readonly seo?: import('../application/seo/SeoService.js').SeoService;
    readonly getPlatformStats: GetPlatformStats;
    readonly listAllProjects: ListAllProjects;
    readonly listAllUsers: ListAllUsers;
    readonly updateUser: UpdateUserAsAdmin;
    readonly deleteUser: DeleteUserAsAdmin;
    readonly getUserDeletionPreview: GetUserDeletionPreview;
    readonly listUserProjectsWithDispatcher: ListUserProjectsWithDispatcher;
    readonly listUserProjectsWithFavorites: ListUserProjectsWithFavorites;
    readonly setUserProjectFavorite: SetUserProjectFavorite;
    readonly listAllSupportTickets: ListAllSupportTickets;
    readonly setSupportTicketStatus: SetSupportTicketStatus;
    readonly setUserPlanAsAdmin: SetUserPlanAsAdmin;
    readonly bulkSetPlan: import('../application/admin/BulkSetPlanAsAdmin.js').BulkSetPlanAsAdmin;
    readonly signOutEverywhere: import('../application/admin/SignOutUserEverywhere.js').SignOutUserEverywhere;
    readonly sendPasswordReset: import('../application/admin/SendPasswordResetAsAdmin.js').SendPasswordResetAsAdmin;
    readonly getUserOverview: import('../application/admin/GetAdminUserOverview.js').GetAdminUserOverview;
    readonly emailSender: EmailSender;
  };
  readonly finance: {
    readonly manageEmployees: ManageEmployees;
    readonly manageProjectFinance: ManageProjectFinance;
    readonly getProjectFinance: GetProjectFinance;
  };
  readonly timeTracking?: {
    readonly manage: ManageTimeTracking;
  };
  readonly notifications: {
    readonly resolveActiveWorkspace: import('../application/workspace/activeWorkspace.js').ResolveActiveWorkspace;
    readonly getProjectWorkspaceIds: (projectId: string) => Promise<readonly string[]>;
    readonly tasks: TaskRepository;
    readonly list: ListNotifications;
    readonly alerts: NotificationAlerts;
    readonly countUnread: CountUnreadNotifications;
    readonly markRead: MarkNotificationRead;
    readonly markAllRead: MarkAllNotificationsRead;
    readonly subscribe: (userId: string, fn: (n: NotificationEntity) => void) => () => void;
    readonly subscribeRealtime: (
      userId: string,
      fn: (e: RealtimeEvent) => void,
    ) => () => void;
    readonly projectNotifier: ProjectNotificationService;
  };
  readonly recentTaskViews: {
    readonly list: ListRecentTaskViews;
    readonly record: RecordTaskView;
  };
  readonly projectAnalytics: {
    readonly record: RecordProjectView;
    readonly getAnalytics: GetProjectViewsAnalytics;
    readonly getActivity: GetProjectActivity;
  };
  readonly help: {
    readonly submit: SubmitSupportTicket;
    readonly rateLimiter: RateLimiter;
  };
  readonly github: {
    readonly startDeviceFlow: StartDeviceFlow;
    readonly pollDeviceFlow: PollDeviceFlow;
    readonly disconnectGithub: DisconnectGithub;
    readonly listUserRepos: ListUserRepos;
    readonly tokens: GithubTokenRepository;
  };
  readonly secrets: {
    readonly putSecret: PutSecret;
    readonly getSecret: GetSecret;
    readonly deleteSecret: DeleteSecret;
    readonly listSecretKeys: ListSecretKeys;
  };
  readonly monitoring: {
    readonly listServers: ListServers;
    readonly manageServers: ManageServers;
    readonly queries: MonitoringQueries;
    readonly manageAlertRules: ManageAlertRules;
    readonly overview: GetMonitoringOverview;
    readonly alertCenter: GetAlertCenter;
    // AI-анализ мониторинга (db/063) — web-эндпоинты enqueue/long-poll/история.
    readonly analysisEnqueue: EnqueueMonitoringAnalysisJob;
    readonly analysisWaitFor: WaitForMonitoringAnalysisJob;
    readonly analysisHistory: ListServerAnalysisHistory;
  };
  readonly incidents?: {
    readonly manage: ManageIncidentPolicy;
  };
  readonly kb: {
    readonly initKbRepo: InitKbRepo;
    readonly connectKbRepo: ConnectKbRepo;
    readonly disconnectKb: DisconnectKb;
    readonly initLocalKb: InitLocalKb;
    readonly listKbDocuments: ListKbDocuments;
    readonly getKbDocument: GetKbDocument;
    readonly writeKbDocument: WriteKbDocument;
    readonly deleteKbDocument: DeleteKbDocument;
    readonly bulkCreateCredential: BulkCreateCredential;
  };
  readonly tasks: {
    readonly prepareTaskMerge: PrepareTaskMerge;
    readonly commitTaskMerge: CommitTaskMerge;
    readonly listTasks: ListTasks;
    readonly getTask: GetTask;
    readonly createTask: CreateTask;
    readonly updateTask: UpdateTask;
    readonly moveTask: MoveTask;
    // Приёмка (db/150): вернуть работу исполнителю с обязательным комментарием.
    readonly rejectTaskApproval: RejectTaskApproval;
    // Приёмка (db/150): исполнитель сам забирает задачу из очереди («случайно выполнил»).
    readonly withdrawTaskApproval: WithdrawTaskApproval;
    readonly deleteTask: DeleteTask;
    readonly listTrashedTasks: ListTrashedTasks;
    readonly restoreDeletedTask: RestoreDeletedTask;
    readonly purgeDeletedTask: PurgeDeletedTask;
    readonly getTaskVersions: GetTaskVersions;
    readonly getProjectTaskVersions: GetProjectTaskVersions;
    readonly restoreTaskVersion: RestoreTaskVersion;
    readonly linkCommit: LinkCommit;
    readonly unlinkCommit: UnlinkCommit;
    readonly listTaskCommits: ListTaskCommits;
    readonly syncTaskCommits: SyncTaskCommits;
    readonly uploadAttachment: UploadTaskAttachment;
    readonly deleteAttachment: DeleteTaskAttachment;
    readonly listAttachments: ListTaskAttachments;
    readonly getAttachment: GetTaskAttachment;
    // Секрет для проверки подписанных URL картинок-вложений (письмо/Telegram, без сессии).
    readonly signingSecret: string;
    readonly listComments: ListTaskComments;
    readonly acknowledgeComment: AcknowledgeTaskComment;
    readonly createComment: CreateTaskComment;
    readonly updateComment: UpdateTaskComment;
    readonly deleteComment: DeleteTaskComment;
    readonly requestRalphCancel: RequestRalphCancel;
    readonly revokeRalphCancel: RevokeRalphCancel;
    readonly exportDigest: ExportTasksDigest;
    readonly maxAttachmentBytes: number;
    readonly notifyTaskChanged: (projectId: string, extraUserIds?: readonly string[]) => void;
    readonly notifyCommentAdded: (
      projectId: string,
      taskId: string,
      commentId: string,
      ownerUserId: string,
      actorKind?: 'user' | 'agent' | 'system',
      agentName?: string | null,
    ) => void;
    readonly notifyStatusChanged: (
      projectId: string,
      taskId: string,
      oldStatus: string,
      newStatus: string,
      actorUserId: string,
    ) => void;
    readonly tasks: TaskRepository;
    readonly maybeReopenForClarification: MaybeReopenForClarification;
    readonly broadcastTelegram: BroadcastTelegramNotificationByTask;
    readonly dispatchCommentNotifications: DispatchCommentNotifications;
    readonly getCommentNotifications: GetCommentNotifications;
    readonly listCommentNotifyCandidates: ListCommentNotifyCandidates;
    readonly projectRepo: ProjectRepository;
  };
  readonly digest: {
    readonly get: GetDigestSettings;
    readonly save: SaveDigestSettings;
    readonly sendNow: TriggerDailyDigestNow;
  };
  // Личная статистика caller'а (счётчик «выполнено сегодня» в интерфейсе).
  readonly meStats: {
    readonly countMyCompletedToday: CountMyCompletedToday;
    readonly getMyCompletedStats: GetMyCompletedStats;
    readonly listUnreadTasks: ListUnreadTasks;
  };
  readonly assignees: {
    readonly listAssignedToMe: ListTasksAssignedToMe;
    readonly listAssignedToOthers: ListTasksAssignedToOthers;
    readonly listPersonalOfColleagues: ListPersonalTasksOfColleagues;
    readonly listMemberTasksForLead: ListMemberTasksForLead;
    readonly listApprovalQueue: ListApprovalQueue;
    readonly listAwaitingMyReply: ListTasksAwaitingMyReply;
    readonly getInboxOverview: GetInboxOverview;
    readonly assignToProject: MoveTaskToProject;
    readonly changeAssignee: ChangeTaskAssignee;
  };
  readonly agent: {
    readonly createAgentToken: CreateAgentToken;
    readonly listAgentTokens: ListAgentTokens;
    readonly revokeAgentToken: RevokeAgentToken;
    readonly authenticateAgentToken: AuthenticateAgentToken;
    readonly issueWorkerCapability: IssueProjectWorkerCapability;
    readonly revokeWorkerCapability: RevokeProjectWorkerCapability;
    readonly getAgentCredential: GetAgentCredential;
    readonly getAgentTask: GetAgentTask;
    readonly createAgentCredential: CreateAgentCredential;
    readonly requestDeviceCode: RequestAgentDeviceCode;
    readonly approveDeviceCode: ApproveAgentDeviceCode;
    readonly pollDeviceToken: PollAgentDeviceToken;
    readonly getDeviceCodeInfo: GetAgentDeviceCodeInfo;
    // Переиспользуемые порты для agent API
    readonly listProjects: ListProjects;
    readonly createProjectWithGit: CreateProjectWithGit;
    readonly updateProject: UpdateProject;
    readonly listUserRepos: ListUserRepos;
    readonly listKbDocuments: ListKbDocuments;
    readonly listTasks: ListTasks;
    readonly createTask: CreateTask;
    readonly createComment: CreateTaskComment;
    readonly listTaskCommentsForAgent: ListTaskCommentsForAgent;
    readonly moveTask: MoveTask;
    readonly linkCommit: LinkCommit;
    readonly writeKbDocument: WriteKbDocument;
    // AI prompt-improvement (см. spec 2026-05-28-ai-prompt-improvement-design.md)
    readonly enqueueAiPromptJob: EnqueueAiPromptJob;
    readonly waitForAiPromptJob: WaitForAiPromptJob;
    readonly dispatchSignals?: import('../application/agent/DispatchSignals.js').DispatchSignals;
    readonly listPendingAiPromptJobs: ListPendingAiPromptJobs;
    readonly claimAiPromptJob: ClaimAiPromptJob;
    readonly completeAiPromptJob: CompleteAiPromptJob;
    readonly getAiPromptKbBundle: GetAiPromptKbBundle;
    // AI-анализ мониторинга (db/063) — dispatcher poll/claim/complete (Bearer).
    readonly listPendingMonitoringAnalysisJobs: ListPendingMonitoringAnalysisJobs;
    readonly claimMonitoringAnalysisJob: ClaimMonitoringAnalysisJob;
    readonly completeMonitoringAnalysisJob: CompleteMonitoringAnalysisJob;
    readonly listPendingCommitSyncJobs: ListPendingCommitSyncJobs;
    readonly claimCommitSyncJob: ClaimCommitSyncJob;
    readonly completeCommitSyncJob: CompleteCommitSyncJob;
    readonly dispatchAllowed: CheckDispatchAllowed;
    readonly evaluateWorkerBudgetGuard?: EvaluateWorkerBudgetGuard;
    readonly ackRalphCancel: AckRalphCancel;
    readonly checkRepoUsage: CheckRepoUsage;
    readonly requestRepoAccess: RequestRepoAccess;
    readonly initLocalKb: InitLocalKb;
    // Расширенный набор agent-операций (MCP 0.10): чтение/удаление KB, правка/удаление
    // задач, коммиты, проект/участники/поиск, финансы.
    readonly updateTask: UpdateTask;
    readonly deleteTask: DeleteTask;
    readonly listTaskCommits: ListTaskCommits;
    readonly syncTaskCommits: SyncTaskCommits;
    readonly searchTasks: SearchTasks;
    readonly getProject: GetProject;
    readonly listProjectMembers: ListProjectMembers;
    readonly getKbDocument: GetKbDocument;
    readonly deleteKbDocument: DeleteKbDocument;
    readonly getProjectFinance: GetProjectFinance;
    readonly manageProjectFinance: ManageProjectFinance;
    readonly getMyAccount: GetMyAccount;
    readonly deleteProject: DeleteProject;
    readonly listMyDispatchedProjects: ListMyDispatchedProjects;
    readonly getDispatchChanges: GetDispatchChanges;
    readonly getDispatchedProjectsSignature: GetDispatchedProjectsSignature;
    // Автоматизация проектов (см. план virtual-exploring-pascal.md).
    readonly getAutomationConfig: GetAutomationConfig;
    readonly saveAutomationConfig: SaveAutomationConfig;
    readonly runCommitSyncNow: RunCommitSyncNow;
    readonly getAutomationForDispatcher: GetAutomationForDispatcher;
    readonly recordAutomationTask: RecordAutomationTask;
    readonly ingestAgentSnapshot: IngestAgentSnapshot;
    readonly listMonitoredServers: ListMonitoredServers;
    readonly setProjectDispatcher: SetProjectDispatcher;
    readonly getDelegatedGitToken: GetDelegatedGitToken;
    readonly rateLimiter: RateLimiter;
    readonly dispatchCommentNotifications: DispatchCommentNotifications;
    readonly sendTelegramNotification: SendAgentTelegramNotification;
    readonly broadcastTelegramByTask: BroadcastTelegramNotificationByTask;
    readonly authorizeAgentNotification: AuthorizeAgentNotification;
    readonly notifyIncidentGroup?: NotifyIncidentGroup;
    readonly projects: ProjectRepository;
  };
};

// Возвращаем не только app, но и upgrade-handler — index.ts вешает его на server
// для HMR WebSocket'а Vite (без этого HMR через Express'овый dev-gateway не работает).
export type CreatedApp = {
  readonly app: Express;
  readonly devProxyUpgrade: ProxyRequestHandler['upgrade'] | null;
};

// HTML-заглушка сайта-результата, пока воркер ничего не задеплоил (db/100). Self-contained,
// без CDN. Экранируем имя проекта. Ссылка «Открыть проект» ведёт на доску в приложении.
function siteInDevelopmentHtml(projectName: string, projectId: string): string {
  const esc = (s: string): string =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const name = esc(projectName);
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${name} — сайт в разработке</title>
<style>
  :root{color-scheme:light dark}
  *{box-sizing:border-box}
  body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:24px;
    font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Ubuntu,sans-serif;
    background:#f7f7f5;color:#1f2328}
  @media(prefers-color-scheme:dark){body{background:#191919;color:#e7e7e7}}
  .card{max-width:520px;width:100%;text-align:center}
  .badge{display:inline-block;font-size:12px;font-weight:600;letter-spacing:.04em;
    text-transform:uppercase;color:#2383e2;background:rgba(35,131,226,.12);
    padding:6px 12px;border-radius:999px;margin-bottom:20px}
  h1{font-size:26px;margin:0 0 10px;font-weight:700}
  p{margin:0 auto 8px;color:#6b6f76;max-width:44ch}
  @media(prefers-color-scheme:dark){p{color:#a0a0a0}}
  .hint{margin-top:18px;font-size:14px}
  a.btn{display:inline-block;margin-top:24px;padding:10px 18px;border-radius:8px;
    background:#2383e2;color:#fff;text-decoration:none;font-weight:500;font-size:14px}
  a.btn:hover{background:#1a6fc4}
</style></head>
<body><div class="card">
  <div class="badge">Сайт в разработке</div>
  <h1>${name}</h1>
  <p>Здесь появится сайт-результат вашего проекта.</p>
  <p class="hint">Опишите задачу воркеру в проекте — он соберёт сайт и задеплоит его сюда.</p>
  <a class="btn" href="https://projectsflow.ru/projects/${esc(projectId)}">Открыть проект</a>
</div></body></html>`;
}

export function createApp(deps: AppDeps): CreatedApp {
  const app = express();

  app.disable('x-powered-by');
  // Avoid hashing JSON responses into weak ETags on no-store API endpoints (serve-static still
  // computes its own ETags for static assets independently).
  app.set('etag', false);
  trustLocalProxy(app);
  app.use(securityHeaders(deps.site.baseDomain));
  // LLM-шлюз для codex диспетчера — ДО общего express.json: codex шлёт всю историю сессии,
  // тело быстро перерастает лимит 256kb. Свой raw-парсер и Bearer-авторизация внутри.
  app.use(
    '/api/agent',
    llmGatewayRouter({
      authenticate: deps.agent.authenticateAgentToken,
      gateway: deps.llm.gateway,
      text: deps.llm.text,
      tasks: deps.projects.tasks,
      spend: deps.aiSpend,
    }),
  );
  // Отчёты об ошибках программ — до общего express.json: хвост лога больше 256 КБ.
  if (deps.appErrors) {
    app.use('/api/app-errors', appErrorIngestRouter(deps.appErrors));
    app.use('/api/agent/app-errors', appErrorAgentRouter(deps.appErrors, deps.agent.authenticateAgentToken));
  }
  // Speech to text and text jobs take large bodies, so their routers parse them only after
  // authentication; everything else gets the small common limit here.
  app.use(commonJsonBody);
  app.use(cookieParser());

  // App-backend рантайм: на site-поддомене <slug>.<baseDomain> запросы /api/auth/* и /api/data/*
  // обслуживает приложение проекта (Bearer-токены его конечных пользователей), НЕ платформенный
  // API. Диспатчим ДО csrfOriginGuard/платформенного /api — это отдельный origin с Bearer-авторизацией,
  // cookie-CSRF-гейт к нему неприменим. Гейт: host — валидный site-поддомен + у проекта активный
  // бэкенд. Иначе next() → обычный пайплайн (главный домен и доски не затрагиваются).
  {
    const siteBase = deps.site.baseDomain;
    const RESERVED_APP_SUB = new Set(['www', 'api', 'app']);
    app.use((req, res, next) => {
      if (!req.path.startsWith('/api/auth/') && !req.path.startsWith('/api/data/')) return next();
      const host = req.hostname;
      if (host === siteBase || !host.endsWith(`.${siteBase}`)) return next();
      const label = host.slice(0, host.length - siteBase.length - 1);
      if (!label || label.includes('.') || RESERVED_APP_SUB.has(label) || !/^[a-z0-9-]+$/.test(label)) {
        return next();
      }
      void (async () => {
        const proj = await deps.site.lookupSiteSlug(label).catch(() => null);
        if (!proj) return next();
        const backend = await deps.appBackend.repository.getByProject(proj.id).catch(() => null);
        if (!backend || backend.status !== 'active') return next();
        (req as Request & { appProjectId?: string }).appProjectId = proj.id;
        deps.appBackend.runtime(req, res, next);
      })().catch(next);
    });
  }

  // Приём аналитики трафика опубликованного сайта (db/137): POST /api/_analytics/visit на
  // site-поддомене <slug>.<baseDomain>. Публично, БЕЗ cookie/CSRF — это beacon чужого origin.
  // В отличие от app-runtime не требует активного бэкенда: обычный статический сайт тоже считаем.
  // Гейт: валидный site-поддомен + slug принадлежит проекту. Анти-абьюз (rate-limit + дневной
  // потолок по project_id) — внутри RecordAppVisit, т.к. эндпоинт неаутентифицирован.
  {
    const siteBase = deps.site.baseDomain;
    const RESERVED_APP_SUB = new Set(['www', 'api', 'app']);
    app.use((req, res, next) => {
      if (!req.path.startsWith('/api/_analytics/')) return next();
      const host = req.hostname;
      if (host === siteBase || !host.endsWith(`.${siteBase}`)) return next();
      const label = host.slice(0, host.length - siteBase.length - 1);
      if (!label || label.includes('.') || RESERVED_APP_SUB.has(label) || !/^[a-z0-9-]+$/.test(label)) {
        return next();
      }
      void (async () => {
        const proj = await deps.site.lookupSiteSlug(label).catch(() => null);
        if (!proj) return next();
        (req as Request & { appProjectId?: string }).appProjectId = proj.id;
        deps.appTraffic.recordRuntime(req, res, next);
      })().catch(next);
    });
  }

  // CSRF-origin-гейт до любых мутирующих роутов: блокирует cookie-авторизованные
  // POST/PATCH/DELETE, пришедшие не с same-origin (в т.ч. с недоверенных поддоменов).
  // Bearer/agent-запросы не затрагивает — см. csrfOriginGuard. Ставим на /api, чтобы
  // не мешать статике/SPA-навигации.
  app.use('/api', csrfOriginGuard(config.session.cookieName));

  // Default private, no-store on dynamic /api responses. Public boards, attachments, avatars,
  // and SSE endpoints override with their own Cache-Control headers.
  app.use('/api', (req, res, next) => {
    if (
      !req.path.startsWith('/public/') &&
      !req.path.startsWith('/attachments/') &&
      !req.path.startsWith('/avatars/')
    ) {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    next();
  });

  // Open per-request memo BEFORE session/workspace resolution so sessionFromCookie and
  // workspaceScope can seed user/admin/workspace lookups for downstream checks (GET/HEAD only).
  if (deps.requestMemoScope) app.use(deps.requestMemoScope);

  // Каждый запрос проходит через session-resolver. Не делает auth обязательным —
  // только прикладывает req.user, если cookie валиден.
  app.use(sessionFromCookie(deps.auth.getCurrentUser));
  // Развёрнутая заметка (приложение для Windows): комментарии и файлы задачи по токену аккаунта.
  app.use(accountTokenOnTaskPaths(deps.agent.authenticateAgentToken));
  if (deps.workspaceScope) app.use('/api', deps.workspaceScope);
  if (deps.requestTabScope) app.use('/api', deps.requestTabScope);
  if (deps.antiClone) {
    app.use('/api', antiCloneGuard(deps.antiClone));
    app.use('/api/security', securityCheckRouter(deps.antiClone));
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  if (deps.deployment) app.use('/api/platform/deployment', deploymentRouter(deps.deployment));

  // Публичные one-click страницы действий из писем-сводок (авторизация по opaque-токену).
  app.use('/api/email-actions', emailActionsRouter(deps.emailActions));
  // Публичная отписка от рассылок (авторизация подписанным токеном из письма).
  app.use('/api/mailing/unsubscribe', mailingUnsubscribeRouter(deps.mailing));
  app.use(
    '/api/telegram-digest-actions',
    telegramDigestActionsRouter(deps.telegramDigestActions),
  );

  app.use(
    '/api/auth',
    authRouter({
      register: deps.auth.register,
      login: deps.auth.login,
      logout: deps.auth.logout,
      impersonation: deps.auth.impersonation,
      requestPasswordReset: deps.auth.requestPasswordReset,
      resetPassword: deps.auth.resetPassword,
      updateProfile: deps.user.updateProfile,
      uploadAvatar: deps.user.uploadAvatar,
      getUserUsage: deps.user.getUserUsage,
      buyPlan: deps.user.buyPlan,
      // Шарим тот же агентский лимитер: процесс single-PM2, ключи изолированы префиксом.
      rateLimiter: deps.agent.rateLimiter,
    }),
  );

  app.use(
    '/api/projects',
    projectsRouter({
      ...deps.projects,
      notifier: deps.notifications.projectNotifier,
    }),
  );
  app.use('/api/workspaces', workspacesRouter(deps.workspaces));
  app.use('/api/telemetry', telemetryRouter(deps.telemetry));
  app.use(
    '/api/workspaces/:workspaceId/feed',
    activityFeedRouter({
      getFeed: deps.activity.getFeed,
      workspaces: deps.activity.workspaces,
      users: deps.activity.users,
      taskVersions: deps.activity.taskVersions,
      tasks: deps.activity.tasks,
    }),
  );
  // Чат пространства — тот же префикс, подпути /:workspaceId/chat/... (не пересекаются с workspaces).
  app.use('/api/workspaces', chatRouter(deps.chat));
  // Шаблоны задач пространства — подпути /:workspaceId/task-templates.
  if (deps.workspaceTaskTemplates) {
    app.use('/api/workspaces', workspaceTaskTemplatesRouter(deps.workspaceTaskTemplates));
  }
  // Долговечные личные и проектные ИИ-чаты. Отдельный контур от коротких
  // ai-prompt-jobs: история сообщений не очищается вместе с очередью воркера.
  if (deps.imageGeneration) {
    app.use('/api/ai/image-jobs', imageGenerationRouter(deps.imageGeneration, deps.aiSpend, deps.agent.authenticateAgentToken));
    app.use('/api/agent/image-jobs', imageGenerationAgentRouter(deps.imageGeneration, deps.agent.authenticateAgentToken));
  }
  // Текстовый шлюз Codex (пара к image-jobs): очередь ai_prompt_jobs, mode='text'.
  app.use('/api/ai/text-jobs', aiTextJobsRouter({
    textSources: config.textSources,
    enqueueAiPromptJob: deps.agent.enqueueAiPromptJob,
    waitForAiPromptJob: deps.agent.waitForAiPromptJob,
    authenticate: deps.agent.authenticateAgentToken,
    spend: deps.aiSpend,
  }));
  if (deps.voiceTranscriber) {
    const sttRouter = voiceTranscriptionRouter(deps.voiceTranscriber, deps.aiSpend, deps.agent.authenticateAgentToken);
    app.use(['/api/ai/stt', '/api/ai/transcribe', '/api/agent/stt', '/api/agent/transcribe'], sttRouter);
  }
  app.use('/api/ai', aiConversationRouter(deps.aiConversations));
  // Журнал батчей действий ассистента: серверная идемпотентность плана и Undo,
  // переживающий перезагрузку вкладки.
  app.use('/api/ai', aiActionBatchRouter(deps.aiActionBatches));
  app.use('/api/projects', projectStudioConversationRouter(deps.aiConversations));
  app.use('/api/integrations/github', githubRouter(deps.github));
  app.use('/api/projects/:projectId/secrets', secretsRouter(deps.secrets));
  app.use('/api/projects/:projectId/monitoring', monitoringRouter(deps.monitoring));
  if (deps.incidents) {
    app.use('/api/projects', incidentsRouter(deps.incidents));
  }
  app.use(
    '/api/monitoring',
    monitoringOverviewRouter({ overview: deps.monitoring.overview, alertCenter: deps.monitoring.alertCenter }),
  );
  app.use(
    '/api/monitoring',
    monitoringAnalysisRouter({
      enqueue: deps.monitoring.analysisEnqueue,
      waitFor: deps.monitoring.analysisWaitFor,
      history: deps.monitoring.analysisHistory,
    }),
  );
  app.use(
    '/api/projects/:projectId/kb',
    kbRouter({ ...deps.kb, notifier: deps.notifications.projectNotifier }),
  );
  // Проверка дубликатов задачи до tasksRouter (POST /:projectId/tasks/check-duplicates).
  if (deps.semanticSearch) {
    app.use('/api/projects', taskDuplicatesRouter({ service: deps.semanticSearch }));
  }
  app.use(
    '/api/projects/:projectId/tasks',
    tasksRouter({
      ...deps.tasks,
      notifier: deps.notifications.projectNotifier,
      assignToProject: deps.assignees.assignToProject,
      changeAssignee: deps.assignees.changeAssignee,
    }),
  );
  // LIVE-вкладка (cookie requireAuth + requireProjectAccess внутри): read + SSE /stream.
  // Пути роутера начинаются с /:projectId/tasks/:taskId/live/... — маунт под /api/projects
  // ПОСЛЕ tasksRouter (несовпавшие /live/* пути проваливаются сюда).
  app.use(
    '/api/projects',
    liveUserRouter({
      service: deps.live.service,
      liveEventHub: deps.live.liveEventHub,
      activity: deps.live.activity,
    }),
  );
  // ИИ-сводка «что сделано» для полки «На утверждении»: /:projectId/tasks/:taskId/approval-summary.
  if (deps.approvalSummary) app.use('/api/projects', approvalSummaryRouter(deps.approvalSummary));
  // Лимиты бюджета воркера и аналитика эффективности: /:projectId/worker-budget, /:projectId/worker-analytics.
  if (deps.workerBudget) app.use('/api/projects', workerBudgetRouter(deps.workerBudget));
  // Зависимости задач (db/202): /:projectId/dependencies и /:projectId/tasks/:taskId/dependencies/*.
  if (deps.taskDependencies) app.use('/api/projects', taskDependenciesRouter(deps.taskDependencies));
  // Автоперевод описаний задач и комментариев (db/201): /:projectId/tasks/:taskId/translate.
  if (deps.translation) app.use('/api/projects', translationRouter(deps.translation));
  // ИИ-планировщик «Идея → план с графом задач»: /:projectId/ai/plan-idea(+/apply).
  if (deps.aiPlanner) app.use('/api/projects', aiPlannerRouter(deps.aiPlanner));
  // Настройки дайджеста проекта: Telegram-группа + ежедневная сводка.
  app.use('/api/projects', digestRouter(deps.digest));
  // «Доступ пространств» проекта (db/182).
  if (deps.projectSharing) app.use('/api/projects', projectWorkspaceAccessRouter({ manage: deps.projectSharing }));
  app.use('/api/assignees', taskAssigneesRouter(deps.assignees));
  app.use('/api/me', meStatsRouter(deps.meStats));
  if (deps.desktopNotes) {
    app.use(
      '/api/desktop-notes',
      desktopNotesRouter({ service: deps.desktopNotes, authenticate: deps.agent.authenticateAgentToken }),
    );
  }
  if (deps.push) app.use('/api/push', pushRouter(deps.push));
  app.use('/api/search', searchRouter(deps.search));
  if (deps.semanticSearch) {
    app.use('/api/semantic', semanticSearchRouter({ service: deps.semanticSearch }));
  }
  app.use('/api/admin/llm', llmAdminRouter(deps.llm));
  app.use('/api/admin/mailings', adminMailingRouter(deps.mailing));
  if (deps.admin.seo) app.use('/api/admin/seo', seoRouter(deps.admin.seo));
  app.use('/api/admin', adminRouter(deps.admin));
  app.use('/api/employees', employeesRouter({ manage: deps.finance.manageEmployees }));
  app.use(
    '/api/projects/:projectId/finance',
    financeRouter({
      getFinance: deps.finance.getProjectFinance,
      manage: deps.finance.manageProjectFinance,
    }),
  );
  if (deps.timeTracking) {
    app.use('/api', timeTrackingRouter({ manage: deps.timeTracking.manage }));
  }
  app.use('/api/attachments', attachmentBinaryRouter(deps.tasks));
  // Аватары пользователей (тот же файловый storage, что и аттачи). Served-URL вида
  // /api/avatars/:userId/:file сам кодирует storage-key.
  app.use('/api/avatars', avatarRouter({ storage: deps.chat.storage }));
  app.use('/api/inbox', inboxRouter({ getOrCreateInbox: deps.projects.getOrCreateInbox }));
  app.use(
    '/api/me/telegram',
    meTelegramRouter({
      connect: deps.telegram.connect,
      pairing: deps.telegram.pairing,
      rateLimiter: deps.agent.rateLimiter,
      status: deps.telegram.status,
      users: deps.telegram.users,
    }),
  );
  app.use(
    '/api/me/notification-prefs',
    meNotificationPrefsRouter({
      users: deps.telegram.users,
      members: deps.projects.members,
    }),
  );
  app.use(
    '/api/me/kanban-colors',
    meKanbanColorsRouter({ users: deps.telegram.users }),
  );
  app.use(
    '/api/me/ui-prefs',
    meUiPrefsRouter({ users: deps.telegram.users }),
  );
  app.use(
    '/api/me/locale',
    meLocaleRouter({ users: deps.telegram.users }),
  );
  app.use(
    '/api/me/shared-members',
    sharedMembersRouter({ listSharedMembers: deps.projects.listSharedMembers }),
  );
  app.use(
    '/api/telegram/webhook',
    telegramWebhookRouter({
      handler: deps.telegram.handler,
      secretToken: deps.telegram.webhookSecret,
    }),
  );
  // Invites: GET — anon-доступ; POST /:token/accept — внутри router'а через requireAuth.
  app.use('/api/invites', invitesRouter({
    getByToken: deps.invites.getByToken,
    acceptWorkspace: deps.invites.acceptWorkspace,
    acceptProject: deps.invites.acceptProject,
  }));
  // Публичная доска (Publish to web, db/096) — анонимный доступ по slug, БЕЗ requireAuth.
  app.use('/api/public/boards', publicBoardRouter(deps.public));
  // Портал обращений клиентов (db/208): анонимные формы, трекинг, виджет + CRUD в проекте.
  if (deps.intake) {
    app.use('/api/public/intake', publicIntakeRouter(deps.intake));
    app.use('/api/projects', projectIntakeRouter({ manage: deps.intake.manage }));
  }
  if (deps.translation) app.use('/api/public/boards', publicTranslationRouter(deps.translation));
  app.use('/api/notifications', notificationsRouter(deps.notifications));
  app.use('/api/recent-task-views', recentTaskViewsRouter(deps.recentTaskViews));
  app.use('/api/projects', projectAnalyticsRouter(deps.projectAnalytics));
  app.use('/api/projects', appBackendRouter({
    getStatus: deps.appBackend.getStatus,
    dashboard: deps.appBackend.dashboard,
    settings: deps.appBackend.settings,
    queryLogs: deps.appBackend.queryLogs,
    authProviders: deps.appBackend.authProviders,
  }));
  app.use('/api/projects', appTrafficRouter({ getAppTraffic: deps.appTraffic.getAppTraffic }));
  app.use('/api/projects', integrationsRouter({ webhooks: deps.integrations.webhooks }));
  app.use('/api/projects', workflowRouter({ workflows: deps.automation.workflows }));
  app.use('/api/projects', repositoryCodeRouter({ repositoryCode: deps.repositoryCode }));
  app.use('/api/projects', siteEditorRouter({ service: deps.siteEditor.service }));
  if (deps.milestones) {
    app.use('/api/projects', milestonesRouter(deps.milestones));
  }
  // Чат-виджет: обращения в поддержку (POST /api/help/contact-support). Без requireAuth —
  // форма доступна и анонимам с лендинга (см. help/routes.ts).
  app.use('/api', buildHelpRouter(deps.help));

  // Agent tokens management (session-auth)
  app.use(
    '/api/agent/tokens',
    agentTokensRouter({
      create: deps.agent.createAgentToken,
      list: deps.agent.listAgentTokens,
      revoke: deps.agent.revokeAgentToken,
    }),
  );
  // Agent device-flow endpoints (mixed anon + session-auth, см. deviceRoutes.ts).
  // Маунт раньше agentApiRouter, чтобы /api/agent/device/* не проходил через Bearer-auth.
  app.use(
    '/api/agent/device',
    agentDeviceRouter({
      request: deps.agent.requestDeviceCode,
      approve: deps.agent.approveDeviceCode,
      poll: deps.agent.pollDeviceToken,
      info: deps.agent.getDeviceCodeInfo,
      rateLimiter: deps.agent.rateLimiter,
    }),
  );

  // Agent API endpoints (Bearer-auth) — все ответы НЕ кэшируются edge'ом/CDN.
  // Гипотеза по баг-репорту bug-comments-endpoint-transient-404.md (#5): кратко
  // закэшированный 404 на CDN продолжает выдавать 404 до истечения TTL. Любые
  // /api/agent/* — это agent-API, кэшировать на edge нельзя в принципе.
  app.use('/api/agent', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, private');
    next();
  });
  // Отдельная очередь долговечных ИИ-чатов. Маунт раньше общего agent router,
  // чтобы неизвестный для него путь не маскировал dedicated worker endpoints.
  app.use(
    '/api/agent',
    aiConversationAgentRouter({
      authenticate: deps.agent.authenticateAgentToken,
      service: deps.aiConversations.service,
    }),
  );
  app.use(
    '/api/agent',
    agentApiRouter({
      authenticate: deps.agent.authenticateAgentToken,
      issueWorkerCapability: deps.agent.issueWorkerCapability,
      revokeWorkerCapability: deps.agent.revokeWorkerCapability,
      listProjects: deps.agent.listProjects,
      createProjectWithGit: deps.agent.createProjectWithGit,
      updateProject: deps.agent.updateProject,
      listUserRepos: deps.agent.listUserRepos,
      listKbDocuments: deps.agent.listKbDocuments,
      getCredential: deps.agent.getAgentCredential,
      createCredential: deps.agent.createAgentCredential,
      listTasks: deps.agent.listTasks,
      getTask: deps.agent.getAgentTask,
      createTask: deps.agent.createTask,
      createComment: deps.agent.createComment,
      listTaskCommentsForAgent: deps.agent.listTaskCommentsForAgent,
      moveTask: deps.agent.moveTask,
      linkCommit: deps.agent.linkCommit,
      writeKbDocument: deps.agent.writeKbDocument,
      dispatchSignals: deps.agent.dispatchSignals,
      listPendingAiPromptJobs: deps.agent.listPendingAiPromptJobs,
      claimAiPromptJob: deps.agent.claimAiPromptJob,
      completeAiPromptJob: deps.agent.completeAiPromptJob,
      getAiPromptKbBundle: deps.agent.getAiPromptKbBundle,
      enqueueAiPromptJob: deps.agent.enqueueAiPromptJob,
      waitForAiPromptJob: deps.agent.waitForAiPromptJob,
      listPendingMonitoringAnalysisJobs: deps.agent.listPendingMonitoringAnalysisJobs,
      claimMonitoringAnalysisJob: deps.agent.claimMonitoringAnalysisJob,
      completeMonitoringAnalysisJob: deps.agent.completeMonitoringAnalysisJob,
      listPendingCommitSyncJobs: deps.agent.listPendingCommitSyncJobs,
      claimCommitSyncJob: deps.agent.claimCommitSyncJob,
      completeCommitSyncJob: deps.agent.completeCommitSyncJob,
      dispatchAllowed: deps.agent.dispatchAllowed,
      ...(deps.agent.evaluateWorkerBudgetGuard
        ? { evaluateWorkerBudgetGuard: deps.agent.evaluateWorkerBudgetGuard }
        : {}),
      uploadTaskAttachment: deps.tasks.uploadAttachment,
      listTaskAttachments: deps.tasks.listAttachments,
      getTaskAttachment: deps.tasks.getAttachment,
      maxAttachmentBytes: deps.tasks.maxAttachmentBytes,
      ackRalphCancel: deps.agent.ackRalphCancel,
      checkRepoUsage: deps.agent.checkRepoUsage,
      requestRepoAccess: deps.agent.requestRepoAccess,
      initLocalKb: deps.agent.initLocalKb,
      updateTask: deps.agent.updateTask,
      deleteTask: deps.agent.deleteTask,
      listTaskCommits: deps.agent.listTaskCommits,
      syncTaskCommits: deps.agent.syncTaskCommits,
      searchTasks: deps.agent.searchTasks,
      getProject: deps.agent.getProject,
      listProjectMembers: deps.agent.listProjectMembers,
      getKbDocument: deps.agent.getKbDocument,
      deleteKbDocument: deps.agent.deleteKbDocument,
      getProjectFinance: deps.agent.getProjectFinance,
      manageProjectFinance: deps.agent.manageProjectFinance,
      getMyAccount: deps.agent.getMyAccount,
      deleteProject: deps.agent.deleteProject,
      listMyDispatchedProjects: deps.agent.listMyDispatchedProjects,
      getDispatchChanges: deps.agent.getDispatchChanges,
      getDispatchedProjectsSignature: deps.agent.getDispatchedProjectsSignature,
      getAutomationForDispatcher: deps.agent.getAutomationForDispatcher,
      recordAutomationTask: deps.agent.recordAutomationTask,
      ingestAgentSnapshot: deps.agent.ingestAgentSnapshot,
      listMonitoredServers: deps.agent.listMonitoredServers,
      setProjectDispatcher: deps.agent.setProjectDispatcher,
      getDelegatedGitToken: deps.agent.getDelegatedGitToken,
      rateLimiter: deps.agent.rateLimiter,
      notifier: deps.notifications.projectNotifier,
      notifyTaskChanged: deps.tasks.notifyTaskChanged,
      notifyCommentAdded: deps.tasks.notifyCommentAdded,
      notifyStatusChanged: deps.tasks.notifyStatusChanged,
      taskRepo: deps.tasks.tasks,
      maybeReopenForClarification: deps.tasks.maybeReopenForClarification,
      dispatchCommentNotifications: deps.agent.dispatchCommentNotifications,
      sendTelegramNotification: deps.agent.sendTelegramNotification,
      broadcastTelegramByTask: deps.agent.broadcastTelegramByTask,
      authorizeAgentNotification: deps.agent.authorizeAgentNotification,
      ...(deps.agent.notifyIncidentGroup ? { notifyIncidentGroup: deps.agent.notifyIncidentGroup } : {}),
      projects: deps.agent.projects,
      users: deps.telegram.users,
    }),
  );

  // file-sync (Bearer-auth, тот же что у agentApiRouter): /api/agent/.../sync/* и .../events.
  // Маунтится отдельным роутером ПОСЛЕ agentApiRouter — несовпавшие пути проваливаются сюда.
  app.use(
    '/api/agent',
    fileSyncRouter({
      service: deps.fileSync.service,
      authenticate: deps.agent.authenticateAgentToken,
      maxBlobBytes: deps.fileSync.maxBlobBytes,
    }),
  );

  // LIVE ingest (Bearer, тот же authenticate): /api/agent/.../live/sessions(/:s/events|/finish).
  // Маунтится отдельным роутером ПОСЛЕ agentApiRouter+fileSyncRouter (несовпавшие пути сюда).
  app.use(
    '/api/agent',
    liveAgentRouter({
      service: deps.live.service,
      authenticate: deps.agent.authenticateAgentToken,
    }),
  );
  // Приём собранного статического сайта от диспетчера (Bearer agent-token). См. db/098.
  app.use(
    '/api/agent',
    siteAgentRouter({
      publishSiteArtifact: deps.site.publishSiteArtifact,
      authenticate: deps.agent.authenticateAgentToken,
      baseDomain: deps.site.baseDomain,
      maxSiteBytes: deps.site.maxSiteBytes,
    }),
  );

  // Провижининг бэкенда приложения диспетчером (Bearer agent-token): POST /api/agent/projects/:id/app-backend.
  app.use(
    '/api/agent',
    appBackendAgentRouter({
      authenticate: deps.agent.authenticateAgentToken,
      provision: deps.appBackend.provision,
    }),
  );
  app.use(
    '/api/agent',
    siteEditorAgentRouter({
      authenticate: deps.agent.authenticateAgentToken,
      service: deps.siteEditor.service,
    }),
  );

  // AI-prompt-improvement (site-side, session-cookie auth): см. spec
  // 2026-05-28-ai-prompt-improvement-design.md. POST /api/ai/prompt-jobs + GET с long-poll.
  app.use(
    '/api',
    buildAiPromptRouter({
      enqueueAiPromptJob: deps.agent.enqueueAiPromptJob,
      waitForAiPromptJob: deps.agent.waitForAiPromptJob,
    }),
  );

  // Автоматизация проектов (site-side, session-cookie auth): см. план
  // virtual-exploring-pascal.md. GET/PUT /api/projects/:projectId/automation.
  app.use(
    '/api',
    buildAutomationRouter({
      getAutomationConfig: deps.agent.getAutomationConfig,
      saveAutomationConfig: deps.agent.saveAutomationConfig,
      runCommitSyncNow: deps.agent.runCommitSyncNow,
    }),
  );

  // 404 для неизвестных /api/*
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  // Static + SPA fallback.
  // Prod: `/` отдаёт лендинг для неавторизованных, SPA для авторизованных. Остальные
  //        пути (/login, /register, /projects/*, …) — всегда SPA из client/dist.
  // Dev:   тот же роутинг, но SPA проксируется в Vite (:5173) для HMR. Лендинг — из
  //        landing/dist статикой (он редко меняется; для HMR лендинга используй
  //        `npm run dev:landing` отдельно).
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const clientDist = resolve(moduleDir, '../../../client/dist');
  const landingDist = resolve(moduleDir, '../../../landing/dist');

  // SPA index.html ОБЯЗАН отдаваться с no-cache: он ссылается на контент-хешированные
  // бандлы (/assets/index-<hash>.js), и если браузер (особенно iOS PWA — без service
  // worker'а он агрессивно держит стартовый документ в HTTP-кеше) закеширует старый
  // index.html, то новые деплои «не применяются» — грузятся старые бандлы. no-cache
  // заставляет ревалидировать документ на каждой навигации → новые хеши подхватываются.
  const sendClientIndex = (res: Response): void => {
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.sendFile(resolve(clientDist, 'index.html'));
  };
  const hasClient = existsSync(clientDist);
  const hasLanding = existsSync(landingDist);
  const isDev = process.env['NODE_ENV'] !== 'production';
  const viteTarget = process.env['VITE_DEV_TARGET'] ?? 'http://localhost:5173';

  // Dev-gateway: проксируем всё что относится к Vite (HMR, source modules) и SPA-routes
  // на запущенный Vite-dev-server. Без этого фронт не доступен через Express в dev'е.
  let viteProxy: ProxyRequestHandler | null = null;
  if (isDev) {
    viteProxy = createProxyMiddleware({
      target: viteTarget,
      changeOrigin: true,
      ws: true,
      logger: console,
      on: {
        proxyReq: (proxyReq) => {
          // Vite 5+ режет module-script-load'ы по Sec-Fetch-Dest: script если запрос
          // приходит с другого origin (наш Express на :4317 vs Vite на :5173) — это
          // anti-XSSI protection (см. CVE-2025-30208). Поскольку у нас доверенный
          // dev-gateway, убираем эти headers — Vite будет видеть запрос как same-origin
          // и нормально отдаст модули.
          proxyReq.removeHeader('Sec-Fetch-Dest');
          proxyReq.removeHeader('Sec-Fetch-Site');
          proxyReq.removeHeader('Sec-Fetch-Mode');
          proxyReq.removeHeader('Sec-Fetch-User');
        },
      },
    });
    // Vite-internal paths — отдаём их в Vite БЕЗ стрипа префикса.
    // app.use(prefix, mw) срезает prefix из req.url, поэтому Vite получал /client
    // вместо /@vite/client и отдавал SPA-fallback HTML. Используем mount-less middleware
    // с явной проверкой пути — req.url остаётся целым.
    const viteProxyPaths = ['/@vite', '/@id', '/@react-refresh', '/@fs', '/src', '/node_modules'];
    app.use((req, res, next) => {
      if (viteProxyPaths.some((p) => req.url.startsWith(p))) {
        viteProxy!(req, res, next);
        return;
      }
      next();
    });
  }

  // Лендинг — всегда статика (когда landing/dist есть). Лежит ДО SPA-static, чтобы
  // его _astro/* ассеты резолвились первыми (у SPA в /assets/* — не конфликтует, но
  // index.html шлёт лендинговский путь к чанкам).
  // Host-роутинг: <slug>.<baseDomain> отдаёт задеплоенный статический сайт проекта из
  // SITE_ARTIFACTS_DIR (self-serve воркер-раннер, db/098). Ставим ДО landing/SPA-статики.
  // Корневой домен и служебные сабдомены (www/api/app) → обычный роутинг (next()).
  {
    const siteBase = deps.site.baseDomain;
    const RESERVED_SUB = new Set(['www', 'api', 'app']);
    app.use((req, res, next) => {
      void (async () => {
      const host = req.hostname;
      if (host === siteBase || !host.endsWith(`.${siteBase}`)) return next();
      const label = host.slice(0, host.length - siteBase.length - 1);
      if (!label || label.includes('.') || RESERVED_SUB.has(label) || !/^[a-z0-9-]+$/.test(label)) {
        return next();
      }
      let dir: string;
      try {
        dir = deps.site.storage.siteDir(label);
      } catch {
        return next();
      }
      if (!existsSync(dir)) {
        // Не задеплоенный slug. Если это site_slug проекта (db/100) — отдаём HTML-заглушку
        // «сайт в разработке» (только на навигацию, не на ассеты). Иначе это может быть
        // поддомен ПУБЛИЧНОЙ ДОСКИ (<board-slug>.projectsflow.ru) → отдаём SPA.
        const isAssetReq = /\.[a-z0-9]+$/i.test(req.path);
        if (!isAssetReq) {
          const proj = await deps.site.lookupSiteSlug(label).catch(() => null);
          if (proj) {
            res.status(200).type('html').send(siteInDevelopmentHtml(proj.name, proj.id));
            return;
          }
        }
        // ВАЖНО: index.html шлём ТОЛЬКО на навигационные запросы. Запросы ассетов
        // (/assets/*.js, /favicon.svg, /manifest.webmanifest…) обязаны провалиться в
        // express.static(clientDist) ниже — иначе браузер получит index.html вместо JS
        // (Content-Type text/html), ES-модуль не распарсится и SPA не загрузится (белый
        // экран). Признак ассета — наличие расширения в пути.
        if (!isDev && hasClient) {
          if (isAssetReq) return next();
          sendClientIndex(res);
          return;
        }
        return next();
      }
      if (req.path === SITE_EDITOR_BRIDGE_PATH) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.type('application/javascript').send(SITE_EDITOR_BRIDGE_SCRIPT);
        return;
      }
      const rel = req.path.replace(/^\/+/, '') || 'index.html';
      const abs = resolve(dir, rel);
      const root = resolve(dir);
      const inside = abs === root || abs.startsWith(root + sep);
      const target = inside && existsSync(abs) && statSync(abs).isFile() ? abs : resolve(dir, 'index.html');
      if (!existsSync(target)) {
        res.status(404).type('html').send('<!doctype html><meta charset="utf-8"><title>Сайт не найден</title>');
        return;
      }
      if (target.toLowerCase().endsWith('.html')) {
        const html = await readFile(target, 'utf8');
        const tag = `<script src="${SITE_EDITOR_BRIDGE_PATH}" defer></script>`;
        // The bridge is versioned and inert until a parent performs the nonce-bound v1
        // hello handshake. Serving it from the result origin also works with script-src 'self'.
        const injected = html.includes(SITE_EDITOR_BRIDGE_PATH)
          ? html
          : html.includes('</body>') ? html.replace('</body>', `${tag}</body>`) : `${html}${tag}`;
        res.setHeader('Cache-Control', 'no-cache');
        res.type('html').send(injected);
        return;
      }
      res.sendFile(target);
      })().catch(next);
    });
  }

  // The app service worker and the copy of index.html it caches on install (client/public/sw.js,
  // the pwa-service-worker plugin in vite.config.ts). Never cached: the browser must see a new
  // version right after a deploy. Mounted before the landing static files.
  if (!isDev && hasClient) {
    for (const file of ['sw.js', 'app-shell.html']) {
      app.get(`/${file}`, (_req, res, next) => {
        const abs = resolve(clientDist, file);
        if (!existsSync(abs)) return next();
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(abs);
      });
    }
  }
  if (hasLanding) mountBuildAssets(app, '/_astro', resolve(landingDist, '/_astro'.slice(1)));
  if (!isDev && hasClient) mountBuildAssets(app, '/assets', resolve(clientDist, 'assets'));

  // Главный роутинг: cookie-based для `/`, остальные пути — SPA.
  const isAuthed = (req: Request): boolean => readSessionCookie(req) !== undefined;

  const seo = deps.admin.seo;
  if (hasLanding && seo) mountArticles(app, seo, landingDist);

  // Динамическая карта сайта: статика Astro + индексируемые публичные доски из JSON-снимка (0 SQL).
  app.get('/sitemap.xml', (req, res, next) => {
    void (async () => {
      const indexed = deps.public.snapshotCache
        ? await deps.public.snapshotCache.listIndexedBoards().catch(() => [])
        : [];
      const xml = await buildMergedSitemapXml(landingDist, indexed);
      if (!xml) {
        next();
        return;
      }
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).send(seo ? includeEditorialSitemap(xml, seo.published()) : xml);
    })().catch(next);
  });

  // Markdown-версия опубликованной публичной доски (/p/:slug.md и Accept: text/markdown на /p/:slug).
  app.get('/p/:slug.md', (req, res, next) => {
    void (async () => {
      const slug = req.params.slug;
      const board = deps.public.snapshotCache
        ? await deps.public.snapshotCache.getBoard(slug)
        : await deps.public.getPublicBoard.execute(slug);
      if (!board) {
        res.status(404).type('text/markdown; charset=utf-8').send('# Доска не найдена\n');
        return;
      }
      const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol || 'https';
      const origin = `${proto}://${req.get('host') || 'projectsflow.ru'}`;
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Vary', 'Accept');
      res.setHeader('X-Robots-Tag', 'noindex, follow');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).send(renderPublicBoardMarkdown(board, origin));
    })().catch(next);
  });

  app.get('/p/:slug', (req, res, next) => {
    if (!prefersMarkdown(req.headers.accept)) {
      next();
      return;
    }
    void (async () => {
      const slug = req.params.slug;
      const board = deps.public.snapshotCache
        ? await deps.public.snapshotCache.getBoard(slug)
        : await deps.public.getPublicBoard.execute(slug);
      if (!board) {
        res.status(404).type('text/markdown; charset=utf-8').send('# Доска не найдена\n');
        return;
      }
      const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol || 'https';
      const origin = `${proto}://${req.get('host') || 'projectsflow.ru'}`;
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Vary', 'Accept');
      res.setHeader('Cache-Control', 'no-cache');
      res.status(200).send(renderPublicBoardMarkdown(board, origin));
    })().catch(next);
  });

  // Явные .md-двойники промо-страниц и блога (/index.md, /blog.md, /blog/:slug.md) с X-Robots-Tag.
  if (hasLanding) {
    app.get('*.md', (req, res, next) => {
      const mdFile = resolveLandingMarkdownFile(landingDist, req.path);
      if (!mdFile) {
        res.status(404).type('text/markdown; charset=utf-8').send('# Страница не найдена\n');
        return;
      }
      void sendMarkdownFile(res, mdFile, { explicitMdTwin: true }).catch(next);
    });
  }

  if (hasLanding) app.use(express.static(landingDist, { index: false }));
  // SPA static — только в prod (в dev статика приходит из Vite).
  if (!isDev && hasClient) app.use(express.static(clientDist, { index: false }));

  // /landing — всегда отдаёт лендинг (даже если юзер залогинен). Полезно для preview
  // и показа лендинга без логаута.
  if (hasLanding) {
    app.get('/landing', (req, res, next) => {
      if (prefersMarkdown(req.headers.accept)) {
        const mdFile = resolveLandingMarkdownFile(landingDist, '/landing');
        if (mdFile) {
          void sendMarkdownFile(res, mdFile).catch(next);
          return;
        }
      }
      void sendLandingHtmlWithAuth(res, resolve(landingDist, 'index.html'), isAuthed(req)).catch(next);
    });
  }

  app.get('/', (req, res, next) => {
    if (prefersMarkdown(req.headers.accept) && hasLanding) {
      const mdFile = resolveLandingMarkdownFile(landingDist, '/');
      if (mdFile) {
        void sendMarkdownFile(res, mdFile).catch(next);
        return;
      }
    }
    if (isAuthed(req)) {
      // Авторизованный — отдаём SPA.
      if (isDev && viteProxy) {
        viteProxy(req, res, next);
        return;
      }
      if (hasClient) {
        sendClientIndex(res);
        return;
      }
    }
    // Не авторизован (или нет client/dist) — лендинг с безопасным автоопределением языка первого визита.
    if (hasLanding) {
      const rawQueryLang = typeof req.query.lang === 'string' ? req.query.lang : undefined;
      const rawCookieLang =
        typeof req.cookies?.[LANDING_LANG_COOKIE] === 'string'
          ? (req.cookies[LANDING_LANG_COOKIE] as string)
          : undefined;
      const decision = decideRootLandingLocale({
        queryLang: rawQueryLang,
        cookieLang: rawCookieLang,
        acceptLanguage: req.headers['accept-language'],
        userAgent: req.headers['user-agent'],
        hasEnLanding: existsSync(resolve(landingDist, 'en', 'index.html')),
      });
      if (decision.setCookie) {
        setLandingLangCookie(res, decision.setCookie);
      }
      if (decision.action === 'redirect_en') {
        res.setHeader('Vary', 'Accept-Language, Accept, Cookie');
        res.setHeader('Cache-Control', 'no-cache');
        res.redirect(302, '/en/');
        return;
      }
      void sendLandingHtmlWithAuth(res, resolve(landingDist, 'index.html'), false, {
        vary: 'Accept-Language, Accept, Cookie',
      }).catch(next);
      return;
    }
    // Без лендинга и без SPA — fallback в SPA если он есть.
    if (isDev && viteProxy) viteProxy(req, res, next);
    else if (hasClient) sendClientIndex(res);
    else res.status(503).send('Frontend not available');
  });

  // Многостраничный лендинг (Astro): любой НЕ-`/` путь, у которого есть собранная
  // статическая страница (Astro кладёт `<путь>/index.html`), отдаём как ПУБЛИЧНУЮ статику
  // ДО SPA-fallback. Так /blog и /blog/:slug открываются без авторизации, а не улетают
  // в SPA → ProtectedRoute → /login. (express.static с index:false не отдаёт index каталога.)
  if (hasLanding) {
    app.get('*', (req, res, next) => {
      const rel = req.path.replace(/^\/+/, '').replace(/\/+$/, '');
      if (!rel) return next();
      if (prefersMarkdown(req.headers.accept)) {
        const mdFile = resolveLandingMarkdownFile(landingDist, req.path);
        if (mdFile) {
          void sendMarkdownFile(res, mdFile).catch(next);
          return;
        }
      }
      const file = resolve(landingDist, rel, 'index.html');
      // Защита от path-traversal: не выходим за пределы landingDist.
      if (file.startsWith(landingDist + sep) && existsSync(file)) {
        const enrich = (rel === 'blog' || rel === 'en/blog') && seo
          ? (html: string) => includeEditorialLinks(html, seo.published(), rel === 'en/blog' ? 'en' : 'ru') : undefined;
        void sendLandingHtmlWithAuth(res, file, isAuthed(req), enrich).catch(next);
        return;
      }
      next();
    });
  }

  app.get('*', (req, res, next) => {
    if (shouldNoindexSpa(req.path, req.get('host'))) res.setHeader('X-Robots-Tag', 'noindex');
    if (isDev && viteProxy) {
      viteProxy(req, res, next);
      return;
    }
    if (hasClient) {
      // Unknown path: the same SPA shell (it shows NotFoundPage), but a real 404 for
      // search engines instead of a "soft 404" with status 200.
      if (isSpaNotFound(req.path, req.get('host'))) {
        res.status(404);
        res.setHeader('X-Robots-Tag', 'noindex');
      }
      sendClientIndex(res);
      return;
    }
    next();
  });

  app.use(errorHandler);

  return { app, devProxyUpgrade: viteProxy?.upgrade ?? null };
}
