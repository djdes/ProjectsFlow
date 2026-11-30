import { ReportTelegramWorkerResult } from './application/telegram/ReportTelegramWorkerResult.js';
import { NotifyIncidentGroup } from './application/telegram/NotifyIncidentGroup.js';
import { DesktopNotesService } from './application/desktop-notes/DesktopNotesService.js';
import { DrizzleDesktopNoteRepository } from './infrastructure/repositories/DrizzleDesktopNoteRepository.js';
import { GetApprovalSummary } from './application/approval-summary/GetApprovalSummary.js';
import { DrizzleApprovalSummaryRepository } from './infrastructure/repositories/DrizzleApprovalSummaryRepository.js';
import { GetPlatformStats } from './application/admin/GetPlatformStats.js';
import { DrizzlePlatformStatsRepository } from './infrastructure/repositories/DrizzlePlatformStatsRepository.js';
import { ResolveWorkerResultDestination } from './application/telegram/ResolveWorkerResultDestination.js';
import { MysqlTelegramWorkerResultOutbox } from './infrastructure/repositories/MysqlTelegramWorkerResultOutbox.js';
import { MysqlMailingRepository } from './infrastructure/repositories/MysqlMailingRepository.js';
import { MailingService } from './application/mailing/MailingService.js';
import { RunMailingQueue } from './application/mailing/RunMailingQueue.js';
import { parsePerMinute } from './domain/mailing/deliveryPolicy.js';
import { MysqlTelegramTaskOriginRepository } from './infrastructure/repositories/MysqlTelegramTaskOriginRepository.js';
import { ImageGenerationService } from './application/image-generation/ImageGenerationService.js';
import { MysqlImageGenerationRepository } from './infrastructure/repositories/MysqlImageGenerationRepository.js';
import { MysqlAppErrorReportRepository } from './infrastructure/repositories/MysqlAppErrorReportRepository.js';
import { AppErrorReports } from './application/app-errors/AppErrorReports.js';
import { RequestWorkspaceContext } from './infrastructure/workspace/RequestWorkspaceContext.js';
import { workspaceScope } from './presentation/middleware/workspaceScope.js';
import { memoKey, RequestMemo, requestScopedAdminCheck, requestScopedCountsByTasks } from './infrastructure/request/RequestMemo.js';
import { requestTabContext } from './infrastructure/request/RequestTabContext.js';
import { requestMemoScope } from './presentation/middleware/requestMemoScope.js';
// Composition root: собираем зависимости + поднимаем HTTP-сервер.

import { resolve as resolvePath } from 'node:path';
import { GetDeploymentStatus } from './application/deployment/GetDeploymentStatus.js';
import { GithubActionsDeploymentRepository } from './infrastructure/deployment/GithubActionsDeploymentRepository.js';
import { FileDeployedRevision } from './infrastructure/deployment/FileDeployedRevision.js';
import { resolveEffectiveGithubToken, logDelegatedUsage } from './application/github/resolveEffectiveGithubToken.js';
import { db, pool } from './infrastructure/db/index.js';
import { Argon2PasswordHasher } from './infrastructure/crypto/Argon2PasswordHasher.js';
import { idGenerator, shortIdGenerator } from './infrastructure/id/idGenerator.js';
import { FileSystemBlobStorage } from './infrastructure/storage/FileSystemBlobStorage.js';
import { DrizzleFileSyncRepository } from './infrastructure/repositories/DrizzleFileSyncRepository.js';
import { FileSyncService } from './application/file-sync/FileSyncService.js';
import { DrizzleLiveRepository } from './infrastructure/repositories/DrizzleLiveRepository.js';
import { LiveService } from './application/live/LiveService.js';
import { LiveEventHub } from './infrastructure/realtime/LiveEventHub.js';
import { ChatService } from './application/chat/ChatService.js';
import { ChatEventHub } from './infrastructure/realtime/ChatEventHub.js';
import { DrizzleChatRepository } from './infrastructure/repositories/DrizzleChatRepository.js';
import { WorkspaceEventBroadcaster } from './application/realtime/WorkspaceEventBroadcaster.js';
import { DispatchChatMentionNotifications } from './application/chat/DispatchChatMentionNotifications.js';
import { DrizzleUserRepository } from './infrastructure/repositories/DrizzleUserRepository.js';
import { DrizzleSessionRepository } from './infrastructure/repositories/DrizzleSessionRepository.js';
import { DrizzleProjectRepository } from './infrastructure/repositories/DrizzleProjectRepository.js';
import { DrizzleProductTelemetryRepository } from './infrastructure/repositories/DrizzleProductTelemetryRepository.js';
import { DrizzleProjectMemberRepository } from './infrastructure/repositories/DrizzleProjectMemberRepository.js';
import { DrizzleWorkspaceRepository } from './infrastructure/repositories/DrizzleWorkspaceRepository.js';
import { WorkspaceService } from './application/workspace/WorkspaceService.js';
import { WorkerPolicy } from './application/workspace/WorkerPolicy.js';
import { resolveWorkspaceForNewProject } from './application/workspace/resolveWorkspaceForNewProject.js';
import type { WorkspaceKind } from './domain/workspace/Workspace.js';
import { DrizzleActivityRepository } from './infrastructure/repositories/DrizzleActivityRepository.js';
import { ActivityRecorder } from './application/activity/ActivityRecorder.js';
import { GetActivityFeed } from './application/activity/GetActivityFeed.js';
import { DrizzleProjectInviteRepository } from './infrastructure/repositories/DrizzleProjectInviteRepository.js';
import { DrizzleWorkspaceInviteRepository } from './infrastructure/repositories/DrizzleWorkspaceInviteRepository.js';
import { DrizzleNotificationRepository } from './infrastructure/repositories/DrizzleNotificationRepository.js';
import { DrizzleRecentTaskViewRepository } from './infrastructure/repositories/DrizzleRecentTaskViewRepository.js';
import { DrizzleBoardViewRepository } from './infrastructure/repositories/DrizzleBoardViewRepository.js';
import { DrizzleTaskTemplateRepository } from './infrastructure/repositories/DrizzleTaskTemplateRepository.js';
import { DrizzleTaskPropertyRepository } from './infrastructure/repositories/DrizzleTaskPropertyRepository.js';
import { DrizzleProjectViewRepository } from './infrastructure/repositories/DrizzleProjectViewRepository.js';
import { RecordProjectView } from './application/project/RecordProjectView.js';
import { GetProjectViewsAnalytics } from './application/project/GetProjectViewsAnalytics.js';
import { GetProjectActivity } from './application/project/GetProjectActivity.js';
import { RecordTaskView } from './application/task/RecordTaskView.js';
import { ListRecentTaskViews } from './application/task/ListRecentTaskViews.js';
import { DrizzleSupportTicketRepository } from './infrastructure/repositories/DrizzleSupportTicketRepository.js';
import { SubmitSupportTicket } from './application/help/SubmitSupportTicket.js';
import { ListAllSupportTickets } from './application/admin/ListAllSupportTickets.js';
import { SetSupportTicketStatus } from './application/admin/SetSupportTicketStatus.js';
import { SetUserPlanAsAdmin } from './application/admin/SetUserPlanAsAdmin.js';
import { NotificationHub } from './infrastructure/notifications/NotificationHub.js';
import { RealtimeHub } from './infrastructure/realtime/RealtimeHub.js';
import { ProjectEventBroadcaster } from './application/realtime/ProjectEventBroadcaster.js';
import { PublishingNotificationRepository } from './infrastructure/notifications/PublishingNotificationRepository.js';
import { CompositeNotificationPublisher } from './infrastructure/notifications/CompositeNotificationPublisher.js';
import { PushNotificationDispatcher } from './application/push/PushNotificationDispatcher.js';
import { ManagePushSubscriptions } from './application/push/ManagePushSubscriptions.js';
import { VapidKeyProvider } from './application/push/VapidKeyProvider.js';
import { WebPushSender, WebPushVapidKeyGenerator } from './infrastructure/push/WebPushSender.js';
import { DrizzlePushSubscriptionRepository } from './infrastructure/repositories/DrizzlePushSubscriptionRepository.js';
import { DrizzleVapidKeyStore } from './infrastructure/repositories/DrizzleVapidKeyStore.js';
import { SmtpEmailSender } from './infrastructure/email/SmtpEmailSender.js';
import { LoggingEmailSender } from './infrastructure/email/LoggingEmailSender.js';
import type { EmailSender } from './application/notifications/EmailSender.js';
import { DrizzleGithubTokenRepository } from './infrastructure/repositories/DrizzleGithubTokenRepository.js';
import { FetchGithubApiClient } from './infrastructure/github/FetchGithubApiClient.js';
import { DeviceFlowStore } from './infrastructure/github/DeviceFlowStore.js';
import { Register } from './application/auth/Register.js';
import { Login } from './application/auth/Login.js';
import { Logout } from './application/auth/Logout.js';
import { Impersonation } from './application/auth/Impersonation.js';
import { RequestPasswordReset } from './application/auth/RequestPasswordReset.js';
import { ResetPassword } from './application/auth/ResetPassword.js';
import { DrizzlePasswordResetTokenRepository } from './infrastructure/repositories/DrizzlePasswordResetTokenRepository.js';
import { GetCurrentUser } from './application/auth/GetCurrentUser.js';
import { UpdateProfile } from './application/user/UpdateProfile.js';
import { UploadUserAvatar } from './application/user/UploadUserAvatar.js';
import { ListProjects } from './application/project/ListProjects.js';
import { configureAdminBypass, isSystemAdmin } from './application/project/projectAccess.js';
import { GetProject } from './application/project/GetProject.js';
import { CreateProject } from './application/project/CreateProject.js';
import { UpdateProject } from './application/project/UpdateProject.js';
import { PublishProject } from './application/project/PublishProject.js';
import { UnpublishProject } from './application/project/UnpublishProject.js';
import { SetPublicIndexing } from './application/project/SetPublicIndexing.js';
import { SetPublicAppearance } from './application/project/SetPublicAppearance.js';
import { EnsureProjectAppRepo } from './application/project/EnsureProjectAppRepo.js';
import { CreateProjectRepo } from './application/project/CreateProjectRepo.js';
import { ImportProjectRepo } from './application/project/ImportProjectRepo.js';
import { ProjectImportAnalyzer } from './application/project/ProjectImportAnalyzer.js';
import { GetPublicBoard } from './application/project/GetPublicBoard.js';
import { ClonePublicBoard } from './application/project/ClonePublicBoard.js';
import { GetPublicTaskDetail } from './application/project/GetPublicTaskDetail.js';
import { GetPublicTaskAccess } from './application/project/GetPublicTaskAccess.js';
import { GetPublicAttachment } from './application/project/GetPublicAttachment.js';
import { FilePublicBoardSnapshotCache } from './infrastructure/promo-cache/FilePublicBoardSnapshotCache.js';
import { FileSystemSiteArtifactStorage } from './infrastructure/storage/FileSystemSiteArtifactStorage.js';
import { DrizzleAppBackendRepository } from './infrastructure/repositories/DrizzleAppBackendRepository.js';
import { DrizzleAppAdminAuditRepository } from './infrastructure/repositories/DrizzleAppAdminAuditRepository.js';
import { DrizzleAppDashboardSettingsRepository } from './infrastructure/repositories/DrizzleAppDashboardSettingsRepository.js';
import { SqliteAppDatabaseStore } from './infrastructure/app-backend/SqliteAppDatabaseStore.js';
import { AppAuthService, ManageAppAuthProviders } from './application/app-backend/AppAuthService.js';
import { HttpGoogleOAuthProvider } from './infrastructure/app-backend/GoogleOAuthProvider.js';
import { RunAppQuery } from './application/app-backend/RunAppQuery.js';
import { ProvisionAppBackend } from './application/app-backend/ProvisionAppBackend.js';
import { GetAppBackendStatus } from './application/app-backend/GetAppBackendStatus.js';
import { ManageAppBackendData } from './application/app-backend/ManageAppBackendData.js';
import { QueryAppLogs, createAppLogSources } from './application/app-backend/QueryAppLogs.js';
import { ManageAppDashboardSettings } from './application/app-backend/AppDashboardSettings.js';
import { appRuntimeRouter } from './presentation/app-runtime/appRuntimeRouter.js';
import { appAnalyticsRouter } from './presentation/app-runtime/appAnalyticsRoutes.js';
import { RecordAppVisit } from './application/app-backend/RecordAppVisit.js';
import { GetAppTraffic } from './application/app-backend/GetAppTraffic.js';
import { DrizzleAppTrafficRepository } from './infrastructure/repositories/DrizzleAppTrafficRepository.js';
import { DrizzleProjectWebhookRepository } from './infrastructure/repositories/DrizzleProjectWebhookRepository.js';
import { ManageWebhooks } from './application/integrations/ManageWebhooks.js';
import { DispatchWebhook } from './application/integrations/DispatchWebhook.js';
import type { WebhookEvent } from './domain/integrations/ProjectWebhook.js';
import { DrizzleProjectWorkflowRepository } from './infrastructure/repositories/DrizzleProjectWorkflowRepository.js';
import { ManageWorkflows } from './application/automation/ManageWorkflows.js';
import {
  RunWorkflow,
  EffectWorkflowActionRunner,
  WorkflowDispatchingActivityRecorder,
} from './application/automation/RunWorkflow.js';
import { DrizzleSiteArtifactRepository } from './infrastructure/repositories/DrizzleSiteArtifactRepository.js';
import { PublishSiteArtifact } from './application/site/PublishSiteArtifact.js';
import { GetProjectSite } from './application/site/GetProjectSite.js';
import { GithubProjectPackageJsonReader } from './infrastructure/github/GithubProjectPackageJsonReader.js';
import { ConvertProjectToPlatformBackend } from './application/site/ConvertProjectToPlatformBackend.js';
import { LaunchProject } from './application/site/LaunchProject.js';
import { FilePlatformBackendContract } from './infrastructure/site/FilePlatformBackendContract.js';
import { DrizzleSiteEditorRepository } from './infrastructure/repositories/DrizzleSiteEditorRepository.js';
import { SiteEditorService } from './application/site-editor/SiteEditorService.js';
import { ReorderProjects } from './application/project/ReorderProjects.js';
import { ManageKanbanColumns } from './application/kanban/ManageKanbanColumns.js';
import { BulkManageWorkspaceKanbanColumns } from './application/kanban/BulkManageWorkspaceKanbanColumns.js';
import { ToggleProjectFavorite } from './application/project/ToggleProjectFavorite.js';
import { ReorderFavoriteProjects } from './application/project/ReorderFavoriteProjects.js';
import { DispatchTaskChangeNotifications } from './application/notifications/DispatchTaskChangeNotifications.js';
import { SpawnNextRecurringTask } from './application/task/SpawnNextRecurringTask.js';
import { ManageWorkspaceTaskTemplates } from './application/task/ManageWorkspaceTaskTemplates.js';
import { DrizzleWorkspaceTaskTemplateRepository } from './infrastructure/repositories/DrizzleWorkspaceTaskTemplateRepository.js';
import { ProjectNotificationService } from './application/notifications/ProjectNotificationService.js';
import { DispatchCommentNotifications } from './application/notifications/DispatchCommentNotifications.js';
import { ListCommentNotifyCandidates } from './application/task/ListCommentNotifyCandidates.js';
import { GetCommentNotifications } from './application/task/GetCommentNotifications.js';
import { DrizzleCommentNotificationLogRepository } from './infrastructure/repositories/DrizzleCommentNotificationLogRepository.js';
import { CreateProjectWithGit } from './application/project/CreateProjectWithGit.js';
import { GetOrCreateInbox } from './application/project/GetOrCreateInbox.js';
import { ListProjectMembers } from './application/project/ListProjectMembers.js';
import { ListSharedMembers } from './application/project/ListSharedMembers.js';
import { GetInviteByToken } from './application/project/GetInviteByToken.js';
import { AcceptProjectInvite } from './application/project/AcceptProjectInvite.js';
import { DeliverWorkspaceInvites } from './application/workspace/DeliverWorkspaceInvites.js';
import { ManageWorkspaceInvite } from './application/workspace/ManageWorkspaceInvite.js';
import { CreateWorkspaceInvite } from './application/workspace/CreateWorkspaceInvite.js';
import { AcceptWorkspaceInvite } from './application/workspace/AcceptWorkspaceInvite.js';
import { ManageWorkspaceProjectAccess } from './application/workspace/ManageWorkspaceProjectAccess.js';
import { DrizzleWorkspaceProjectAccessRepository } from './infrastructure/repositories/DrizzleWorkspaceProjectAccessRepository.js';
import { ListWorkspaceInvites } from './application/workspace/ListWorkspaceInvites.js';
import { DeleteWorkspaceInvite } from './application/workspace/DeleteWorkspaceInvite.js';
import { CheckGitCollision } from './application/project/CheckGitCollision.js';
import { RequestProjectJoin } from './application/project/RequestProjectJoin.js';
import { ResolveProjectJoinRequest } from './application/project/ResolveProjectJoinRequest.js';
import { DrizzleProjectJoinRequestRepository } from './infrastructure/repositories/DrizzleProjectJoinRequestRepository.js';
import { StartDeviceFlow } from './application/github/StartDeviceFlow.js';
import { PollDeviceFlow } from './application/github/PollDeviceFlow.js';
import { DisconnectGithub } from './application/github/DisconnectGithub.js';
import { ListUserRepos } from './application/github/ListUserRepos.js';
import { ListProjectCommits } from './application/github/ListProjectCommits.js';
import { ManageProjectRepositoryCode } from './application/github/ManageProjectRepositoryCode.js';
import { GithubKbRepository } from './infrastructure/kb/GithubKbRepository.js';
import { GithubKbBackend } from './infrastructure/kb/GithubKbBackend.js';
import { LocalKbBackend } from './infrastructure/kb/LocalKbBackend.js';
import { DispatchingKbStore } from './infrastructure/kb/DispatchingKbStore.js';
import { DrizzleKbDocumentRepository } from './infrastructure/repositories/DrizzleKbDocumentRepository.js';
import { InitLocalKb } from './application/kb/InitLocalKb.js';
import { CheckRepoUsage } from './application/agent/CheckRepoUsage.js';
import { RequestRepoAccess } from './application/agent/RequestRepoAccess.js';
import { GetMyAccount } from './application/agent/GetMyAccount.js';
import { DeleteProject } from './application/project/DeleteProject.js';
import { SetProjectDispatcher } from './application/project/SetProjectDispatcher.js';
import { SetProjectMultiTaskWorker } from './application/project/SetProjectMultiTaskWorker.js';
import { SetProjectGroupHints } from './application/project/SetProjectGroupHints.js';
import { ListDispatcherCandidates } from './application/project/ListDispatcherCandidates.js';
import { GetProjectWorkerOverview } from './application/agent/GetProjectWorkerOverview.js';
import { ListMyDispatchedProjects } from './application/agent/ListMyDispatchedProjects.js';
import { pickDefaultDispatcherUserId } from './application/project/pickDefaultDispatcher.js';
import { SetGitTokenDelegation } from './application/project/SetGitTokenDelegation.js';
import { GetDelegatedGitToken } from './application/project/GetDelegatedGitToken.js';
import { ListGitTokenAccessLog } from './application/project/ListGitTokenAccessLog.js';
import { DrizzleGitTokenDelegationRepository } from './infrastructure/repositories/DrizzleGitTokenDelegationRepository.js';
import { InMemoryRateLimiter } from './infrastructure/ratelimit/InMemoryRateLimiter.js';
import { InitKbRepo } from './application/kb/InitKbRepo.js';
import { ConnectKbRepo } from './application/kb/ConnectKbRepo.js';
import { DisconnectKb } from './application/kb/DisconnectKb.js';
import { ListKbDocuments } from './application/kb/ListKbDocuments.js';
import { GetKbDocument } from './application/kb/GetKbDocument.js';
import { WriteKbDocument } from './application/kb/WriteKbDocument.js';
import { DeleteKbDocument } from './application/kb/DeleteKbDocument.js';
import { BulkCreateCredential } from './application/kb/BulkCreateCredential.js';
import { DrizzleTaskRepository } from './infrastructure/repositories/DrizzleTaskRepository.js';
import { DrizzleTaskCommitRepository } from './infrastructure/repositories/DrizzleTaskCommitRepository.js';
import { DrizzleTaskAttachmentRepository } from './infrastructure/repositories/DrizzleTaskAttachmentRepository.js';
import { DrizzleTaskCommentRepository } from './infrastructure/repositories/DrizzleTaskCommentRepository.js';
import { DrizzleTaskBillingAttributionRepository } from './infrastructure/repositories/DrizzleTaskBillingAttributionRepository.js';
import { ListTasksAssignedToMe } from './application/task/ListTasksAssignedToMe.js';
import { ListTasksAwaitingMyReply } from './application/task/ListTasksAwaitingMyReply.js';
import { CountMyCompletedToday } from './application/stats/CountMyCompletedToday.js';
import { GetMyCompletedStats } from './application/stats/GetMyCompletedStats.js';
import { ListUnreadTasks } from './application/task/ListUnreadTasks.js';
import { ListTasksAssignedToOthers } from './application/task/ListTasksAssignedToOthers.js';
import { ListPersonalTasksOfColleagues } from './application/task/ListPersonalTasksOfColleagues.js';
import { ListApprovalQueue } from './application/task/ListApprovalQueue.js';
import { GetInboxOverview } from './application/task/GetInboxOverview.js';
import { ListMemberTasksForLead } from './application/task/ListMemberTasksForLead.js';
import { MoveTaskToProject } from './application/task/MoveTaskToProject.js';
import { ChangeTaskAssignee } from './application/task/ChangeTaskAssignee.js';
import { FileSystemAttachmentStorage } from './infrastructure/storage/FileSystemAttachmentStorage.js';
import { DrizzleAgentTokenRepository } from './infrastructure/repositories/DrizzleAgentTokenRepository.js';
import { DrizzleAiPromptJobRepository } from './infrastructure/repositories/DrizzleAiPromptJobRepository.js';
import { DrizzleAiConversationRepository } from './infrastructure/repositories/DrizzleAiConversationRepository.js';
import { AiConversationEventHub } from './infrastructure/realtime/AiConversationEventHub.js';
import { AiConversationService } from './application/ai-conversation/AiConversationService.js';
import { AiConversationEditRunChatSink } from './application/ai-conversation/AiConversationEditRunChatSink.js';
import { DrizzleUsageLedgerRepository } from './infrastructure/repositories/DrizzleUsageLedgerRepository.js';
import { RecordUsage } from './application/usage/RecordUsage.js';
import { GetUserUsage } from './application/usage/GetUserUsage.js';
import { BuyPlan } from './application/usage/BuyPlan.js';
import { CheckBudget } from './application/usage/CheckBudget.js';
import { CheckDispatchAllowed } from './application/usage/CheckDispatchAllowed.js';
import type { PlanMonthlyOverride } from './domain/usage/Plan.js';
import { EnqueueAiPromptJob } from './application/ai-prompt/EnqueueAiPromptJob.js';
import { WaitForAiPromptJob } from './application/ai-prompt/WaitForAiPromptJob.js';
import { ListPendingAiPromptJobs } from './application/ai-prompt/ListPendingAiPromptJobs.js';
import { ClaimAiPromptJob } from './application/ai-prompt/ClaimAiPromptJob.js';
import { CompleteAiPromptJob } from './application/ai-prompt/CompleteAiPromptJob.js';
import { GetAiPromptKbBundle } from './application/ai-prompt/GetAiPromptKbBundle.js';
import { AiPromptJobCleanup } from './application/ai-prompt/AiPromptJobCleanup.js';
import { resolveDefaultAiDispatcher } from './application/ai-prompt/resolveDefaultAiDispatcher.js';
import { DrizzleMonitoringAnalysisJobRepository } from './infrastructure/repositories/DrizzleMonitoringAnalysisJobRepository.js';
import { EnqueueMonitoringAnalysisJob } from './application/monitoring-analysis/EnqueueMonitoringAnalysisJob.js';
import { WaitForMonitoringAnalysisJob } from './application/monitoring-analysis/WaitForMonitoringAnalysisJob.js';
import { ListServerAnalysisHistory } from './application/monitoring-analysis/ListServerAnalysisHistory.js';
import { ListPendingMonitoringAnalysisJobs } from './application/monitoring-analysis/ListPendingMonitoringAnalysisJobs.js';
import { RunMonitoringAnalysisJobWithLlm } from './application/monitoring-analysis/RunMonitoringAnalysisJobWithLlm.js';
import { monitoringAnalysisServerQueue } from './application/monitoring-analysis/monitoringAnalysisServerQueue.js';
import { ClaimMonitoringAnalysisJob } from './application/monitoring-analysis/ClaimMonitoringAnalysisJob.js';
import { CompleteMonitoringAnalysisJob } from './application/monitoring-analysis/CompleteMonitoringAnalysisJob.js';
import { MonitoringAnalysisJobCleanup } from './application/monitoring-analysis/MonitoringAnalysisJobCleanup.js';
import { DrizzleCommitSyncJobRepository } from './infrastructure/repositories/DrizzleCommitSyncJobRepository.js';
import { EnqueueCommitSyncJob } from './application/commit-sync/EnqueueCommitSyncJob.js';
import { CommitSyncPolicy } from './application/commit-sync/CommitSyncPolicy.js';
import { ListPendingCommitSyncJobs } from './application/commit-sync/ListPendingCommitSyncJobs.js';
import { ClaimCommitSyncJob } from './application/commit-sync/ClaimCommitSyncJob.js';
import { CompleteCommitSyncJob } from './application/commit-sync/CompleteCommitSyncJob.js';
import { SendWorkspaceCommitReview } from './application/commit-sync/SendWorkspaceCommitReview.js';
import { PrepareCommitReviewResult } from './application/commit-sync/PrepareCommitReviewResult.js';
import { FlushCommitSyncBatch } from './application/commit-sync/FlushCommitSyncBatch.js';
import { CommitSyncBatchProgress } from './application/commit-sync/CommitSyncBatchProgress.js';
import { DrizzleCommitSyncBatchProgressRepository } from './infrastructure/repositories/DrizzleCommitSyncBatchProgressRepository.js';
import { DrizzleCloseProposalRepository } from './infrastructure/repositories/DrizzleCloseProposalRepository.js';
import { CreateCloseProposals } from './application/close-proposal/CreateCloseProposals.js';
import { ConfirmCloseProposal } from './application/close-proposal/ConfirmCloseProposal.js';
import { DismissCloseProposal } from './application/close-proposal/DismissCloseProposal.js';
import { CommitSyncJobCleanup } from './application/commit-sync/CommitSyncJobCleanup.js';
import { DrizzleAutomationRepository } from './infrastructure/repositories/DrizzleAutomationRepository.js';
import { GetAutomationConfig } from './application/automation/GetAutomationConfig.js';
import { SaveAutomationConfig } from './application/automation/SaveAutomationConfig.js';
import { RunCommitSyncNow } from './application/commit-sync/RunCommitSyncNow.js';
import { GetAutomationForDispatcher } from './application/automation/GetAutomationForDispatcher.js';
import { RecordAutomationTask } from './application/automation/RecordAutomationTask.js';
import { Sha256AgentTokenHasher } from './infrastructure/crypto/Sha256AgentTokenHasher.js';
import { CreateAgentToken } from './application/agent/CreateAgentToken.js';
import { ListAgentTokens } from './application/agent/ListAgentTokens.js';
import { RevokeAgentToken } from './application/agent/RevokeAgentToken.js';
import { AuthenticateAgentToken } from './application/agent/AuthenticateAgentToken.js';
import { IssueProjectWorkerCapability } from './application/agent/IssueProjectWorkerCapability.js';
import { RevokeProjectWorkerCapability } from './application/agent/RevokeProjectWorkerCapability.js';
import { GetAgentCredential } from './application/agent/GetAgentCredential.js';
import { GetAgentTask } from './application/agent/GetAgentTask.js';
import { CreateAgentCredential } from './application/agent/CreateAgentCredential.js';
import { InMemoryAgentDeviceCodeStore } from './application/agent/AgentDeviceCodeStore.js';
import { RequestAgentDeviceCode } from './application/agent/RequestAgentDeviceCode.js';
import { ApproveAgentDeviceCode } from './application/agent/ApproveAgentDeviceCode.js';
import { PollAgentDeviceToken } from './application/agent/PollAgentDeviceToken.js';
import { GetAgentDeviceCodeInfo } from './application/agent/GetAgentDeviceCodeInfo.js';
import { randomBytes, createHash } from 'node:crypto';
import { GetTask } from './application/task/GetTask.js';
import { ListTasks } from './application/task/ListTasks.js';
import { ExportTasksDigest } from './application/task/ExportTasksDigest.js';
import { DrizzleDigestSettingsRepository } from './infrastructure/repositories/DrizzleDigestSettingsRepository.js';
import { DrizzleWorkspaceAssigneeDigestRepository } from './infrastructure/repositories/DrizzleWorkspaceAssigneeDigestRepository.js';
import { DrizzleTelegramDigestActionDeliveryRepository } from './infrastructure/repositories/DrizzleTelegramDigestActionDeliveryRepository.js';
import { GetDigestSettings } from './application/digest/GetDigestSettings.js';
import { SaveDigestSettings } from './application/digest/SaveDigestSettings.js';
import { SendDailyDigest } from './application/digest/SendDailyDigest.js';
import { TriggerDailyDigestNow } from './application/digest/TriggerDailyDigestNow.js';
import { DailyDigestScheduler } from './infrastructure/scheduler/DailyDigestScheduler.js';
import { SendWorkspaceAssigneeDigest } from './application/digest/SendWorkspaceAssigneeDigest.js';
import { SendWorkspacePersonalDigest } from './application/digest/SendWorkspacePersonalDigest.js';
import { TelegramDigestActionService } from './application/digest/TelegramDigestActionService.js';
import { ManageWorkspaceAssigneeDigest } from './application/digest/ManageWorkspaceAssigneeDigest.js';
import { BulkSetWorkspaceCommitSync } from './application/commit-sync/BulkSetWorkspaceCommitSync.js';
import { ListWorkspaceCommitSyncProjects } from './application/commit-sync/ListWorkspaceCommitSyncProjects.js';
import { SetWorkspaceCommitSyncProjects } from './application/commit-sync/SetWorkspaceCommitSyncProjects.js';
import { WorkspaceAssigneeDigestScheduler } from './infrastructure/scheduler/WorkspaceAssigneeDigestScheduler.js';
import { LeadDigestScheduler } from './infrastructure/scheduler/LeadDigestScheduler.js';
import { SendLeadDigest } from './application/lead/SendLeadDigest.js';
import { DrizzleLeadDigestStateRepository } from './infrastructure/repositories/DrizzleLeadDigestStateRepository.js';
import { CommitSyncScheduler } from './infrastructure/scheduler/CommitSyncScheduler.js';
import { scheduledBroadcastsPaused } from './infrastructure/scheduler/broadcastPause.js';
import { UrgentTaskReminderScheduler } from './infrastructure/scheduler/UrgentTaskReminderScheduler.js';
import { SendUrgentTaskReminders } from './application/urgent-reminder/SendUrgentTaskReminders.js';
import { DrizzleUrgentTaskReminderRepository } from './infrastructure/repositories/DrizzleUrgentTaskReminderRepository.js';
import { SendWorkspaceEodReminder } from './application/eod/SendWorkspaceEodReminder.js';
import { SearchTasks } from './application/task/SearchTasks.js';
import { DrizzleTaskSearchRepository } from './infrastructure/repositories/DrizzleTaskSearchRepository.js';
import { CreateTask } from './application/task/CreateTask.js';
import { UpdateTask } from './application/task/UpdateTask.js';
import { DrizzleTaskVersionRepository } from './infrastructure/repositories/DrizzleTaskVersionRepository.js';
import { TaskVersionRecorder } from './application/task/TaskVersionRecorder.js';
import { GetTaskVersions } from './application/task/GetTaskVersions.js';
import { GetProjectTaskVersions } from './application/task/GetProjectTaskVersions.js';
import { RestoreTaskVersion } from './application/task/RestoreTaskVersion.js';
import { TaskApprovalService } from './application/task/TaskApprovalService.js';
import { RejectTaskApproval } from './application/task/RejectTaskApproval.js';
import { WithdrawTaskApproval } from './application/task/WithdrawTaskApproval.js';
import { MoveTask } from './application/task/MoveTask.js';
import { DrizzleEmailActionTokenRepository } from './infrastructure/repositories/DrizzleEmailActionTokenRepository.js';
import { CreateEmailActionToken } from './application/email-action/CreateEmailActionToken.js';
import { EmailActionService } from './application/email-action/EmailActionService.js';
import { DeleteTask } from './application/task/DeleteTask.js';
import { PrepareTaskMerge } from './application/task/PrepareTaskMerge.js';
import { CommitTaskMerge } from './application/task/CommitTaskMerge.js';
import { taskMergeAccess } from './application/task/taskMergeAccess.js';
import { DrizzleTaskMergeRepository } from './infrastructure/repositories/DrizzleTaskMergeRepository.js';
import { ListTrashedTasks } from './application/task/ListTrashedTasks.js';
import { RestoreDeletedTask } from './application/task/RestoreDeletedTask.js';
import { PurgeDeletedTask } from './application/task/PurgeDeletedTask.js';
import {
  DEFAULT_TRASH_RETENTION_DAYS,
  PurgeTrashedTasks,
} from './application/task/PurgeTrashedTasks.js';
import { AiActionBatchService } from './application/ai-action/AiActionBatchService.js';
import { DrizzleAiActionBatchRepository } from './infrastructure/repositories/DrizzleAiActionBatchRepository.js';
import { LinkCommit } from './application/task/LinkCommit.js';
import { UnlinkCommit } from './application/task/UnlinkCommit.js';
import { ListTaskCommits } from './application/task/ListTaskCommits.js';
import { SyncTaskCommits } from './application/task/SyncTaskCommits.js';
import { UploadTaskAttachment } from './application/task/UploadTaskAttachment.js';
import { DeleteTaskAttachment } from './application/task/DeleteTaskAttachment.js';
import { ListTaskAttachments } from './application/task/ListTaskAttachments.js';
import { GetTaskAttachment } from './application/task/GetTaskAttachment.js';
import { ListTaskComments } from './application/task/ListTaskComments.js';
import { AcknowledgeTaskComment } from './application/task/AcknowledgeTaskComment.js';
import { MysqlCommentAcknowledgementRepository } from './infrastructure/repositories/MysqlCommentAcknowledgementRepository.js';
import { GetProjectWorkerActivity } from './application/live/GetProjectWorkerActivity.js';
import { MysqlTaskWorkerActivityRepository } from './infrastructure/repositories/MysqlTaskWorkerActivityRepository.js';
import { ListTaskCommentsForAgent } from './application/task/ListTaskCommentsForAgent.js';
import { MaybeReopenForClarification } from './application/task/MaybeReopenForClarification.js';
import { HttpTelegramClient } from './infrastructure/telegram/HttpTelegramClient.js';
import { GroqVoiceTranscriber } from './infrastructure/groq/GroqVoiceTranscriber.js';
import { DrizzleTelegramOutboundRepository } from './infrastructure/repositories/DrizzleTelegramOutboundRepository.js';
import { DrizzleTelegramRalphQuestionRepository } from './infrastructure/repositories/DrizzleTelegramRalphQuestionRepository.js';
import { DrizzleTelegramTaskDraftRepository } from './infrastructure/repositories/DrizzleTelegramTaskDraftRepository.js';
import { DrizzleTelegramChatWorkspaceRepository } from './infrastructure/repositories/DrizzleTelegramChatWorkspaceRepository.js';
import { DrizzleTelegramTaskMessageRepository } from './infrastructure/repositories/DrizzleTelegramTaskMessageRepository.js';
import { DrizzleTelegramMessageTaskRepository } from './infrastructure/repositories/DrizzleTelegramMessageTaskRepository.js';
import { DrizzleTelegramGroupOwnerRepository } from './infrastructure/repositories/DrizzleTelegramGroupOwnerRepository.js';
import { DrizzleTelegramWorkGroupRepository } from './infrastructure/repositories/DrizzleTelegramWorkGroupRepository.js';
import { DrizzleTelegramGroupMemberRepository } from './infrastructure/repositories/DrizzleTelegramGroupMemberRepository.js';
import { SyncTelegramGroupMembers } from './application/telegram/SyncTelegramGroupMembers.js';
import { ManageTelegramWorkGroups } from './application/telegram/ManageTelegramWorkGroups.js';
import { DrizzleProjectSharingRepository } from './infrastructure/repositories/DrizzleProjectSharingRepository.js';
import type { Task } from './domain/task/Task.js';
import { TaskVisibility } from './application/project/TaskVisibility.js';
import { ManageProjectSharing } from './application/project/ManageProjectSharing.js';
import { TelegramGroupOnboarding } from './application/telegram/TelegramGroupOnboarding.js';
import { InviteNeighbors, ListWorkspaceInviteCandidates } from './application/workspace/InviteNeighbors.js';
import { DrizzleWorkspaceNeighborsRepository } from './infrastructure/repositories/DrizzleWorkspaceNeighborsRepository.js';
import { DrizzleTelegramGroupOnboardingRepository } from './infrastructure/repositories/DrizzleTelegramGroupOnboardingRepository.js';
import { TelegramComposerService } from './application/telegram/composer/TelegramComposerService.js';
import { ConnectTelegramAccount } from './application/telegram/ConnectTelegramAccount.js';
import { GetTelegramStatus } from './application/telegram/GetTelegramStatus.js';
import { PairTelegramAccount } from './application/telegram/PairTelegramAccount.js';
import { DrizzleTelegramPairingRepository } from './infrastructure/repositories/DrizzleTelegramPairingRepository.js';
import { SendAgentTelegramNotification } from './application/telegram/SendAgentTelegramNotification.js';
import { HandleTelegramWebhook } from './application/telegram/HandleTelegramWebhook.js';
import { BroadcastTelegramNotificationByTask } from './application/telegram/BroadcastTelegramNotificationByTask.js';
import { TelegramPoller } from './application/telegram/TelegramPoller.js';
import { CreateTaskComment } from './application/task/CreateTaskComment.js';
import { UpdateTaskComment } from './application/task/UpdateTaskComment.js';
import { DeleteTaskComment } from './application/task/DeleteTaskComment.js';
import { RequestRalphCancel } from './application/task/RequestRalphCancel.js';
import { GetTaskRunDiffs } from './application/live/GetTaskRunDiffs.js';
import { RevokeRalphCancel } from './application/task/RevokeRalphCancel.js';
import { AckRalphCancel } from './application/task/AckRalphCancel.js';
import { ListNotifications } from './application/notifications/ListNotifications.js';
import { NotificationAlerts } from './application/notifications/NotificationAlerts.js';
import { CountUnreadNotifications } from './application/notifications/CountUnreadNotifications.js';
import { NotificationActionStates } from './application/notifications/NotificationActionStates.js';
import { MarkNotificationRead } from './application/notifications/MarkNotificationRead.js';
import { MarkAllNotificationsRead } from './application/notifications/MarkAllNotificationsRead.js';
import { DrizzleSecretsRepository } from './infrastructure/repositories/DrizzleSecretsRepository.js';
import { PutSecret } from './application/secrets/PutSecret.js';
import { GetSecret } from './application/secrets/GetSecret.js';
import { DeleteSecret } from './application/secrets/DeleteSecret.js';
import { ListSecretKeys } from './application/secrets/ListSecretKeys.js';
import { DrizzleAdminRepository } from './infrastructure/repositories/DrizzleAdminRepository.js';
import { ListAllProjects } from './application/admin/ListAllProjects.js';
import { ListAllUsers } from './application/admin/ListAllUsers.js';
import { ListUserProjectsWithDispatcher } from './application/admin/ListUserProjectsWithDispatcher.js';
import { ListUserProjectsWithFavorites } from './application/admin/ListUserProjectsWithFavorites.js';
import { SetUserProjectFavorite } from './application/admin/SetUserProjectFavorite.js';
import { UpdateUserAsAdmin } from './application/admin/UpdateUserAsAdmin.js';
import { DeleteUserAsAdmin, GetUserDeletionPreview } from './application/admin/DeleteUserAsAdmin.js';
import { BulkSetPlanAsAdmin } from './application/admin/BulkSetPlanAsAdmin.js';
import { SignOutUserEverywhere } from './application/admin/SignOutUserEverywhere.js';
import { SendPasswordResetAsAdmin } from './application/admin/SendPasswordResetAsAdmin.js';
import { GetAdminUserOverview } from './application/admin/GetAdminUserOverview.js';
import { DrizzleAdminAuditLog } from './infrastructure/repositories/DrizzleAdminAuditLog.js';
import { DrizzleUserActivityRepository } from './infrastructure/repositories/DrizzleUserActivityRepository.js';
import { LastSeenTracker } from './application/auth/LastSeenTracker.js';
import { DrizzleEmployeeRepository } from './infrastructure/repositories/DrizzleEmployeeRepository.js';
import { DrizzleProjectFinanceRepository } from './infrastructure/repositories/DrizzleProjectFinanceRepository.js';
import { ManageEmployees } from './application/finance/ManageEmployees.js';
import { ManageProjectFinance } from './application/finance/ManageProjectFinance.js';
import { GetProjectFinance } from './application/finance/GetProjectFinance.js';
import { DrizzleServerRepository } from './infrastructure/repositories/DrizzleServerRepository.js';
import { DrizzleSnapshotRepository } from './infrastructure/repositories/DrizzleSnapshotRepository.js';
import { DrizzleMonitoringAlertRepository } from './infrastructure/repositories/DrizzleMonitoringAlertRepository.js';
import { ShellLocalServerCollector } from './infrastructure/monitoring/ShellLocalServerCollector.js';
import { MysqlDbHealthProbe } from './infrastructure/monitoring/MysqlDbHealthProbe.js';
import { DrizzleMonitoringAlertRuleRepository } from './infrastructure/repositories/DrizzleMonitoringAlertRuleRepository.js';
import { ManageAlertRules } from './application/monitoring/ManageAlertRules.js';
import { GetMonitoringOverview } from './application/monitoring/GetMonitoringOverview.js';
import { GetAlertCenter } from './application/monitoring/GetAlertCenter.js';
import { AlertNotificationDispatcher } from './application/monitoring/AlertNotificationDispatcher.js';
import { EvaluateAlerts } from './application/monitoring/EvaluateAlerts.js';
import { CollectLocalSnapshot } from './application/monitoring/CollectLocalSnapshot.js';
import { IngestAgentSnapshot } from './application/monitoring/IngestAgentSnapshot.js';
import { ListServers } from './application/monitoring/ListServers.js';
import { ManageServers } from './application/monitoring/ManageServers.js';
import { MonitoringQueries } from './application/monitoring/MonitoringQueries.js';
import { ListMonitoredServers } from './application/monitoring/ListMonitoredServers.js';
import { MonitoringKbSnapshotWriter } from './application/monitoring/MonitoringKbSnapshotWriter.js';
import type { ServerSnapshot } from './domain/monitoring/ServerSnapshot.js';
import { createApp } from './presentation/http.js';
import { TokenCipher } from './infrastructure/llm/TokenCipher.js';
import { ChatGptDeviceAuthClient } from './infrastructure/llm/ChatGptDeviceAuthClient.js';
import { ChatGptCodexTransport } from './infrastructure/llm/ChatGptCodexTransport.js';
import { DrizzleLlmConnectionRepository } from './infrastructure/repositories/DrizzleLlmConnectionRepository.js';
import { DrizzleLlmDeviceLoginRepository } from './infrastructure/repositories/DrizzleLlmDeviceLoginRepository.js';
import { DrizzleLlmSettingsRepository } from './infrastructure/repositories/DrizzleLlmSettingsRepository.js';
import { LlmAccessService } from './application/llm/LlmAccessService.js';
import { LlmConnectionService } from './application/llm/LlmConnectionService.js';
import { LlmGateway } from './application/llm/LlmGateway.js';
import { LlmRouter } from './application/llm/LlmRouter.js';
import { LlmSettingsService } from './application/llm/LlmSettingsService.js';
import { LlmTextGenerator } from './application/llm/LlmTextGenerator.js';
import { FallbackLlmTextGenerator } from './application/llm/FallbackLlmTextGenerator.js';
import { GroqTextGenerator } from './infrastructure/groq/GroqTextGenerator.js';
import { ServerExecutionPolicy } from './application/llm/ServerExecutionPolicy.js';
import { ServerQueueRunner, type ServerQueueAdapter } from './application/llm/ServerQueueRunner.js';
import { RunAiPromptJobWithLlm } from './application/ai-prompt/RunAiPromptJobWithLlm.js';
import { aiPromptServerQueue, SERVER_AI_PROMPT_MODES } from './application/ai-prompt/aiPromptServerQueue.js';
import { RunAiConversationRunWithLlm } from './application/ai-conversation/RunAiConversationRunWithLlm.js';
import {
  aiConversationServerQueue,
  SERVER_AI_CONVERSATION_MODES,
} from './application/ai-conversation/aiConversationServerQueue.js';
import { RunCommitSyncJobWithLlm } from './application/commit-sync/RunCommitSyncJobWithLlm.js';
import { commitSyncServerQueue } from './application/commit-sync/commitSyncServerQueue.js';
import { config, sessionTtlMs } from './presentation/config.js';

const passwordHasher = new Argon2PasswordHasher();
const now = (): Date => new Date();

const userRepo = new DrizzleUserRepository(db);
const sessionRepo = new DrizzleSessionRepository(db);
const passwordResetTokenRepo = new DrizzlePasswordResetTokenRepository(db);
const projectRepo = new DrizzleProjectRepository(db);
const productTelemetryRepo = new DrizzleProductTelemetryRepository(db);
// Read-only permission lookups (admin flag, hidden project, membership, approvers, shared-project
// rules) are memoized for the duration of one GET request (requestMemoScope): a task list asks
// them once per task. Nothing is cached across requests.
const requestMemo = new RequestMemo();
// Один проект в нескольких пространствах (db/182): правила видимости задач. Пространство
// запроса берём из контекста X-Workspace-Id (объявлен ниже, читается только во время запроса).
const projectSharingRepo = new DrizzleProjectSharingRepository(db, requestMemo);
const taskVisibility = new TaskVisibility({
  sharing: projectSharingRepo,
  currentWorkspaceId: (userId) => requestWorkspaceContext.get(userId)?.workspace?.id ?? null,
  isSystemAdmin,
});
const projectMemberRepo = new DrizzleProjectMemberRepository(db, taskVisibility, requestMemo);
const projectInviteRepo = new DrizzleProjectInviteRepository(db);
const workspaceInviteRepo = new DrizzleWorkspaceInviteRepository(db);
const recentTaskViewRepo = new DrizzleRecentTaskViewRepository(db, projectMemberRepo);
const projectViewRepo = new DrizzleProjectViewRepository(db);

// === Пространства (workspaces) ===
const workspaceRepo = new DrizzleWorkspaceRepository(db);
const workspaceProjectAccessRepo = new DrizzleWorkspaceProjectAccessRepository(db);
const workspaceService = new WorkspaceService({
  repo: workspaceRepo,
  members: projectMemberRepo,
  projects: projectRepo,
  users: userRepo,
  // Выключение воркера уводит задачи из его колонки в черновики (db/152). Ленивая
  // обёртка, а не прямая ссылка: taskRepo собирается ниже по файлу, и обращение к нему
  // здесь упало бы в TDZ ещё на старте процесса.
  tasks: {
    bulkChangeStatus: (projectIds, from, to) => taskRepo.bulkChangeStatus(projectIds, from, to),
  },
  idGen: idGenerator,
});
// Воркер пространства (db/152): одна политика на все двери в статус 'todo'.
const workerPolicy = new WorkerPolicy({ projects: projectRepo, workspaces: workspaceRepo });
// HTTP requests keep a validated workspace snapshot. Background jobs resolve the
// explicit actor preference; creating a project never redirects to another team.
const requestWorkspaceContext = new RequestWorkspaceContext();
const resolveWorkspaceId = async (userId: string): Promise<string> => {
  const scope = requestWorkspaceContext.get(userId);
  if (scope) {
    if (!scope.workspace) throw new Error('workspace_not_found');
    return scope.workspace.id;
  }
  return resolveWorkspaceForNewProject(
    {
      getCurrentWorkspaceId: (uid) => workspaceRepo.getCurrentWorkspaceId(uid),
      getWorkspaceKind: async (workspaceId) => (await workspaceRepo.getById(workspaceId))?.kind ?? null,
      findSoleTeamWorkspaceForUser: (uid) => workspaceRepo.findSoleTeamWorkspaceForUser(uid),
      findAnotherForUser: (uid) => workspaceRepo.findAnotherForUser(uid, ''),
    },
    userId,
  );
};
// Активное пространство для листинга проектов: id + kind (null = нет пространств → пустой список).
// Both kinds use the request workspace snapshot; there is no cross-workspace hub.
const resolveActiveWorkspace = async (
  userId: string,
): Promise<{ id: string; kind: WorkspaceKind } | null> => {
  const scope = requestWorkspaceContext.get(userId);
  if (scope) return scope.workspace;
  const current = await workspaceRepo.getCurrentWorkspaceId(userId);
  const id = current ?? (await workspaceRepo.findAnotherForUser(userId, ''));
  if (!id) return null;
  const ws = await workspaceRepo.getById(id);
  return ws ? { id: ws.id, kind: ws.kind } : null;
};
// Создаёт пространство по умолчанию новому юзеру + делает активным (для Register).
// Личное пространство (kind='default') содержит только собственные проекты и задачи.
const createDefaultWorkspace = async (userId: string, displayName: string): Promise<void> => {
  await workspaceService.create(userId, {
    name: `Пространство ${displayName}`,
    icon: null,
    kind: 'default',
  });
};
// Legacy clients without an explicit request workspace can still follow deep links.
const setActiveWorkspaceForProject = async (userId: string, projectId: string): Promise<void> => {
  const wsId = await projectRepo.getWorkspaceId(projectId);
  if (!wsId) return;
  const ws = await workspaceRepo.getById(wsId);
  if (!ws) return;
  const current = await workspaceRepo.getCurrentWorkspaceId(userId);

  if (current === wsId) return;
  const membership = await workspaceRepo.getMembership(wsId, userId);
  if (membership) await workspaceRepo.setCurrentWorkspace(userId, wsId);
};
// Real-time-доставка: хаб + декоратор поверх Drizzle-репозитория. Любое создание
// уведомления автоматически push'ится подписчикам SSE.
const notificationHub = new NotificationHub();
// Web Push (db/184): every bell notification also goes to the recipient's devices. Without
// configuration the VAPID keys are generated on first use and stored in the DB; the private key
// is encrypted with the same secret as the LLM subscription tokens (plain without a secret).
const pushSubscriptionRepo = new DrizzlePushSubscriptionRepository(db);
const vapidKeys = new VapidKeyProvider({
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
const vapidSubject = ((): string => {
  const explicit = process.env['VAPID_SUBJECT']?.trim();
  if (explicit) return explicit;
  const app = process.env['APP_URL'] ?? process.env['PUBLIC_APP_URL'] ?? '';
  return /^https:\/\/(?!localhost[:/]|localhost$)/u.test(app) ? app.replace(/\/$/u, '') : 'https://projectsflow.ru';
})();
const pushNotificationDispatcher = new PushNotificationDispatcher({
  subscriptions: pushSubscriptionRepo,
  sender: new WebPushSender({ proxy: process.env['WEB_PUSH_HTTP_PROXY'] || undefined }),
  vapid: vapidKeys,
  subject: vapidSubject,
  // The same recipient check as for toasts (notificationAlerts below).
  canReceive: (userId, notification): Promise<boolean> => notificationAlerts.canReceive(userId, notification),
});
const notificationRepo = new PublishingNotificationRepository(
  new DrizzleNotificationRepository(db),
  new CompositeNotificationPublisher([notificationHub, pushNotificationDispatcher]),
);
const notificationAlerts = new NotificationAlerts({ repo: notificationRepo, workspaces: workspaceRepo });

// === Лента действий (activity feed) ===
const activityRepo = new DrizzleActivityRepository(db, projectMemberRepo);
// best-effort рекордер: инжектится в мутирующие use-case'ы (создание/статус/удаление задач,
// комментарии, создание проекта, изменения участников). Резолвит пространство по проекту.
// Исходящие вебхуки проекта (db/138, срез 6). DispatchWebhook фан-аутит события ленты
// подписанным вебхукам. activityRecorder — подкласс, который после записи события ленты
// делает best-effort доставку: так «создание задачи доставляет подписанный POST» достигается
// через wiring, без правки CreateTask и всех ~40 мест инъекции activityRecorder.
const projectWebhookRepo = new DrizzleProjectWebhookRepository(db);
const dispatchWebhook = new DispatchWebhook({
  webhooks: projectWebhookRepo,
  idGen: idGenerator,
});
const manageWebhooks = new ManageWebhooks({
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
// есть. delegate/set_priority — доменно и в движке поддержаны, но их боевой эффект пока не
// подключён (требует резолва актора/прав); в UI/журнале правило создаётся и валидируется.
const projectWorkflowRepo = new DrizzleProjectWorkflowRepository(db);
const workflowEffects: {
  sendTelegram?: (projectId: string, message: string, taskId: string | null) => Promise<void>;
  triggerWebhook?: (projectId: string, event: WebhookEvent) => Promise<void>;
} = {};
const runWorkflow = new RunWorkflow({
  workflows: projectWorkflowRepo,
  runner: new EffectWorkflowActionRunner({
    sendTelegram: (p, m, t) => workflowEffects.sendTelegram?.(p, m, t) ?? Promise.resolve(),
    triggerWebhook: (p, e) => workflowEffects.triggerWebhook?.(p, e) ?? Promise.resolve(),
  }),
});
const activityRecorder = new WorkflowDispatchingActivityRecorder(
  {
    activity: activityRepo,
    resolveWorkspaceId: (projectId) => projectRepo.getWorkspaceId(projectId),
    idGen: idGenerator,
  },
  dispatchWebhook,
  runWorkflow,
);
const manageWorkflows = new ManageWorkflows({
  projects: projectRepo,
  members: projectMemberRepo,
  workflows: projectWorkflowRepo,
  idGen: idGenerator,
});
const projectJoinRequestRepo = new DrizzleProjectJoinRequestRepository(db);
// Живое состояние приглашений и запросов доступа: кнопки «Принять» только там, где ещё есть
// на что отвечать (колокольчик, лента «Действие», бейджи).
const notificationActionStates = new NotificationActionStates({
  repo: notificationRepo,
  joinRequests: projectJoinRequestRepo,
  projectInvites: projectInviteRepo,
  workspaceInvites: workspaceInviteRepo,
  hasProjectAccess: async (projectId, userId) => (await projectMemberRepo.findForProject(projectId, userId)) !== null,
  isWorkspaceMember: async (workspaceId, userId) => (await workspaceRepo.getMembership(workspaceId, userId)) !== null,
  now,
});
const getActivityFeed = new GetActivityFeed({
  activity: activityRepo,
  notifications: notificationRepo,
  actionStates: notificationActionStates,
  // Объявлен ниже — зовём через замыкание (к моменту запросов уже инициализирован).
  hiddenTaskIds: (userId, refs) => hiddenTaskIds(userId, refs),
});
// GC: чистим события старше 30 дней (на старте + раз в сутки).
const ACTIVITY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const sweepActivity = (): void => {
  void activityRepo.deleteOlderThan(new Date(Date.now() - ACTIVITY_TTL_MS)).catch(() => {});
};
sweepActivity();
setInterval(sweepActivity, 24 * 60 * 60 * 1000).unref();
// Real-time-события (task/project changed) для live-обновления UI без перезагрузки.
// Транслируются всем участникам проекта по тому же SSE-коннекту, что и уведомления.
const realtimeHub = new RealtimeHub();
const projectEventBroadcaster: ProjectEventBroadcaster = new ProjectEventBroadcaster({
  members: projectMemberRepo,
  publisher: realtimeHub,
  currentTabId: () => requestTabContext.current(),
  // Общий проект (db/182): события задачи — только тем, кому она видна. taskRepo объявлен
  // ниже — берём через замыкание (к моменту событий уже инициализирован).
  taskAudience: async (projectId: string, taskId: string, userIds: readonly string[]): Promise<string[]> => {
    if ((await projectSharingRepo.loadMany([projectId])).size === 0) return [...userIds];
    const task: Task | null = await taskRepo.getByIdIncludingDeleted(taskId);
    return task ? taskVisibility.filterAudience(task, userIds) : [...userIds];
  },
});
// Дисковый JSON-кэш публичных досок (0 SELECT при выдаче /api/public/boards/* и /p/:slug.md).
// Ссылка объявляется до notify*, сам инстанс создаётся сразу после taskRepo/taskCommentRepo.
let publicBoardSnapshotCache: FilePublicBoardSnapshotCache | null = null;

// Best-effort: ошибка резолва участников не должна влиять на основной запрос.
const notifyTaskChanged = (projectId: string, extraUserIds: readonly string[] = []): void => {
  publicBoardSnapshotCache?.scheduleRefreshProject(projectId);
  void projectEventBroadcaster.broadcast(projectId, 'task_changed', extraUserIds).catch(() => {});
};
const notifyProjectChanged = (projectId: string): void => {
  publicBoardSnapshotCache?.scheduleRefreshProject(projectId);
  void projectEventBroadcaster.broadcast(projectId, 'project_changed').catch(() => {});
};
// SSE comment_added — для Ralph-диспетчера (мгновенная реакция вместо polling'а).
const notifyCommentAdded = (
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
const notifyStatusChanged = (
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
const githubTokenRepo = new DrizzleGithubTokenRepository(db);

// Email: SMTP если задан SMTP_HOST, иначе логирующая заглушка (dev без почтовика).
const emailSender: EmailSender = process.env['SMTP_HOST']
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
const appBaseUrl =
  process.env['APP_URL'] ?? process.env['PUBLIC_APP_URL'] ?? 'http://localhost:5173';

// Приёмка задач руководителем (db/150): одна политика для MoveTask и системных потоков
// закрытия задач (close-proposal, commit-sync, Telegram-композер).
const taskApprovalService = new TaskApprovalService({
  workspaces: workspaceRepo,
  projectWorkspaceIds: (projectId) => projectSharingRepo.workspaceIdsOf(projectId),
});
// Пространство создания задачи общего проекта (db/182): явно переданное или пространство
// запроса (X-Workspace-Id), если человек в нём участник; иначе основное, если он участник
// основного; иначе его единственное подключённое пространство. null — основное.
const resolveTaskOrigin = async (input: {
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

const githubApi = new FetchGithubApiClient(config.github.clientId);

// Один экземпляр на процесс — внутри TTL-кэш package.json. Второй экземпляр означал бы
// второй кэш и удвоенный поход в GitHub: читатель нужен и «Сайту проекта», и кнопке перевода.
const projectPackageJsonReader = new GithubProjectPackageJsonReader({
  projects: projectRepo,
  tokens: githubTokenRepo,
  api: githubApi,
});
const deviceFlowStore = new DeviceFlowStore();
const kbRepo = new GithubKbRepository(githubApi);
const kbDocumentRepo = new DrizzleKbDocumentRepository(db);

const secretsRepo = new DrizzleSecretsRepository(db);
const taskVersionRepo = new DrizzleTaskVersionRepository(db);
let taskChangeNotifications: DispatchTaskChangeNotifications | undefined;
// Повторяющиеся задачи (db/185): следующий повтор ставится из того же центрального потока
// изменений, что и уведомления, — так его ставит любой путь перевода задачи в 'done'.
let recurringTasks: SpawnNextRecurringTask | undefined;
const taskVersionRecorder = new TaskVersionRecorder({
  onChanged: async (change) => {
    // Независимые подписчики: сбой рассылки не должен отменять повтор и наоборот.
    const results = await Promise.allSettled([
      taskChangeNotifications?.execute(change),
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
const taskRepo = new DrizzleTaskRepository(db, taskVersionRecorder, requestMemo);
// Видимые человеку задачи общих проектов (db/182) — для пост-фильтра поиска.
const visibleTaskIds = async (userId: string, taskIds: readonly string[]): Promise<ReadonlySet<string>> => {
  const list = await taskRepo.listByIds(taskIds);
  return new Set((await taskVisibility.filterTasks(userId, list)).map((task) => task.id));
};
// Общие проекты (db/182): задачи из ссылок, скрытые от человека правилами. Ссылка
// оценивается в своём проекте: задача, уехавшая в другой проект, — как задача основного
// пространства (автор и ответственный — прежние); удалённая насовсем — задача основного
// пространства без автора и ответственного. Задачи обычных проектов не скрыты.
const hiddenTaskIds = async (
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
const taskCommitRepo = new DrizzleTaskCommitRepository(db);
const taskAttachmentRepo = new DrizzleTaskAttachmentRepository(db);
// Бинарные вложения живут вне каталога релиза и переиспользуются HTTP-роутами и Telegram.
const uploadsDir = resolvePath(process.env['UPLOADS_DIR'] ?? 'uploads');
const attachmentStorage = new FileSystemAttachmentStorage(uploadsDir);
const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;
const MAX_COVER_BYTES = 20 * 1024 * 1024;
console.log(`[projectsflow] attachments dir: ${uploadsDir}`);
const taskCommentRepo = new DrizzleTaskCommentRepository(db);
const commentAcknowledgementRepo = new MysqlCommentAcknowledgementRepository(pool);
const taskBillingAttributionRepo = new DrizzleTaskBillingAttributionRepository(db);
const digestSettingsRepo = new DrizzleDigestSettingsRepository(db, projectMemberRepo);
const workspaceAssigneeDigestRepo = new DrizzleWorkspaceAssigneeDigestRepository(db);
const agentTokenRepo = new DrizzleAgentTokenRepository(db);
const aiPromptJobRepo = new DrizzleAiPromptJobRepository(db);
// Метеринг расхода ИИ (db/082): единый ledger + хаб RecordUsage, который зовут все
// completion-пути (live / ai_prompt / monitoring / commit_sync). См. план gleaming-munching-locket.
const usageLedgerRepo = new DrizzleUsageLedgerRepository(db);
const recordUsage = new RecordUsage({ ledger: usageLedgerRepo, idGen: idGenerator });
// Env-оверрайд МЕСЯЧНОГО лимита плана в USD (для тестов/тюнинга без деплоя). Пусто →
// PLAN_MONTHLY_USD ($50 Prime / $100 VIP). Недельный = месяц/4, 5ч = недельный×0.4.
// Напр. USAGE_PRIME_MONTHLY_USD=2 → блок Prime ловится в тесте почти сразу.
const usageCapsOverride = ((): PlanMonthlyOverride | undefined => {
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
const getUserUsage = new GetUserUsage({
  ledger: usageLedgerRepo,
  users: userRepo,
  now,
  capsOverride: usageCapsOverride,
  unlimitedUserIds: new Set((process.env.USAGE_UNLIMITED_USER_IDS ?? '')
    .split(',').map((id) => id.trim()).filter(Boolean)),
});
const buyPlan = new BuyPlan({ users: userRepo, now });
const checkBudget = new CheckBudget({ getUserUsage });
const automationRepo = new DrizzleAutomationRepository(db);
const taskSearchRepo = new DrizzleTaskSearchRepository(db, projectMemberRepo);
const adminRepo = new DrizzleAdminRepository(db);
const adminAuditLog = new DrizzleAdminAuditLog(db, idGenerator);
const userActivityRepo = new DrizzleUserActivityRepository(db);
const platformStatsRepo = new DrizzlePlatformStatsRepository(db);
const employeeRepo = new DrizzleEmployeeRepository(db);
const projectFinanceRepo = new DrizzleProjectFinanceRepository(db);

const gitTokenDelegationRepo = new DrizzleGitTokenDelegationRepository(db, idGenerator);
const manageProjectRepositoryCode = new ManageProjectRepositoryCode({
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
const kbStore = new DispatchingKbStore({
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
const agentRateLimiter = new InMemoryRateLimiter();
setInterval(() => agentRateLimiter.pruneExpired(), 10 * 60 * 1000).unref();

// Политика «авто-дефолт Ralph-диспетчера для новых проектов»: первый admin
// с активным agent-токеном. Если такого нет — null, проект остаётся в ручном
// режиме. Используется в CreateProject (web + agent flow).
const resolveDefaultDispatcher = (): Promise<string | null> =>
  pickDefaultDispatcherUserId(userRepo, agentTokenRepo);

// AI prompt-improvement: дефолтный диспетчер для Inbox-задач (без projectId).
// Логика — в resolveDefaultAiDispatcher: явный AI_PROMPT_DEFAULT_DISPATCHER_EMAIL (если
// у юзера есть активный токен) → иначе фоллбэк на первого админа с активным токеном
// (дежурный Ralph-диспетчер). Фоллбэк = «работает из коробки» даже без env.
// Кешируем на 60 сек: не лазим в БД на каждый enqueue, но подхватываем revoke токенов
// и переименования email'а.
const aiPromptDefaultDispatcherEmail = (
  process.env['AI_PROMPT_DEFAULT_DISPATCHER_EMAIL'] ?? ''
).trim().toLowerCase();
let aiPromptDispatcherCache: { userId: string | null; cachedAt: number } | null = null;
const AI_PROMPT_DISPATCHER_CACHE_TTL_MS = 60 * 1000;
const resolveDefaultAiDispatcherUserId = async (): Promise<string | null> => {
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
const aiConversationRepo = new DrizzleAiConversationRepository(db);
const aiConversationEventHub = new AiConversationEventHub();
const aiConversationService = new AiConversationService({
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
const aiPromptJobCleanup = new AiPromptJobCleanup({ aiPromptJobs: aiPromptJobRepo });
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
const envRepoAccessSecret = process.env['REPO_ACCESS_HMAC_SECRET'] ?? process.env['SECRETS_MASTER_KEY'];
if (!envRepoAccessSecret && process.env['NODE_ENV'] === 'production') {
  throw new Error(
    'REPO_ACCESS_HMAC_SECRET (or SECRETS_MASTER_KEY) must be set in production — refusing to start with the dev fallback.',
  );
}
const repoAccessSecret = envRepoAccessSecret ?? 'dev-repo-access-secret';

// Рассылка email-оповещений команде по активности проекта (с учётом пер-участниковых
// настроек и источника team/mcp). Используется роутами fire-and-forget.
const projectNotifier = new ProjectNotificationService({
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
const telegramBotToken = process.env['TELEGRAM_BOT_TOKEN'] ?? '';
const telegramBotUsername = process.env['TELEGRAM_BOT_USERNAME'] ?? null;
const telegramWebhookSecret = process.env['TELEGRAM_WEBHOOK_SECRET'] ?? null;
const telegramWebhookUrl = process.env['TELEGRAM_WEBHOOK_URL'] ?? null;
// TELEGRAM_API_BASE_URL — опциональный relay (например, CF-worker), если хостинг не
// маршрутизирует api.telegram.org (типично RU-провайдеры: часть подсетей даёт ETIMEDOUT).
// Без env — прямой канал на api.telegram.org.
const telegramApiBaseUrl =
  process.env['TELEGRAM_API_BASE_URL'] ?? 'https://api.telegram.org';
// TELEGRAM_HTTP_PROXY — HTTP(S)-proxy URL (стандарт http://user:pass@host:port) для
// всех исходящих к Telegram. Самый простой способ обойти провайдерскую блокировку.
const telegramHttpProxy = process.env['TELEGRAM_HTTP_PROXY'] || undefined;
// TELEGRAM_PROXY_CONNECT_HOST — IP, к которому прокси открывает туннель вместо api.telegram.org,
// если прокси режет Telegram по имени хоста (наш отвечает 403 с 24.09.2026).
const telegramProxyConnectHost = process.env['TELEGRAM_PROXY_CONNECT_HOST'] || undefined;

const telegramClient = new HttpTelegramClient(
  telegramBotToken,
  telegramApiBaseUrl,
  telegramHttpProxy,
  telegramProxyConnectHost,
);
const groqVoiceTranscriber = new GroqVoiceTranscriber({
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
const llmProxyUrl = process.env['OPENAI_HTTP_PROXY'] || telegramHttpProxy;
const llmTokenCipher = new TokenCipher(process.env['LLM_TOKEN_KEY']);
if (!llmTokenCipher.encrypting) {
  console.warn('[llm] LLM_TOKEN_KEY не задан — токены подписки хранятся в БД без шифрования');
}
const llmConnectionRepo = new DrizzleLlmConnectionRepository(db, llmTokenCipher);
const llmDeviceLoginRepo = new DrizzleLlmDeviceLoginRepository(db);
const llmSettingsService = new LlmSettingsService({ settings: new DrizzleLlmSettingsRepository(db) });
const llmAuthClient = new ChatGptDeviceAuthClient({
  issuer: process.env['CHATGPT_AUTH_ISSUER'],
  proxyUrl: llmProxyUrl,
});
const llmTransport = new ChatGptCodexTransport({
  baseUrl: process.env['CHATGPT_CODEX_BASE_URL'],
  proxyUrl: llmProxyUrl,
});
const llmAccessService = new LlmAccessService({ connections: llmConnectionRepo, authClient: llmAuthClient });
const llmRouter = new LlmRouter({ connections: llmConnectionRepo, provider: 'chatgpt' });
const llmConnectionService = new LlmConnectionService({
  provider: 'chatgpt',
  connections: llmConnectionRepo,
  deviceLogins: llmDeviceLoginRepo,
  authClient: llmAuthClient,
  access: llmAccessService,
  transport: llmTransport,
  settings: llmSettingsService,
});
const llmGateway = new LlmGateway({
  router: llmRouter,
  access: llmAccessService,
  transport: llmTransport,
  connections: llmConnectionRepo,
  onToolCallBlocked: (event) =>
    console.warn(
      `[llm-gateway] вызов модели заблокирован: ${event.violation} (workspace=${event.workspaceRoot ?? '—'}, user=${event.billedUserId ?? '—'})`,
    ),
});
const llmTextGenerator = new LlmTextGenerator({
  router: llmRouter,
  access: llmAccessService,
  transport: llmTransport,
  settings: llmSettingsService,
  connections: llmConnectionRepo,
});
// Разбор задач (compose, «Улучшить»): подписка ChatGPT в лимите или не подключена — запасная
// модель Groq (ключ тот же, что у расшифровки голоса), чтобы бот не ставил задачи без разбора.
const groqTextGenerator = new GroqTextGenerator({
  apiKey: process.env['GROQ_API_KEY'] ?? '',
  apiBaseUrl: process.env['GROQ_API_BASE_URL'],
  model: process.env['GROQ_TEXT_MODEL'],
  proxyUrl: process.env['GROQ_HTTP_PROXY'] || process.env['TELEGRAM_HTTP_PROXY'],
});
const aiPromptLlm = groqTextGenerator.enabled
  ? new FallbackLlmTextGenerator({
      primary: llmTextGenerator,
      fallback: groqTextGenerator,
      log: (message) => console.warn(message),
    })
  : llmTextGenerator;
// Короткие задания, которые админ перевёл на сервер (llm_settings.server_queues), сервер
// забирает сам; при недоступной подписке они завершаются ошибкой, а не уходят диспетчеру.
const llmServerPolicy = new ServerExecutionPolicy({ settings: llmSettingsService });
const llmQueueAdapters: ServerQueueAdapter[] = [];
const llmQueueRunner = new ServerQueueRunner({
  policy: llmServerPolicy,
  adapters: llmQueueAdapters,
  concurrencyPerQueue: Math.max(1, Number(process.env['LLM_SERVER_CONCURRENCY'] ?? 3) || 3),
  log: (message, error) => console.warn(message, error instanceof Error ? error.message : error ?? ''),
});
llmQueueRunner.start(1_500);
const serverHandlesAiPromptMode = async (mode: (typeof SERVER_AI_PROMPT_MODES)[number]): Promise<boolean> =>
  SERVER_AI_PROMPT_MODES.includes(mode) && (await llmServerPolicy.handles('ai_prompt'));
const telegramOutboundRepo = new DrizzleTelegramOutboundRepository(db);
const telegramRalphQuestionRepo = new DrizzleTelegramRalphQuestionRepository(db);

const connectTelegramAccount = new ConnectTelegramAccount({
  users: userRepo,
  botToken: telegramBotToken,
  maxAuthAgeSeconds: 86_400,
});
const getTelegramStatus = new GetTelegramStatus({
  users: userRepo,
  botUsername: telegramBotUsername,
  // bot_id = часть токена до «:» (публичная). Нужен фронту для кастомной login-кнопки.
  botId: telegramBotToken ? (telegramBotToken.split(':')[0] ?? null) : null,
});
const pairTelegramAccount = new PairTelegramAccount({
  repository: new DrizzleTelegramPairingRepository(db),
  botUsername: telegramBotUsername,
  enabled: Boolean(telegramBotToken),
});
// Маппинг agent-kind → user pref-toggle. Неизвестные kinds шлются без pref-чека.
// v2: добавлены ralph_answer_accepted/comment_on_my_task/task_blocked + task_done
// перемаплен на statusChange (а не taskDone) по spec multi-user-telegram-...-v2-delta.
const TG_KIND_TO_PREF = {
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
const telegramTaskMessageRepo = new DrizzleTelegramTaskMessageRepository(db);
// Задачи сообщений бота со списком (db/160): reply на сводку → комментарий к задаче.
const telegramMessageTaskRepo = new DrizzleTelegramMessageTaskRepository(db);
// Хвост старше 30 дней: на месячной давности сводку уже не комментируют.
setInterval(() => {
  void telegramMessageTaskRepo
    .deleteOlderThan(new Date(Date.now() - 30 * 24 * 3600 * 1000))
    .catch((e) => console.warn('[telegram-message-tasks] cleanup failed', e));
}, 6 * 3600 * 1000).unref();
// Привязка групповых чатов к владельцу (db/099) — для гибрид-маршрутизации задач из групп.
const telegramGroupOwnerRepo = new DrizzleTelegramGroupOwnerRepository(db);
// Рабочие Telegram-группы пространства (db/181): подключение по deep link, ручное добавление,
// «чья это группа» для бота.
const telegramWorkGroupRepo = new DrizzleTelegramWorkGroupRepository(db);
// Участники рабочих групп (db/191): снимок админов, chat_member, авторы сообщений; связанные с
// PF молча добавляются в пространство редактором.
const telegramGroupMembers = new SyncTelegramGroupMembers({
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
const telegramWorkGroups: ManageTelegramWorkGroups = new ManageTelegramWorkGroups({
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
    telegramGroupOnboarding.cancelForGroup(workspaceId, chatId),
  onActivated: async (chatId: number): Promise<void> => {
    await telegramGroupMembers.snapshotAdmins(chatId);
  },
});
const sendAgentTelegramNotification = new SendAgentTelegramNotification({
  users: userRepo,
  client: telegramClient,
  outbound: telegramOutboundRepo,
  ralphQuestionMessages: telegramRalphQuestionRepo,
  taskMessages: telegramTaskMessageRepo,
  tasks: taskRepo,
  idGen: idGenerator,
  kindToPref: TG_KIND_TO_PREF,
});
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


const deliverWorkspaceInvites = new DeliverWorkspaceInvites({
  invites: workspaceInviteRepo, workspaces: workspaceRepo, users: userRepo,
  notifications: notificationRepo, email: emailSender, emailConfigured: Boolean(process.env['SMTP_HOST']),
  telegram: sendAgentTelegramNotification, appUrl: appBaseUrl, now,
});
setInterval(deliverWorkspaceInvites.wake, 15_000).unref();
// Приглашение в пространство: по почте и пакетом «из соседних» — один и тот же use-case.
const createWorkspaceInvite = new CreateWorkspaceInvite({
  workspaces: workspaceRepo, projectAccess: workspaceProjectAccessRepo,
  invites: workspaceInviteRepo, users: userRepo, onQueued: deliverWorkspaceInvites.wake,
  idGen: idGenerator, randomToken: () => randomBytes(32).toString('hex'), now,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
});
const workspaceNeighborsRepo = new DrizzleWorkspaceNeighborsRepository(db);

// --- Рассылки админки (db/176) ---
// mailing_recipients — durable-очередь: воркер тикает каждые 5 с и шлёт не больше
// MAILING_PER_MINUTE писем в скользящую минуту (лимит SMTP-провайдера). Запуск будит очередь сразу.
const mailingRepo = new MysqlMailingRepository(pool);
const mailingTokenSecret = process.env['MAILING_TOKEN_SECRET'] || envRepoAccessSecret || 'dev-mailing-secret';
let mailingQueue: RunMailingQueue | null = null;
const mailingService = new MailingService({
  repo: mailingRepo, email: emailSender, appUrl: appBaseUrl, tokenSecret: mailingTokenSecret,
  idGen: idGenerator, now, wakeQueue: () => mailingQueue?.wake(),
});
mailingQueue = new RunMailingQueue({
  repo: mailingRepo, email: emailSender, perMinute: parsePerMinute(process.env['MAILING_PER_MINUTE']),
  unsubscribeUrl: (userId) => mailingService.unsubscribeUrl(userId), assetBaseUrl: appBaseUrl, now,
});
setInterval(mailingQueue.wake, 5_000).unref();

// --- Чат-виджет: поддержка ---
// Обращения сохраняются в support_tickets и доставляются админам/руту in-app уведомлением
// (раздел «Администрирование» → вкладка «Поддержка»; бейдж у рута через SSE). Telegram-доставка
// отключена — UI поддержки больше не обещает ответ в Telegram.
const supportTicketRepo = new DrizzleSupportTicketRepository(db);
const submitSupportTicket = new SubmitSupportTicket({
  tickets: supportTicketRepo,
  users: userRepo,
  notifications: notificationRepo,
  idGen: idGenerator,
});
// Журнал доставки уведомлений по комментарию + оркестратор (email + TG адресно).
// Единый источник «кто уведомлён» — питает меню ⋮ у комментария.
const commentNotificationLogRepo = new DrizzleCommentNotificationLogRepository(db);
const dispatchCommentNotifications = new DispatchCommentNotifications({
  notifications: notificationRepo,
  users: userRepo,
  members: projectMemberRepo,
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  email: emailSender,
  tgSend: sendAgentTelegramNotification,
  log: commentNotificationLogRepo,
  idGen: idGenerator,
  appUrl: appBaseUrl,
});

// CreateTaskComment + MaybeReopenForClarification используются и в HTTP-роутерах (см. ниже),
// и в HandleTelegramWebhook (reply→ralph-answer ветка). Один экземпляр на оба чтобы не
// дублировать конструкцию и не разъезжаться по поведению.
const createTaskCommentUseCase = new CreateTaskComment({
  onCreated: (input, comment) => dispatchCommentNotifications.execute({
    projectId: input.projectId, actorUserId: input.ownerUserId,
    source: input.actorKind === 'agent' ? 'mcp' : 'team',
    audience: { mode: input.notifyMode ?? 'all', userIds: input.notifyUserIds },
    comment,
  }),
  approval: taskApprovalService,
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  notifications: notificationRepo,
  idGen: idGenerator,
  activityRecorder,
});

// Приёмка (db/150): исполнитель забирает свою задачу из очереди утверждения. Гейт
// «только ответственный» — в use-case, снятие заморозки ровно для этого перехода — в MoveTask.
const withdrawTaskApprovalUseCase = new WithdrawTaskApproval({
  tasks: taskRepo,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
  }),
});

// Приёмка (db/150): возврат работы исполнителю. Комментарий обязателен (гейт в use-case),
// перенос делаем тем же MoveTask, что и остальные пути — политика приёмки внутри него.
const rejectTaskApprovalUseCase = new RejectTaskApproval({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  approval: taskApprovalService,
  createComment: createTaskCommentUseCase,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
  }),
});

const maybeReopenForClarification = new MaybeReopenForClarification({ tasks: taskRepo });

// --- Telegram-конструктор задач (+проект текст @ответственный) ---
// Свои репо для черновиков конструктора (db/048) и маппинга task-сообщений (db/049).
const telegramTaskDraftRepo = new DrizzleTelegramTaskDraftRepository(db);
const telegramTaskOriginRepo = new MysqlTelegramTaskOriginRepository(pool);
const reportTelegramWorkerResult = new ReportTelegramWorkerResult({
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
reportTelegramWorkerResult.wake();
const notifyIncidentGroup = new NotifyIncidentGroup({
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
setInterval(reportTelegramWorkerResult.wake, 15_000).unref();
// Пространства пользователя для выбора, куда бот кладёт задачи без проекта (db/164).
const listWorkspaceOptionsForUser = async (userId: string) =>
  (await workspaceRepo.listForUser(userId)).map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    icon: workspace.icon,
    kind: workspace.kind,
  }));
const isWorkspaceMember = async (userId: string, workspaceId: string): Promise<boolean> =>
  (await workspaceRepo.getMembership(workspaceId, userId)) !== null;
// Конструктору нужны те же use-case'ы что и HTTP/agent-роутерам; они собираются инлайн
// внутри createApp(), а здесь нам нужны собственные экземпляры (use-case'ы stateless —
// дубль безопасен). Делим только репозитории.
// AI-перефраз сообщений бота в задачи (простой/быстрый compose pass-1). Те же use-case'ы
// переиспользуются HTTP-роутами ниже (см. createApp). Best-effort — если AI недоступен,
// конструктор откатывается на ручной флоу.
const enqueueAiPromptJob = new EnqueueAiPromptJob({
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
const waitForAiPromptJob = new WaitForAiPromptJob({
  aiPromptJobs: aiPromptJobRepo,
  isAdmin: async (userId) => (await userRepo.getById(userId))?.isAdmin ?? false,
});
const telegramComposer = new TelegramComposerService({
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
  }),
});
let telegramDraftAutoCreateRunning = false;
const runTelegramDraftAutoCreate = (): void => {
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
setInterval(runTelegramDraftAutoCreate, 15_000).unref();
// v2: адресная отправка по taskId — грузит задачу и шлёт её ответственному через
// sendAgentTelegramNotification (там уже все gates — link/started/prefs/dedup/audit).
const broadcastTelegramByTask = new BroadcastTelegramNotificationByTask({
  workerResults: reportTelegramWorkerResult,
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
const closeProposalRepo = new DrizzleCloseProposalRepository(db);
const createCloseProposals = new CreateCloseProposals({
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
const confirmCloseProposal = new ConfirmCloseProposal({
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
const dismissCloseProposal = new DismissCloseProposal({
  closeProposals: closeProposalRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
});

// Подключение людей из рабочих Telegram-групп (db/181): инструкция в группе, персональное
// приглашение в личке бота, после вступления — задача из запомненного текста.
const telegramGroupOnboarding: TelegramGroupOnboarding = new TelegramGroupOnboarding({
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

const handleTelegramWebhook = new HandleTelegramWebhook({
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
    return sendWorkspacePersonalDigest.execute(workspaceId, {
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
const telegramPoller = new TelegramPoller({
  client: telegramClient,
  handler: handleTelegramWebhook,
});

// Admin-bypass: системный админ (users.is_admin) получает доступ ко всем проектам
// через requireProjectAccess. The flag is read once per request (lists check it for every
// task) and never cached across requests, so revoking admin rights applies to the next request.
configureAdminBypass(requestScopedAdminCheck(requestMemo, userRepo));

// --- Задеплоенные статические сайты проектов (self-serve воркер-раннер, db/098) ---
// SITE_ARTIFACTS_DIR в prod — вне tarball'а деплоя (переживает релизы). Поддомен собранного
// результата: <slug>.<SITE_BASE_DOMAIN>.
const siteArtifactsDir = resolvePath(process.env['SITE_ARTIFACTS_DIR'] ?? 'site-artifacts');
const siteArtifactStorage = new FileSystemSiteArtifactStorage(siteArtifactsDir);
const siteArtifactRepo = new DrizzleSiteArtifactRepository(db);
const siteEditorRepo = new DrizzleSiteEditorRepository(db);
const siteEditorService = new SiteEditorService({
  projects: projectRepo,
  members: projectMemberRepo,
  repository: siteEditorRepo,
  sites: siteArtifactRepo,
  idGen: idGenerator,
  // Промпт правки элемента идёт в чат проекта, ответ воркера возвращается в то же
  // сообщение. Связывается только здесь: сам site-editor про чат ничего не знает.
  chat: new AiConversationEditRunChatSink({ conversations: aiConversationService }),
});
const SITE_BASE_DOMAIN = process.env['SITE_BASE_DOMAIN'] ?? 'projectsflow.ru';
const MAX_SITE_BYTES = 25 * 1024 * 1024; // 25 MB на файл собранного сайта.
console.log(`[projectsflow] site artifacts dir: ${siteArtifactsDir}`);

// --- App-backend рантайм (SQLite-per-project, db/102) ---
// APPS_DATA_DIR в prod — вне tarball'а деплоя (переживает релизы), как site-artifacts.
// Один SQLite-файл на проект: apps-data/<project_id>.sqlite (квота 100 МБ на проект).
const appsDataDir = resolvePath(process.env['APPS_DATA_DIR'] ?? 'apps-data');
const appBackendRepo = new DrizzleAppBackendRepository(db);
// Надёжный журнал административного аудита Data Explorer (db/136): раскрытие секретов и прочие
// действия участников проекта живут в MariaDB, вне вытесняемого трафиком SQLite-буфера.
const appAdminAuditRepo = new DrizzleAppAdminAuditRepository(db, idGenerator);
const appDashboardSettingsRepo = new DrizzleAppDashboardSettingsRepository(db);
const appDatabaseStore = new SqliteAppDatabaseStore(appsDataDir);
// Секрет для подписи OAuth-state и шифрования client_secret провайдеров (срез 9). Стабильный
// fallback позволяет работать в dev; в prod задаётся APP_OAUTH_SECRET/SESSION_SECRET.
const appOauthSecret = process.env['APP_OAUTH_SECRET'] ?? process.env['SESSION_SECRET'] ?? 'pf-app-oauth';
const googleOAuthProvider = new HttpGoogleOAuthProvider();
const appAuthService = new AppAuthService({
  appDb: appDatabaseStore,
  idGen: idGenerator,
  now,
  secret: appOauthSecret,
  google: googleOAuthProvider,
});
const manageAppAuthProviders = new ManageAppAuthProviders({
  projects: projectRepo,
  members: projectMemberRepo,
  auth: appAuthService,
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
});
const runAppQuery = new RunAppQuery({ appBackends: appBackendRepo, appDb: appDatabaseStore });
const appRuntime = appRuntimeRouter({ authService: appAuthService, runQuery: runAppQuery, settings: appDashboardSettingsRepo });
// --- Трафик опубликованного приложения (db/137): приём визитов + чтение агрегатов ---
// session_hash — посоленный, ротируемый по дню SHA-256 (обезличенный подсчёт уникальных сессий;
// не трекинг между днями). Соль из env со стабильным fallback'ом. IP/raw UA НЕ хранятся.
const appTrafficRepo = new DrizzleAppTrafficRepository(db);
const appVisitRateLimiter = new InMemoryRateLimiter();
setInterval(() => appVisitRateLimiter.pruneExpired(), 5 * 60_000).unref();
const analyticsSalt = process.env['APP_ANALYTICS_SALT'] ?? process.env['SESSION_SECRET'] ?? 'pf-app-analytics';
const recordAppVisit = new RecordAppVisit({
  traffic: appTrafficRepo,
  rateLimiter: appVisitRateLimiter,
  hashSession: (raw) => createHash('sha256').update(`${analyticsSalt}:${raw}`).digest('hex'),
  now,
});
const appAnalyticsRuntime = appAnalyticsRouter({ recordAppVisit });
const getAppTraffic = new GetAppTraffic({ projects: projectRepo, members: projectMemberRepo, traffic: appTrafficRepo });
// app-ключ: случайный публичный идентификатор приложения; храним только SHA-256 (как agent-токены).
const provisionAppBackend = new ProvisionAppBackend({
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
  projects: projectRepo,
  members: projectMemberRepo,
  genKey: () => `pfapp_${randomBytes(24).toString('hex')}`,
  hashKey: (k) => createHash('sha256').update(k).digest('hex'),
});
const getAppBackendStatus = new GetAppBackendStatus({
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
  projects: projectRepo,
  members: projectMemberRepo,
});
console.log(`[projectsflow] apps data dir: ${appsDataDir}`);

// --- file-sync (PF Desktop Companion, миграция db/044) ---
const syncBlobsDir = resolvePath(process.env['SYNC_BLOBS_DIR'] ?? 'sync-blobs');
const blobStorage = new FileSystemBlobStorage(syncBlobsDir);
const SYNC_MAX_BLOB_BYTES = Number(process.env['SYNC_MAX_BLOB_BYTES'] ?? 100 * 1024 * 1024); // 100 MB/файл
const SYNC_DRAFT_PIN_SECONDS = Number(process.env['SYNC_DRAFT_PIN_SECONDS'] ?? 6 * 60 * 60); // 6h
const SYNC_DRAFT_MAX_AGE_SECONDS = Number(process.env['SYNC_DRAFT_MAX_AGE_SECONDS'] ?? 24 * 60 * 60); // 24h
// Server-authoritative ignore-set (обе стороны тянут и сверяют hash). См. дизайн §5.
const SYNC_IGNORE_SET = [
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'bin',
  'obj',
  '.idea',
  '.vs',
  '.DS_Store',
  'Thumbs.db',
];
const fileSyncService = new FileSyncService({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  repo: new DrizzleFileSyncRepository(db),
  storage: blobStorage,
  idGen: idGenerator,
  now,
  serverIgnoreSet: SYNC_IGNORE_SET,
  draftPinTtlSeconds: SYNC_DRAFT_PIN_SECONDS,
  maxBlobBytes: SYNC_MAX_BLOB_BYTES,
});
console.log(`[projectsflow] sync blobs dir: ${syncBlobsDir}`);
// Periodic GC: abort stale draft-снепшоты + удалить осиротевшие непинованные блобы.
setInterval(
  () => {
    void fileSyncService
      .pruneExpired(SYNC_DRAFT_MAX_AGE_SECONDS, 500)
      .then((r) => {
        if (r.abortedDrafts > 0 || r.deletedBlobs > 0) {
          console.log(`[projectsflow] sync-gc: aborted ${r.abortedDrafts} drafts, deleted ${r.deletedBlobs} blobs`);
        }
      })
      .catch((e) => console.error('[projectsflow] sync-gc error:', e));
  },
  10 * 60 * 1000,
).unref();

// ===== LIVE-вкладка задачи (db/053): стрим действий Ralph-воркера =====
// Task-scoped firehose live-событий (только для открытых SSE-вкладок; НЕ per-user bus).
const liveEventHub = new LiveEventHub();
const liveRepo = new DrizzleLiveRepository(db);
const taskMergeAccessCheck = taskMergeAccess({ projects: projectRepo, members: projectMemberRepo, tasks: taskRepo });
// Единая лента логов дашборда (срез 2): сливает административный аудит (MariaDB, db/136),
// рантайм-аудит приложения (per-project SQLite) и события воркера (live-сессии) в одну
// ленту с чисткой detail от секретов. publish-источник пока не подключён — категория пустая.
const queryAppLogs = new QueryAppLogs({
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
const liveService = new LiveService({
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
const sweepSiteEditorJobs = (): void => {
  void siteEditorService.sweepStaleRunningJobs().catch(() => {});
  void siteEditorService.sweepStaleQueuedJobs().catch(() => {});
};
sweepSiteEditorJobs();
setInterval(sweepSiteEditorJobs, 5 * 60_000).unref();

// Автоочистка корзины задач (db/134): без неё мягко удалённые задачи копились бы в tasks
// бессрочно вместе с комментариями, версиями и вложениями. Срок хранения настраивается
// через TASK_TRASH_RETENTION_DAYS. Подметаем на старте и раз в час — задержка в час
// на фоне 30 дней хранения не значима.
const trashRetentionDays =
  Number(process.env['TASK_TRASH_RETENTION_DAYS']) || DEFAULT_TRASH_RETENTION_DAYS;
const purgeTrashedTasks = new PurgeTrashedTasks({ tasks: taskRepo });
void purgeTrashedTasks.execute(trashRetentionDays).catch(() => {});
setInterval(() => {
  void purgeTrashedTasks.execute(trashRetentionDays).catch(() => {});
}, 60 * 60_000).unref();

// ===== Чат пространства (db/075): общий канал участников пространства =====
// Workspace-scoped firehose событий чата (только для открытых SSE-вкладок; НЕ per-user bus).
const chatEventHub = new ChatEventHub();
const workspaceEventBroadcaster = new WorkspaceEventBroadcaster({
  members: workspaceRepo,
  publisher: realtimeHub,
});
const chatService = new ChatService({
  repo: new DrizzleChatRepository(db),
  workspaces: workspaceRepo,
  chatEventHub,
  broadcaster: workspaceEventBroadcaster,
  mentions: new DispatchChatMentionNotifications({ notifications: notificationRepo, idGen: idGenerator }),
  idGen: idGenerator,
});

const agentTokenHasher = new Sha256AgentTokenHasher();
const agentDeviceCodeStore = new InMemoryAgentDeviceCodeStore();

// Periodic cleanup истёкших pending device-code'ов (10 min TTL → каждые 5 min достаточно).
// Если процесс рестартится — все pending'и теряются, что норм: юзер просто запросит новый.
setInterval(
  () => {
    const pruned = agentDeviceCodeStore.pruneExpired(new Date());
    if (pruned > 0) console.log(`[projectsflow] device-code: pruned ${pruned} expired`);
  },
  5 * 60 * 1000,
).unref();

// ===== Мониторинг серверов (миграции db/050-052) =====
const serverRepo = new DrizzleServerRepository(db);
const snapshotRepo = new DrizzleSnapshotRepository(db);
const monitoringAlertRepo = new DrizzleMonitoringAlertRepository(db);
const monitoringAlertRuleRepo = new DrizzleMonitoringAlertRuleRepository(db);
const localServerCollector = new ShellLocalServerCollector();
const alertNotificationDispatcher = new AlertNotificationDispatcher({
  notifications: notificationRepo,
  sendTelegram: sendAgentTelegramNotification,
  members: projectMemberRepo,
  email: emailSender,
  idGen: idGenerator,
  appUrl: appBaseUrl,
});
const evaluateAlerts = new EvaluateAlerts({
  alerts: monitoringAlertRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  projects: projectRepo,
  notifier: alertNotificationDispatcher,
  rules: monitoringAlertRuleRepo,
  idGen: idGenerator,
  now,
  // Авто-анализ critical-алерта через диспетчера (db/063). enqueueMonitoringAnalysisJob
  // объявлен ниже — замыкание вызывается в рантайме (при алерте), не при инициализации.
  autoAnalyzeCriticalAlert: async (input) => {
    await enqueueMonitoringAnalysisJob.enqueueAuto(input);
  },
});
// Хук: после сохранения любого снимка (local-collect / agent-ingest) оцениваем алерты.
const onMonitoringSnapshotStored = (
  snapshot: ServerSnapshot,
  prev: ServerSnapshot | null,
): void => {
  void evaluateAlerts
    .onSnapshotStored(snapshot, prev)
    .catch((e) => console.warn('[monitoring] alert eval failed:', e));
  // Лёгкий realtime-сигнал участникам: страница «Мониторинг» перекрасит статус без polling'а.
  void projectEventBroadcaster
    .broadcastSnapshotStored(snapshot.projectId, snapshot.serverId, snapshot.status)
    .catch(() => {});
};
const collectLocalSnapshot = new CollectLocalSnapshot({
  servers: serverRepo,
  snapshots: snapshotRepo,
  collector: localServerCollector,
  idGen: idGenerator,
  now,
  dbHealthProbe: new MysqlDbHealthProbe(pool),
  onSnapshotStored: onMonitoringSnapshotStored,
});
const ingestAgentSnapshot = new IngestAgentSnapshot({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  idGen: idGenerator,
  now,
  onSnapshotStored: onMonitoringSnapshotStored,
});
const manageServers = new ManageServers({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  idGen: idGenerator,
  collectLocal: collectLocalSnapshot,
  rateLimiter: agentRateLimiter,
});
const listServersUseCase = new ListServers({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
});
const monitoringQueries = new MonitoringQueries({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
});
const manageAlertRules = new ManageAlertRules({
  projects: projectRepo,
  members: projectMemberRepo,
  rules: monitoringAlertRuleRepo,
});
const listMonitoredServers = new ListMonitoredServers({ servers: serverRepo });
const monitoringOverview = new GetMonitoringOverview({
  listProjects: new ListProjects({ members: projectMemberRepo, resolveActiveWorkspace }),
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
});
const monitoringAlertCenter = new GetAlertCenter({
  listProjects: new ListProjects({ members: projectMemberRepo, resolveActiveWorkspace }),
  servers: serverRepo,
  alerts: monitoringAlertRepo,
});
// AI-анализ мониторинга через диспетчера (db/063) — зеркало ai_prompt_jobs.
const monitoringAnalysisJobRepo = new DrizzleMonitoringAnalysisJobRepository(db);
const enqueueMonitoringAnalysisJob = new EnqueueMonitoringAnalysisJob({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  rateLimiter: agentRateLimiter,
  serverHandles: () => llmServerPolicy.handles('monitoring'),
});
const waitForMonitoringAnalysisJob = new WaitForMonitoringAnalysisJob({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  isAdmin: async (userId) => (await userRepo.getById(userId))?.isAdmin ?? false,
});
const listServerAnalysisHistory = new ListServerAnalysisHistory({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
});
const listPendingMonitoringAnalysisJobs = new ListPendingMonitoringAnalysisJobs({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  serverHandles: () => llmServerPolicy.handles('monitoring'),
});
const claimMonitoringAnalysisJob = new ClaimMonitoringAnalysisJob({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  checkBudget,
});
const completeMonitoringAnalysisJob = new CompleteMonitoringAnalysisJob({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  recordUsage,
});
llmQueueAdapters.push(
  monitoringAnalysisServerQueue({
    monitoringAnalysisJobs: monitoringAnalysisJobRepo,
    claim: claimMonitoringAnalysisJob,
    run: new RunMonitoringAnalysisJobWithLlm({
      complete: completeMonitoringAnalysisJob,
      llm: llmTextGenerator,
    }),
  }),
);
// Housekeeping каждые 60 сек (зеркало ai-prompt cleanup).
const monitoringAnalysisJobCleanup = new MonitoringAnalysisJobCleanup({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
});
setInterval(() => {
  void monitoringAnalysisJobCleanup
    .runOnce(new Date())
    .then((r) => {
      if (r.cancelled > 0 || r.deleted > 0) {
        console.log(`[monitoring-analysis-cleanup] cancelled=${r.cancelled} deleted=${r.deleted}`);
      }
    })
    .catch((err) => console.warn('[monitoring-analysis-cleanup] failed:', err));
}, 60 * 1000).unref();

// Ежедневная commit-sync (db/072): планировщик ставит job, диспетчер матчит коммиты с
// задачами, сервер двигает статусы по порогу. Зеркало monitoring_analysis_jobs.
const commitSyncJobRepo = new DrizzleCommitSyncJobRepository(db);
// Shared one-click action infrastructure is created before commit-sync so the
// 17:00 consolidated review can embed task actions directly in its rich table.
const emailActionTokenRepo = new DrizzleEmailActionTokenRepository(db);
const telegramDigestActionDeliveryRepo =
  new DrizzleTelegramDigestActionDeliveryRepository(db);
const createEmailActionToken = new CreateEmailActionToken({
  tokens: emailActionTokenRepo,
  idGen: idGenerator,
  now,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
});
const manageAppBackendData = new ManageAppBackendData({
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
  adminAudit: appAdminAuditRepo,
  projects: projectRepo,
  members: projectMemberRepo,
});
const manageAppDashboardSettings = new ManageAppDashboardSettings({
  projects: projectRepo,
  members: projectMemberRepo,
  settings: appDashboardSettingsRepo,
  // Срез 4: security-скан читает схему приложения и durable-аудит (db/136), чтобы находить
  // публичные таблицы с чувствительными колонками и недавнее снятие флага sensitive.
  appBackends: appBackendRepo,
  adminAudit: appAdminAuditRepo,
});
const enqueueCommitSyncJob = new EnqueueCommitSyncJob({
  projects: projectRepo,
  workspaces: workspaceRepo,
  commitSyncPolicy: new CommitSyncPolicy({ projects: projectRepo, workspaces: workspaceRepo }),
  automation: automationRepo,
  tasks: taskRepo,
  listProjectCommits: new ListProjectCommits({
    projects: projectRepo,
    members: projectMemberRepo,
    tokens: githubTokenRepo,
    api: githubApi,
  }),
  commitSyncJobs: commitSyncJobRepo,
  tokens: githubTokenRepo,
});
const listPendingCommitSyncJobs = new ListPendingCommitSyncJobs({
  commitSyncJobs: commitSyncJobRepo,
  // Пока очередь исполняет сервер (подписка ChatGPT), диспетчер её не видит.
  serverHandles: () => llmServerPolicy.handles('commit_sync'),
});
const claimCommitSyncJob = new ClaimCommitSyncJob({ commitSyncJobs: commitSyncJobRepo, checkBudget });
// Объединённый дайджест сверки коммитов: собирает результаты нескольких проектов батча в одно
// сообщение (db/143). Готовит per-project payload'ы — PrepareCommitReviewResult.
const sendWorkspaceCommitReview = new SendWorkspaceCommitReview({
  telegram: telegramClient,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  messageTasks: telegramMessageTaskRepo,
});
const prepareCommitReviewResult = new PrepareCommitReviewResult({
  settings: workspaceAssigneeDigestRepo,
  projects: projectRepo,
  tasks: taskRepo,
  createEmailActionToken,
  appUrl: appBaseUrl,
});
// Живой прогресс сверки коммитов в Telegram (db/145): одно редактируемое сообщение на многопроектный
// плановый батч (⏳→✅/⚠️), удаляется в финале и заменяется свёрнутым итогом.
const commitSyncBatchProgressRepo = new DrizzleCommitSyncBatchProgressRepository(db);
const commitSyncBatchProgress = new CommitSyncBatchProgress({
  telegram: telegramClient,
  commitSyncJobs: commitSyncJobRepo,
  progress: commitSyncBatchProgressRepo,
});
const flushCommitSyncBatch = new FlushCommitSyncBatch({
  commitSyncJobs: commitSyncJobRepo,
  sendReview: sendWorkspaceCommitReview,
  // Финал батча: удалить прогресс-сообщение перед отправкой итога (db/145).
  progress: commitSyncBatchProgress,
});
const completeCommitSyncJob = new CompleteCommitSyncJob({
  commitSyncJobs: commitSyncJobRepo,
  tasks: taskRepo,
  projects: projectRepo,
  approval: taskApprovalService,
  recordUsage,
  // Ветка action='propose' (db/101): создаём предложения закрыть вместо авто-перемещения.
  createProposals: createCloseProposals,
  prepareReview: prepareCommitReviewResult,
  flush: flushCommitSyncBatch,
  // Перерисовка прогресс-сообщения при завершении каждого job'а батча (db/145).
  progress: commitSyncBatchProgress,
  // Привязка совпавшего коммита к карточке (best-effort, сбой не валит move).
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
llmQueueAdapters.push(
  commitSyncServerQueue({
    commitSyncJobs: commitSyncJobRepo,
    claim: claimCommitSyncJob,
    run: new RunCommitSyncJobWithLlm({ complete: completeCommitSyncJob, llm: llmTextGenerator }),
    complete: completeCommitSyncJob,
  }),
);
const commitSyncJobCleanup = new CommitSyncJobCleanup({
  commitSyncJobs: commitSyncJobRepo,
  // Safety flush: досылаем батчи, осиротевшие после добивания зависших job'ов (db/143).
  flush: flushCommitSyncBatch,
});
setInterval(() => {
  void commitSyncJobCleanup
    .runOnce(new Date())
    .then((r) => {
      if (r.cancelled > 0 || r.deleted > 0 || r.flushed > 0) {
        console.log(
          `[commit-sync-cleanup] cancelled=${r.cancelled} deleted=${r.deleted} flushed=${r.flushed}`,
        );
      }
    })
    .catch((err) => console.warn('[commit-sync-cleanup] failed:', err));
}, 60 * 1000).unref();

const monitoringKbSnapshotWriter = new MonitoringKbSnapshotWriter({
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
  projects: projectRepo,
  kb: kbStore,
  writeKbDocument: new WriteKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
});

// Периодический local-collect: на win32-dev по умолчанию OFF (нет pm2/df), на linux-prod ON.
// MONITOR_LOCAL_COLLECT=on|off — явный override.
const monitoringLocalCollectEnabled =
  process.env['MONITOR_LOCAL_COLLECT'] === 'on' ||
  (process.platform !== 'win32' && process.env['MONITOR_LOCAL_COLLECT'] !== 'off');
if (monitoringLocalCollectEnabled) {
  // Тик каждые 30с; конкретный сервер собираем не чаще его collect_interval_seconds.
  const localCollectLast = new Map<string, number>();
  setInterval(() => {
    void (async () => {
      const servers = await serverRepo.listEnabledByKind('local');
      const nowMs = Date.now();
      for (const s of servers) {
        const last = localCollectLast.get(s.id) ?? 0;
        const intervalMs = Math.max(30, s.collectIntervalSeconds) * 1000;
        if (nowMs - last < intervalMs) continue;
        localCollectLast.set(s.id, nowMs);
        try {
          await collectLocalSnapshot.collect(s, { force: true });
        } catch (e) {
          console.warn('[monitoring] local collect failed for', s.id, e);
        }
      }
    })().catch((e) => console.warn('[monitoring] local collect loop error:', e));
  }, 30 * 1000).unref();
}
// Прунинг старых снимков (TTL 30 дней по умолчанию).
const SNAPSHOT_TTL_DAYS = Number(process.env['MONITOR_SNAPSHOT_TTL_DAYS'] ?? 30);
setInterval(
  () => {
    const cutoff = new Date(Date.now() - SNAPSHOT_TTL_DAYS * 86_400 * 1000);
    void snapshotRepo
      .pruneOlderThan(cutoff, 500)
      .then((n) => {
        if (n > 0) console.log(`[monitoring] pruned ${n} old snapshots`);
      })
      .catch((e) => console.warn('[monitoring] prune error:', e));
  },
  10 * 60 * 1000,
).unref();
// Staleness-sweep: сервер замолчал → snapshot_stale.
setInterval(
  () => {
    void evaluateAlerts
      .sweepStaleness()
      .catch((e) => console.warn('[monitoring] staleness sweep error:', e));
  },
  5 * 60 * 1000,
).unref();
// Anomaly-sweep: ползущая деградация метрик (baseline + σ). Реже staleness — нужна история.
setInterval(
  () => {
    void evaluateAlerts
      .sweepAnomalies()
      .catch((e) => console.warn('[monitoring] anomaly sweep error:', e));
  },
  10 * 60 * 1000,
).unref();
// KB-снимки (markdown, только метрики). MONITOR_KB_SNAPSHOTS=off — выключить.
if (process.env['MONITOR_KB_SNAPSHOTS'] !== 'off') {
  setInterval(
    () => {
      void monitoringKbSnapshotWriter
        .writeForAll()
        .catch((e) => console.warn('[monitoring] kb snapshot error:', e));
    },
    60 * 60 * 1000,
  ).unref();
}

const authDeps = {
  users: userRepo,
  sessions: sessionRepo,
  passwordHasher,
  idGen: idGenerator,
  sessionTtlMs: sessionTtlMs(),
  now,
  createDefaultWorkspace,
  activity: userActivityRepo,
};
const requestPasswordReset = new RequestPasswordReset({
  users: userRepo,
  tokens: passwordResetTokenRepo,
  email: emailSender,
  idGen: idGenerator,
  now,
  ttlMs: 60 * 60 * 1000, // 1 час
  appUrl: appBaseUrl,
});

// Ежедневная сводка (db/064): один общий SendDailyDigest для планировщика и кнопки
// «Отправить сейчас». Полностью серверная рассылка (почта / личный TG / группа / in-app).
// One-click действия из писем-сводок (db/086): токены + публичный сервис.
const emailActionService = new EmailActionService({
  tokens: emailActionTokenRepo,
  tasks: taskRepo,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
  }),
  createTaskComment: createTaskCommentUseCase,
  now,
});
const telegramDigestActionService = new TelegramDigestActionService({
  emailActions: emailActionService,
  deliveries: telegramDigestActionDeliveryRepo,
  telegram: telegramClient,
  notifyTaskChanged,
});

const sendDailyDigest = new SendDailyDigest({
  visibility: taskVisibility,
  tasks: taskRepo,
  comments: taskCommentRepo,
  projects: projectRepo,
  members: projectMemberRepo,
  email: emailSender,
  notifications: notificationRepo,
  telegram: sendAgentTelegramNotification,
  telegramClient,
  users: userRepo,
  settings: digestSettingsRepo,
  appUrl: appBaseUrl,
  idGen: idGenerator,
  createEmailActionToken,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  signingSecret: repoAccessSecret,
  messageTasks: telegramMessageTaskRepo,
});
const sendWorkspaceAssigneeDigest = new SendWorkspaceAssigneeDigest({
  settings: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  projects: projectRepo,
  tasks: taskRepo,
  users: userRepo,
  telegram: telegramClient,
  appUrl: appBaseUrl,
  createEmailActionToken,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  messageTasks: telegramMessageTaskRepo,
  visibility: taskVisibility,
});
// Личная сводка в бота (db/161): каждому участнику его задачи карточками с кнопками.
const sendWorkspacePersonalDigest = new SendWorkspacePersonalDigest({
  settings: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  telegram: sendAgentTelegramNotification,
  messageTasks: telegramMessageTaskRepo,
  appUrl: appBaseUrl,
  visibility: taskVisibility,
});
const manageWorkspaceAssigneeDigest = new ManageWorkspaceAssigneeDigest({
  repo: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  users: userRepo,
  telegram: telegramClient,
  send: sendWorkspaceAssigneeDigest,
  sendPersonal: sendWorkspacePersonalDigest,
  projects: projectRepo,
});
// Применить общее расписание сверки коммитов ко всем проектам пространства (db/141).
const bulkSetWorkspaceCommitSync = new BulkSetWorkspaceCommitSync({
  workspaces: workspaceRepo,
  automation: automationRepo,
});
// Чеклист «какие проекты пространства включены в сверку» (пер-проектный commit_sync_enabled).
const listWorkspaceCommitSyncProjects = new ListWorkspaceCommitSyncProjects({
  workspaces: workspaceRepo,
  automation: automationRepo,
});
const setWorkspaceCommitSyncProjects = new SetWorkspaceCommitSyncProjects({
  workspaces: workspaceRepo,
  automation: automationRepo,
});

const projectImportAnalyzer = new ProjectImportAnalyzer();

// Журнал батчей действий ассистента (db/135). Откат намеренно ходит через ТЕ ЖЕ
// use-case'ы, что и обычные HTTP-роуты, — иначе Undo обошёл бы проверки прав.
const aiActionUndoTaskDeps = { projects: projectRepo, members: projectMemberRepo, tasks: taskRepo };
const aiActionUndoUpdateTask = new UpdateTask({
  ...aiActionUndoTaskDeps,
  approval: taskApprovalService,
  activity: activityRecorder,
});
const aiActionUndoDeleteTask = new DeleteTask({
  ...aiActionUndoTaskDeps,
  comments: taskCommentRepo,
  activityRecorder,
});
const aiActionUndoRestoreTask = new RestoreDeletedTask(aiActionUndoTaskDeps);
const aiActionUndoDeleteProject = new DeleteProject({
  projects: projectRepo,
  members: projectMemberRepo,
  attachments: taskAttachmentRepo,
  storage: attachmentStorage,
});
const aiActionBatchService = new AiActionBatchService({
  repo: new DrizzleAiActionBatchRepository(db),
  conversations: aiConversationService,
  idGen: idGenerator,
  undoExecutor: {
    deleteTask: async (projectId, actorUserId, taskId) => {
      await aiActionUndoDeleteTask.execute(projectId, actorUserId, taskId);
    },
    restoreTask: async (projectId, actorUserId, taskId) => {
      await aiActionUndoRestoreTask.execute(projectId, actorUserId, taskId);
    },
    updateTask: async (projectId, ownerUserId, taskId, before) => {
      await aiActionUndoUpdateTask.execute({
        projectId,
        ownerUserId,
        taskId,
        description: before.description ?? undefined,
        ...(before.deadline !== undefined ? { deadline: before.deadline } : {}),
        ...(before.priority !== undefined ? { priority: before.priority } : {}),
        ...(before.status !== undefined ? { status: before.status } : {}),
      });
    },
    deleteProject: async (projectId, actorUserId) => {
      await aiActionUndoDeleteProject.execute(projectId, actorUserId);
    },
  },
});

publicBoardSnapshotCache = new FilePublicBoardSnapshotCache({
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  users: userRepo,
});
void publicBoardSnapshotCache.refreshAll().catch((err) => {
  console.warn('[promo-cache] initial warm failed:', (err as Error)?.message ?? err);
});

// The inbox lists: each has its own endpoint, and /api/assignees/overview runs all five at once.
// Memoize read-only project/user lookups for the duration of one GET request (requestMemoScope),
// so the five parallel overview lists don't query the same projects and users repeatedly.
const overviewProjects: typeof projectRepo = Object.assign(Object.create(Object.getPrototypeOf(projectRepo)), projectRepo, {
  getById: (id: string) => requestMemo.memoize(memoKey('projects.getById', id), () => projectRepo.getById(id)),
  isInWorkspace: (projectId: string, workspaceId: string) =>
    requestMemo.memoize(memoKey('projects.isInWorkspace', projectId, workspaceId), () =>
      projectRepo.isInWorkspace(projectId, workspaceId),
    ),
});
const overviewUsers: typeof userRepo = Object.assign(Object.create(Object.getPrototypeOf(userRepo)), userRepo, {
  getById: (id: string) => requestMemo.memoize(memoKey('users.getById', id), () => userRepo.getById(id)),
});
const overviewTaskCommits: typeof taskCommitRepo = Object.assign(Object.create(Object.getPrototypeOf(taskCommitRepo)), taskCommitRepo, {
  countsByTasks: requestScopedCountsByTasks(requestMemo, 'commits', (ids) => taskCommitRepo.countsByTasks(ids)),
});
const overviewAttachments: typeof taskAttachmentRepo = Object.assign(Object.create(Object.getPrototypeOf(taskAttachmentRepo)), taskAttachmentRepo, {
  countsByTasks: requestScopedCountsByTasks(requestMemo, 'attachments', (ids) => taskAttachmentRepo.countsByTasks(ids)),
});
const overviewComments: typeof taskCommentRepo = Object.assign(Object.create(Object.getPrototypeOf(taskCommentRepo)), taskCommentRepo, {
  countsByTasks: requestScopedCountsByTasks(requestMemo, 'comments', (ids) => taskCommentRepo.countsByTasks(ids)),
});
const listAssignedToMe = new ListTasksAssignedToMe({
  projects: overviewProjects,
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});
const listAssignedToOthers = new ListTasksAssignedToOthers({
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});
const listPersonalOfColleagues = new ListPersonalTasksOfColleagues({
  projects: overviewProjects,
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
});
const listApprovalQueue = new ListApprovalQueue({
  approval: taskApprovalService,
  projects: overviewProjects,
  members: projectMemberRepo,
  workspaces: workspaceRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});
const listAwaitingMyReply = new ListTasksAwaitingMyReply({
  projects: overviewProjects,
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});

const deploymentAuditRuns = new Set<string>();
const { app, devProxyUpgrade } = createApp({
  deployment: new GetDeploymentStatus({
    now,
    revision: new FileDeployedRevision(new URL('../../client/dist/build.json', import.meta.url)),
    source: new GithubActionsDeploymentRepository({
      repository: 'djdes/ProjectsFlow', workflow: 'deploy.yml',
      getCredential: async () => {
        const projectId = process.env.PLATFORM_DEPLOY_PROJECT_ID;
        if (!projectId) return null;
        const project = await projectRepo.getById(projectId);
        if (!project || !/github\.com[/:]djdes\/ProjectsFlow(?:\.git)?\/?$/i.test(project.gitRepoUrl ?? '')) return null;
        const caller = project.dispatcherUserId ?? project.ownerId;
        const deps = { tokens: githubTokenRepo, projects: projectRepo, delegations: gitTokenDelegationRepo, users: userRepo };
        const credential = await resolveEffectiveGithubToken(deps, caller, projectId);
        if (!credential) return null;
        return { accessToken: credential.accessToken, onUsed: async (runId) => {
          // Audit the ongoing monitor once per run and credential, not once per tab/poll.
          const key = `${runId}:${credential.grantedBy}`;
          if (deploymentAuditRuns.has(key)) return;
          await logDelegatedUsage(gitTokenDelegationRepo, projectId, caller, credential, 'deployment_status');
          deploymentAuditRuns.add(key);
          if (deploymentAuditRuns.size > 32) deploymentAuditRuns.delete(deploymentAuditRuns.values().next().value!);
        } };
      },
    }),
  }),
  appErrors: new AppErrorReports({
    repo: new MysqlAppErrorReportRepository(pool),
    idGen: idGenerator,
    now,
    ...(process.env.APP_ERROR_INGEST_KEY_SHA256 ? { keySha256: process.env.APP_ERROR_INGEST_KEY_SHA256 } : {}),
  }),
  imageGeneration: new ImageGenerationService({
    conversations: aiConversationService,
    // IMAGE_GEN_MAX_ACTIVE — одновременно (по умолчанию 4), IMAGE_GEN_DAILY_LIMIT — за сутки (0 = без лимита, по умолчанию).
    jobs: new MysqlImageGenerationRepository(pool, {
      maxActive: Math.max(0, Number(process.env.IMAGE_GEN_MAX_ACTIVE ?? 4) || 0),
      perDay: Math.max(0, Number(process.env.IMAGE_GEN_DAILY_LIMIT ?? 0) || 0),
    }),
    storage: attachmentStorage,
    dispatcherUserId: process.env.IMAGE_DISPATCHER_USER_ID ?? '',
    idGen: idGenerator,
  }),
  voiceTranscriber: groqVoiceTranscriber,
  workspaceScope: workspaceScope({ workspaces: workspaceRepo, run: (userId, workspace, next) => requestWorkspaceContext.run(userId, workspace, next) }),
  requestMemoScope: requestMemoScope({ run: (active, next) => requestMemo.run(active, next) }),
  emailActions: { service: emailActionService, appUrl: appBaseUrl },
  mailing: { service: mailingService },
  telegramDigestActions: { service: telegramDigestActionService },
  auth: {
    register: new Register(authDeps),
    login: new Login(authDeps),
    logout: new Logout(sessionRepo),
    impersonation: new Impersonation({ users: userRepo, sessions: sessionRepo, idGen: idGenerator, now, audit: adminAuditLog }),
    getCurrentUser: new GetCurrentUser({ users: userRepo, sessions: sessionRepo, now, lastSeen: new LastSeenTracker(userActivityRepo) }),
    requestPasswordReset,
    resetPassword: new ResetPassword({
      users: userRepo,
      tokens: passwordResetTokenRepo,
      sessions: sessionRepo,
      passwordHasher,
      now,
    }),
  },
  user: {
    updateProfile: new UpdateProfile(userRepo),
    uploadAvatar: new UploadUserAvatar({ users: userRepo, storage: attachmentStorage }),
    getUserUsage,
    buyPlan,
  },
  fileSync: {
    service: fileSyncService,
    maxBlobBytes: SYNC_MAX_BLOB_BYTES,
  },
  live: {
    activity: new GetProjectWorkerActivity({
      projects: projectRepo,
      members: projectMemberRepo,
      activity: new MysqlTaskWorkerActivityRepository(pool),
      visibleTaskIds,
    }),
    service: liveService,
    liveEventHub,
  },
  chat: {
    service: chatService,
    chatEventHub,
    storage: attachmentStorage,
    idGen: idGenerator,
    maxAttachmentBytes: MAX_ATTACHMENT_BYTES,
  },
  aiConversations: {
    service: aiConversationService,
    eventHub: aiConversationEventHub,
  },
  aiActionBatches: { service: aiActionBatchService },
  projects: {
    listProjects: new ListProjects({ members: projectMemberRepo, resolveActiveWorkspace }),
    getProject: new GetProject({ projects: projectRepo, members: projectMemberRepo }),
    boardViews: new DrizzleBoardViewRepository(db),
    taskTemplates: new DrizzleTaskTemplateRepository(db),
    taskProperties: new DrizzleTaskPropertyRepository(db),
    tasks: taskRepo,
    taskVersions: taskVersionRecorder,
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
    publishProject: new PublishProject({ projects: projectRepo, members: projectMemberRepo }),
    unpublishProject: new UnpublishProject({ projects: projectRepo, members: projectMemberRepo }),
    setPublicIndexing: new SetPublicIndexing({ projects: projectRepo, members: projectMemberRepo }),
    setPublicAppearance: new SetPublicAppearance({ projects: projectRepo, members: projectMemberRepo }),
    publicBoardCache: publicBoardSnapshotCache,
    ensureAppRepo: new EnsureProjectAppRepo({
      projects: projectRepo,
      members: projectMemberRepo,
      tokens: githubTokenRepo,
      api: githubApi,
      delegations: gitTokenDelegationRepo,
    }),
    createProjectRepo: new CreateProjectRepo({
      projects: projectRepo,
      members: projectMemberRepo,
      tokens: githubTokenRepo,
      api: githubApi,
    }),
    importProjectRepo: new ImportProjectRepo({
      projects: projectRepo,
      members: projectMemberRepo,
      tokens: githubTokenRepo,
      api: githubApi,
      analyzer: projectImportAnalyzer,
    }),
    projectImportAnalyzer,
    getProjectSite: new GetProjectSite({
      projects: projectRepo,
      members: projectMemberRepo,
      sites: siteArtifactRepo,
      storage: siteArtifactStorage,
      // Даёт студии распознать проект со своим сервером и сказать об этом прямо, вместо
      // вечного «Preview появится после первого запуска». Best-effort — см. reader.
      packageJson: projectPackageJsonReader,
    }),
    convertProjectToPlatformBackend: new ConvertProjectToPlatformBackend({
      projects: projectRepo,
      members: projectMemberRepo,
      sites: siteArtifactRepo,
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
      packageJson: projectPackageJsonReader,
      contract: new FilePlatformBackendContract(),
    }),
    launchProject: new LaunchProject({
      projects: projectRepo,
      members: projectMemberRepo,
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
      // Best-effort: даёт брифу предупредить о проекте со своим серверным процессом.
      packageJson: projectPackageJsonReader,
      baseDomain: SITE_BASE_DOMAIN,
    }),
    deleteProject: new DeleteProject({
      projects: projectRepo,
      members: projectMemberRepo,
      attachments: taskAttachmentRepo,
      storage: attachmentStorage,
    }),
    setProjectDispatcher: new SetProjectDispatcher({
      projects: projectRepo,
      members: projectMemberRepo,
      agentTokens: agentTokenRepo,
      users: userRepo,
    }),
    setMultiTaskWorker: new SetProjectMultiTaskWorker({
      projects: projectRepo,
      members: projectMemberRepo,
    }),
    setGroupHints: new SetProjectGroupHints({ projects: projectRepo, members: projectMemberRepo }),
    listDispatcherCandidates: new ListDispatcherCandidates({
      projects: projectRepo,
      members: projectMemberRepo,
      agentTokens: agentTokenRepo,
      users: userRepo,
    }),
    getWorkerOverview: new GetProjectWorkerOverview({
      projects: projectRepo,
      members: projectMemberRepo,
      agentTokens: agentTokenRepo,
      live: liveRepo,
      hiddenTaskIds,
    }),
    setGitTokenDelegation: new SetGitTokenDelegation({
      projects: projectRepo,
      members: projectMemberRepo,
      delegations: gitTokenDelegationRepo,
      githubTokens: githubTokenRepo,
      users: userRepo,
    }),
    listGitTokenAccessLog: new ListGitTokenAccessLog({
      projects: projectRepo,
      delegations: gitTokenDelegationRepo,
    }),
    gitTokenDelegations: gitTokenDelegationRepo,
    users: userRepo,
    githubTokens: githubTokenRepo,
    projects: projectRepo,
    reorderProjects: new ReorderProjects({ members: projectMemberRepo }),
    toggleProjectFavorite: new ToggleProjectFavorite({
      projects: projectRepo,
      members: projectMemberRepo,
    }),
    reorderFavoriteProjects: new ReorderFavoriteProjects({ members: projectMemberRepo }),
    listProjectCommits: new ListProjectCommits({
      projects: projectRepo,
      members: projectMemberRepo,
      tokens: githubTokenRepo,
      api: githubApi,
    }),
    getOrCreateInbox: new GetOrCreateInbox({
      repo: projectRepo,
      members: projectMemberRepo,
      idGen: idGenerator,
      resolveWorkspaceId,
    }),
    listMembers: new ListProjectMembers({ projects: projectRepo, members: projectMemberRepo }),
    listSharedMembers: new ListSharedMembers({
      members: projectMemberRepo,
      resolveActiveWorkspace,
    }),
    checkGitCollision: new CheckGitCollision({
      projects: projectRepo,
      members: projectMemberRepo,
    }),
    requestJoin: new RequestProjectJoin({
      projects: projectRepo,
      members: projectMemberRepo,
      joinRequests: projectJoinRequestRepo,
      users: userRepo,
      notifications: notificationRepo,
      email: emailSender,
      idGen: idGenerator,
      appUrl: appBaseUrl,
    }),
    resolveJoinRequest: new ResolveProjectJoinRequest({
      projects: projectRepo,
      members: projectMemberRepo,
      joinRequests: projectJoinRequestRepo,
      workspaces: workspaceRepo,
      now,
    }),
    appUrl: process.env['APP_URL'] ?? process.env['PUBLIC_APP_URL'] ?? 'http://localhost:5173',
    notifyProjectChanged,
    notifyTaskChanged,
    manageKanbanColumns: new ManageKanbanColumns({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
    }),
    setActiveWorkspaceForProject,
    members: projectMemberRepo,
    coverStorage: attachmentStorage,
    maxCoverBytes: MAX_COVER_BYTES,
    hiddenTaskIds,
  },
  approvalSummary: {
    get: new GetApprovalSummary({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      live: liveRepo,
      taskCommits: taskCommitRepo,
      comments: taskCommentRepo,
      summaries: new DrizzleApprovalSummaryRepository(db),
      // Только подписка платформы, без запасной модели: недоступна — карточка без сводки.
      llm: llmTextGenerator,
      log: (message) => console.warn(message),
    }),
  },
  workspaceTaskTemplates: {
    manage: new ManageWorkspaceTaskTemplates({
      templates: new DrizzleWorkspaceTaskTemplateRepository(db),
      workspaces: workspaceRepo,
      idGen: idGenerator,
    }),
  },
  push: {
    manage: new ManagePushSubscriptions({ repo: pushSubscriptionRepo, vapid: vapidKeys }),
    tester: pushNotificationDispatcher,
  },
  desktopNotes: new DesktopNotesService({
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
  }),
  projectSharing: new ManageProjectSharing({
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
  }),
  workspaces: {
    service: workspaceService,
    projectAccess: new ManageWorkspaceProjectAccess({
      workspaces: workspaceRepo,
      access: workspaceProjectAccessRepo,
      changed: async (workspaceId, projectId) => {
        for (const member of await workspaceRepo.listMembers(workspaceId)) {
          realtimeHub.publish(member.userId, { kind: 'project_changed', projectId });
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
  },
  activity: {
    getFeed: getActivityFeed,
    workspaces: workspaceRepo,
    users: userRepo,
    taskVersions: taskVersionRepo,
    tasks: taskRepo,
  },
  notifications: {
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
  },
  recentTaskViews: {
    list: new ListRecentTaskViews({ repo: recentTaskViewRepo, resolveActiveWorkspace, hiddenTaskIds }),
    record: new RecordTaskView({ repo: recentTaskViewRepo }),
  },
  projectAnalytics: {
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
  },
  help: {
    submit: submitSupportTicket,
    rateLimiter: agentRateLimiter,
  },
  invites: {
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
  },
  // Публичная доска (Publish to web, db/096) — анонимный доступ по slug.
  public: {
    getPublicBoard: new GetPublicBoard({ projects: projectRepo, tasks: taskRepo }),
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
    snapshotCache: publicBoardSnapshotCache,
  },
  // Задеплоенные статические сайты проектов (self-serve воркер-раннер, db/098).
  site: {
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
  },
  appBackend: {
    repository: appBackendRepo,
    runtime: appRuntime,
    provision: provisionAppBackend,
    getStatus: getAppBackendStatus,
    dashboard: manageAppBackendData,
    settings: manageAppDashboardSettings,
    queryLogs: queryAppLogs,
    authProviders: manageAppAuthProviders,
  },
  appTraffic: {
    getAppTraffic,
    recordRuntime: appAnalyticsRuntime,
  },
  integrations: {
    webhooks: manageWebhooks,
  },
  automation: {
    workflows: manageWorkflows,
  },
  repositoryCode: manageProjectRepositoryCode,
  siteEditor: {
    service: siteEditorService,
  },
  search: {
    // UI-поиск изолирован по активному пространству (agent-инстанс ниже — без резолвера,
    // глобален by-design).
    searchTasks: new SearchTasks({ search: taskSearchRepo, resolveActiveWorkspace, visibleTaskIds }),
  },
  telegram: {
    pairing: pairTelegramAccount,
    connect: connectTelegramAccount,
    status: getTelegramStatus,
    handler: handleTelegramWebhook,
    webhookSecret: telegramWebhookSecret,
    users: userRepo,
  },
  llm: {
    connections: llmConnectionService,
    settings: llmSettingsService,
    gateway: llmGateway,
    text: llmTextGenerator,
  },
  admin: {
    getPlatformStats: new GetPlatformStats({ repo: platformStatsRepo, now }),
    listAllProjects: new ListAllProjects(adminRepo),
    listAllUsers: new ListAllUsers(adminRepo, now),
    updateUser: new UpdateUserAsAdmin(adminRepo, adminAuditLog),
    deleteUser: new DeleteUserAsAdmin({ repo: adminRepo, storage: attachmentStorage, audit: adminAuditLog }),
    bulkSetPlan: new BulkSetPlanAsAdmin({ users: userRepo, audit: adminAuditLog, idGen: idGenerator, now }),
    signOutEverywhere: new SignOutUserEverywhere({ repo: adminRepo, sessions: sessionRepo, audit: adminAuditLog }),
    sendPasswordReset: new SendPasswordResetAsAdmin({ repo: adminRepo, requestPasswordReset, audit: adminAuditLog }),
    getUserOverview: new GetAdminUserOverview({ repo: adminRepo, audit: adminAuditLog, now }),
    getUserDeletionPreview: new GetUserDeletionPreview(adminRepo),
    listUserProjectsWithDispatcher: new ListUserProjectsWithDispatcher({
      members: projectMemberRepo,
      delegations: gitTokenDelegationRepo,
      users: userRepo,
    }),
    listUserProjectsWithFavorites: new ListUserProjectsWithFavorites({
      members: projectMemberRepo,
    }),
    setUserProjectFavorite: new SetUserProjectFavorite({
      projects: projectRepo,
      members: projectMemberRepo,
    }),
    listAllSupportTickets: new ListAllSupportTickets(supportTicketRepo),
    setSupportTicketStatus: new SetSupportTicketStatus(supportTicketRepo),
    setUserPlanAsAdmin: new SetUserPlanAsAdmin({ users: userRepo, audit: adminAuditLog, now }),
    emailSender,
  },
  finance: {
    manageEmployees: new ManageEmployees({
      employees: employeeRepo,
      finance: projectFinanceRepo,
      idGen: idGenerator,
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
    getProjectFinance: new GetProjectFinance({
      projects: projectRepo,
      members: projectMemberRepo,
      employees: employeeRepo,
      finance: projectFinanceRepo,
      now,
    }),
  },
  secrets: {
    putSecret: new PutSecret({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
    getSecret: new GetSecret({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
    deleteSecret: new DeleteSecret({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
    listSecretKeys: new ListSecretKeys({ projects: projectRepo, members: projectMemberRepo, repo: secretsRepo }),
  },
  monitoring: {
    listServers: listServersUseCase,
    manageServers,
    queries: monitoringQueries,
    manageAlertRules,
    overview: monitoringOverview,
    alertCenter: monitoringAlertCenter,
    analysisEnqueue: enqueueMonitoringAnalysisJob,
    analysisWaitFor: waitForMonitoringAnalysisJob,
    analysisHistory: listServerAnalysisHistory,
  },
  kb: {
    initKbRepo: new InitKbRepo({
      projects: projectRepo,
      members: projectMemberRepo,
      tokens: githubTokenRepo,
      kb: kbRepo,
    }),
    connectKbRepo: new ConnectKbRepo({
      projects: projectRepo,
      members: projectMemberRepo,
      tokens: githubTokenRepo,
      kb: kbRepo,
    }),
    disconnectKb: new DisconnectKb({ projects: projectRepo, members: projectMemberRepo }),
    initLocalKb: new InitLocalKb({ projects: projectRepo, members: projectMemberRepo }),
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
    writeKbDocument: new WriteKbDocument({
      projects: projectRepo,
      members: projectMemberRepo,
      kb: kbStore,
    }),
    deleteKbDocument: new DeleteKbDocument({
      projects: projectRepo,
      members: projectMemberRepo,
      kb: kbStore,
    }),
    bulkCreateCredential: new BulkCreateCredential({
      projects: projectRepo,
      members: projectMemberRepo,
      kb: kbStore,
      secrets: secretsRepo,
    }),
  },
  tasks: {
    prepareTaskMerge: new PrepareTaskMerge({
      access: taskMergeAccessCheck,
      comments: taskCommentRepo,
      authorNames: async (ids) => new Map((await userRepo.getManyByIds(ids)).map((u) => [u.id, u.displayName])),
      live: liveRepo,
      enqueue: enqueueAiPromptJob,
      serverHandlesMode: serverHandlesAiPromptMode,
    }),
    commitTaskMerge: new CommitTaskMerge({
      access: taskMergeAccessCheck,
      jobs: aiPromptJobRepo,
      live: liveRepo,
      merges: new DrizzleTaskMergeRepository(db, taskRepo, taskVersionRecorder),
      tasks: taskRepo,
      newId: idGenerator,
    }),
    getTask: new GetTask({ projects: projectRepo, members: projectMemberRepo, tasks: taskRepo }),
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
    updateTask: new UpdateTask({
      approval: taskApprovalService,
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      activity: activityRecorder,
    }),
    rejectTaskApproval: rejectTaskApprovalUseCase,
    withdrawTaskApproval: withdrawTaskApprovalUseCase,
    moveTask: new MoveTask({
      projects: projectRepo,
      approval: taskApprovalService,
      members: projectMemberRepo,
      tasks: taskRepo,
      activityRecorder,
    }),
    deleteTask: new DeleteTask({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      comments: taskCommentRepo,
      activityRecorder,
    }),
    listTrashedTasks: new ListTrashedTasks({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
    }),
    restoreDeletedTask: new RestoreDeletedTask({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
    }),
    purgeDeletedTask: new PurgeDeletedTask({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
    }),
    getTaskVersions: new GetTaskVersions({
      approval: taskApprovalService,
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      versions: taskVersionRepo,
      users: userRepo,
      now: () => new Date(),
    }),
    getProjectTaskVersions: new GetProjectTaskVersions({
      projects: projectRepo,
      members: projectMemberRepo,
      versions: taskVersionRepo,
      users: userRepo,
      now: () => new Date(),
      hiddenTaskIds,
    }),
    restoreTaskVersion: new RestoreTaskVersion({
      approval: taskApprovalService,
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      versions: taskVersionRepo,
      users: userRepo,
      now: () => new Date(),
      activity: activityRecorder,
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
    unlinkCommit: new UnlinkCommit({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      taskCommits: taskCommitRepo,
      versions: taskVersionRecorder,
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
    deleteAttachment: new DeleteTaskAttachment({
      approval: taskApprovalService,
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      attachments: taskAttachmentRepo,
      storage: attachmentStorage,
      versions: taskVersionRecorder,
    }),
    listAttachments: new ListTaskAttachments({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      attachments: taskAttachmentRepo,
    }),
    getAttachment: new GetTaskAttachment({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      attachments: taskAttachmentRepo,
      storage: attachmentStorage,
    }),
    // Секрет для проверки подписанных URL картинок (письмо/Telegram — без сессии).
    signingSecret: repoAccessSecret,
    listComments: new ListTaskComments({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      comments: taskCommentRepo,
      attachments: taskAttachmentRepo,
      acknowledgements: commentAcknowledgementRepo,
    }),
    acknowledgeComment: new AcknowledgeTaskComment({
      projects: projectRepo, members: projectMemberRepo, tasks: taskRepo,
      comments: taskCommentRepo, acknowledgements: commentAcknowledgementRepo,
      onChanged: notifyTaskChanged,
    }),
    createComment: createTaskCommentUseCase,
    updateComment: new UpdateTaskComment({
      approval: taskApprovalService,
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      comments: taskCommentRepo,
    }),
    deleteComment: new DeleteTaskComment({
      approval: taskApprovalService,
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      comments: taskCommentRepo,
    }),
    requestRalphCancel: new RequestRalphCancel({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      live: liveRepo,
    }),
    revokeRalphCancel: new RevokeRalphCancel({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      users: userRepo,
    }),
    maxAttachmentBytes: MAX_ATTACHMENT_BYTES,
    notifyTaskChanged,
    notifyCommentAdded,
    notifyStatusChanged,
    // tasks repo — нужен роуту для чтения oldStatus до move'а (SSE task_status_changed).
    tasks: taskRepo,
    maybeReopenForClarification,
    broadcastTelegram: broadcastTelegramByTask,
    dispatchCommentNotifications,
    listCommentNotifyCandidates: new ListCommentNotifyCandidates({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      users: userRepo,
    }),
    getCommentNotifications: new GetCommentNotifications({
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      comments: taskCommentRepo,
      log: commentNotificationLogRepo,
    }),
    exportDigest: new ExportTasksDigest({
      listTasks: new ListTasks({
        projects: projectRepo,
        members: projectMemberRepo,
        tasks: taskRepo,
        taskCommits: taskCommitRepo,
        attachments: taskAttachmentRepo,
        comments: taskCommentRepo,
      }),
      projects: projectRepo,
      members: projectMemberRepo,
      attachments: taskAttachmentRepo,
      users: userRepo,
      email: emailSender,
      telegram: sendAgentTelegramNotification,
      telegramClient,
      settings: digestSettingsRepo,
      appUrl: appBaseUrl,
    }),
    projectRepo,
  },
  digest: {
    get: new GetDigestSettings({
      projects: projectRepo,
      members: projectMemberRepo,
      settings: digestSettingsRepo,
    }),
    save: new SaveDigestSettings({
      projects: projectRepo,
      members: projectMemberRepo,
      settings: digestSettingsRepo,
      telegram: telegramClient,
    }),
    sendNow: new TriggerDailyDigestNow({
      projects: projectRepo,
      members: projectMemberRepo,
      send: sendDailyDigest,
    }),
  },
  telemetry: {
    repo: productTelemetryRepo,
  },
  meStats: {
    countMyCompletedToday: new CountMyCompletedToday({ activity: activityRepo, resolveActiveWorkspace }),
    getMyCompletedStats: new GetMyCompletedStats({
      tasks: taskRepo,
      activity: activityRepo,
      workspaces: workspaceRepo,
    }),
    listUnreadTasks: new ListUnreadTasks({ views: recentTaskViewRepo, resolveActiveWorkspace }),
  },
  assignees: {
    listAssignedToMe,
    listAssignedToOthers,
    listPersonalOfColleagues,
    listMemberTasksForLead: new ListMemberTasksForLead({
      projects: projectRepo,
      members: projectMemberRepo,
      workspaces: workspaceRepo,
      tasks: taskRepo,
      taskCommits: taskCommitRepo,
      attachments: taskAttachmentRepo,
      comments: taskCommentRepo,
      resolveActiveWorkspace,
      users: userRepo,
    }),
    listApprovalQueue,
    listAwaitingMyReply,
    getInboxOverview: new GetInboxOverview({
      listAssignedToMe,
      listAssignedToOthers,
      listPersonalOfColleagues,
      listApprovalQueue,
      listAwaitingMyReply,
    }),
    assignToProject: new MoveTaskToProject({
      tasks: taskRepo,
      projects: projectRepo,
      members: projectMemberRepo,
      resolveOrigin: resolveTaskOrigin,
    }),
    changeAssignee: new ChangeTaskAssignee({
      approval: taskApprovalService,
      getOrCreateInbox: new GetOrCreateInbox({
        repo: projectRepo,
        members: projectMemberRepo,
        idGen: idGenerator,
        resolveWorkspaceId,
        isWorkspaceMember,
      }),
      projects: projectRepo,
      members: projectMemberRepo,
      tasks: taskRepo,
      activityRecorder,
    }),
  },
  agent: {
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
      members: projectMemberRepo,
      tasks: taskRepo,
      activityRecorder,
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
    notifyIncidentGroup,
    projects: projectRepo,
  },
  github: {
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
  },
});

// Ежедневная сводка по задачам (db/064). Полностью серверный планировщик: тик раз в
// минуту, шлёт по выбранным каналам (почта / личный TG / группа / in-app уведомление).
const dailyDigestScheduler = new DailyDigestScheduler({
  settings: digestSettingsRepo,
  send: sendDailyDigest,
  isPaused: scheduledBroadcastsPaused,
});
dailyDigestScheduler.start();

const sendWorkspaceEodReminder = new SendWorkspaceEodReminder({
  settings: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  projects: projectRepo,
  tasks: taskRepo,
  users: userRepo,
  telegram: telegramClient,
  createEmailActionToken,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  appUrl: appBaseUrl,
  messageTasks: telegramMessageTaskRepo,
});
const workspaceAssigneeDigestScheduler = new WorkspaceAssigneeDigestScheduler({
  settings: workspaceAssigneeDigestRepo,
  send: sendWorkspaceAssigneeDigest,
  sendPersonal: sendWorkspacePersonalDigest,
  projects: projectRepo,
  sendEodReminder: sendWorkspaceEodReminder,
  isPaused: scheduledBroadcastsPaused,
});
workspaceAssigneeDigestScheduler.start();

// Срочные задачи (приоритет 1–2 или «срочно» в тексте): по будням в 8:00 и 16:00 МСК
// исполнителю в личку бота и по задаче в рабочий чат пространства (db/179).
const urgentTaskReminderScheduler = new UrgentTaskReminderScheduler({
  send: new SendUrgentTaskReminders({
    reminders: new DrizzleUrgentTaskReminderRepository(db),
    settings: workspaceAssigneeDigestRepo,
    users: userRepo,
    telegram: telegramClient,
    appUrl: appBaseUrl,
    messageTasks: telegramMessageTaskRepo,
  }),
  isPaused: scheduledBroadcastsPaused,
});
urgentTaskReminderScheduler.start();

// Ежедневная личная сводка руководителям (role='lead'): в личный чат бота и на почту.
// Групповые чаты не задействованы — командная картина не должна утекать всей команде
// (docs/superpowers/specs/2026-07-27-lead-role-design.md §3).
const sendLeadDigest = new SendLeadDigest({
  members: projectMemberRepo,
  projects: projectRepo,
  tasks: taskRepo,
  users: userRepo,
  workspaces: workspaceRepo,
  telegram: sendAgentTelegramNotification,
  email: emailSender,
  appUrl: appBaseUrl,
});
const leadDigestScheduler = new LeadDigestScheduler({
  state: new DrizzleLeadDigestStateRepository(db),
  send: sendLeadDigest,
  isPaused: scheduledBroadcastsPaused,
});
leadDigestScheduler.start();

// Сверка коммитов теперь per-project (db/141): у каждого проекта своё время и дни, а тумблер
// «Сверка коммитов» реально включает/выключает. Раньше её гонял воркспейс-планировщик выше
// одним временем на всё пространство с forceEnabled — теперь эта ветка оттуда убрана.
const commitSyncScheduler = new CommitSyncScheduler({
  automation: automationRepo,
  enqueue: enqueueCommitSyncJob,
  // Резолв Telegram-группы проекта для ключа батча (db/143).
  projects: projectRepo,
  settings: workspaceAssigneeDigestRepo,
  // Живой прогресс (db/145): после постановки всех job'ов батча шлём одно прогресс-сообщение.
  progress: commitSyncBatchProgress,
  isPaused: scheduledBroadcastsPaused,
});
commitSyncScheduler.start();

const server = app.listen(config.port, () => {
  console.log(
    `[projectsflow] listening on http://127.0.0.1:${config.port} (${config.nodeEnv})`,
  );
  console.log(
    `[projectsflow] github integration: ${config.github.clientId ? 'enabled' : 'DISABLED (no GITHUB_CLIENT_ID)'}`,
  );
  // Telegram mode: TELEGRAM_MODE = 'webhook' | 'polling' | 'auto' (default).
  // auto = webhook если задан URL+secret, иначе polling. Полезно для хостингов где
  // inbound от Telegram блокируется — там webhook никогда не доставит апдейты.
  const tgMode = (process.env['TELEGRAM_MODE'] || 'auto').toLowerCase();
  if (telegramBotToken) {
    // Меню команд бота (кнопка «/» в TG-клиенте) — discoverability функционала. Best-effort.
    void telegramClient
      .setMyCommands([
        { command: 'tasks', description: 'Задачи по ответственным' },
        { command: 'pending', description: 'Задачи на уточнении' },
        { command: 'pause', description: 'Выключить уведомления' },
        { command: 'help', description: 'Что умеет бот' },
        { command: 'id', description: 'ID этой группы для настроек пространства' },
        { command: 'start', description: 'Подключить бота' },
      ])
      .catch((err) => console.warn('[projectsflow] telegram setMyCommands failed:', err));
  }
  if (!telegramBotToken) {
    console.log('[projectsflow] telegram bot: DISABLED (missing TELEGRAM_BOT_TOKEN)');
  } else if (
    tgMode === 'webhook' ||
    (tgMode === 'auto' && telegramWebhookUrl && telegramWebhookSecret)
  ) {
    if (!telegramWebhookUrl || !telegramWebhookSecret) {
      console.warn(
        '[projectsflow] telegram: webhook mode requested, но TELEGRAM_WEBHOOK_URL/SECRET пусты — fallback на polling',
      );
      void telegramPoller.start().catch((err) => console.warn('[tg-poller] start failed:', err));
    } else {
      telegramClient
        .setWebhook(telegramWebhookUrl, telegramWebhookSecret)
        .then(() => console.log(`[projectsflow] telegram webhook: ${telegramWebhookUrl}`))
        .catch((err) => console.warn('[projectsflow] telegram setWebhook failed:', err));
    }
  } else if (tgMode === 'polling' || tgMode === 'auto') {
    void telegramPoller.start().catch((err) => console.warn('[tg-poller] start failed:', err));
  } else {
    console.warn(`[projectsflow] telegram: unknown TELEGRAM_MODE='${tgMode}'`);
  }
});

// HMR-WebSocket: Vite-клиент конектится через тот же Express'овый origin.
// Без этого hot-reload не работает через dev-gateway.
if (devProxyUpgrade) {
  server.on('upgrade', devProxyUpgrade);
  console.log('[projectsflow] dev gateway: proxying SPA + HMR to Vite');
}

// Грациозный shutdown — закрываем pool, иначе процесс висит. Также останавливаем
// TG-поллер (он сам завершит long-poll по timeout от Telegram).
const shutdown = (signal: string): void => {
  console.log(`[projectsflow] received ${signal}, shutting down`);
  void telegramPoller.stop();
  server.close(() => {
    pool.end().then(() => {
      console.log('[projectsflow] pool closed, bye');
      process.exit(0);
    });
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
