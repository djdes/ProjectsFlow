// Зависимости HTTP-слоя для createApp (см. index.ts): deployment, appErrors, imageGeneration, workspaceScope, requestMemoScope, emailActions, mailing, telegramDigestActions, auth, user, fileSync, live, chat, aiConversations, aiActionBatches.
import type { AppDeps } from '../../presentation/http.js';
import { AppErrorReports } from '../../application/app-errors/AppErrorReports.js';
import { FileDeployedRevision } from '../../infrastructure/deployment/FileDeployedRevision.js';
import { deployedBuildFile } from './deployedBuildFile.js';
import { GetCurrentUser } from '../../application/auth/GetCurrentUser.js';
import { GetDeploymentStatus } from '../../application/deployment/GetDeploymentStatus.js';
import { GetProjectWorkerActivity } from '../../application/live/GetProjectWorkerActivity.js';
import { GithubActionsDeploymentRepository } from '../../infrastructure/deployment/GithubActionsDeploymentRepository.js';
import { ImageGenerationService } from '../../application/image-generation/ImageGenerationService.js';
import { Impersonation } from '../../application/auth/Impersonation.js';
import { LastSeenTracker } from '../../application/auth/LastSeenTracker.js';
import { Login } from '../../application/auth/Login.js';
import { Logout } from '../../application/auth/Logout.js';
import { MysqlAppErrorReportRepository } from '../../infrastructure/repositories/MysqlAppErrorReportRepository.js';
import { MysqlImageGenerationRepository } from '../../infrastructure/repositories/MysqlImageGenerationRepository.js';
import { MysqlTaskWorkerActivityRepository } from '../../infrastructure/repositories/MysqlTaskWorkerActivityRepository.js';
import { Register } from '../../application/auth/Register.js';
import { ResetPassword } from '../../application/auth/ResetPassword.js';
import { UpdateProfile } from '../../application/user/UpdateProfile.js';
import { UploadUserAvatar } from '../../application/user/UploadUserAvatar.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { logDelegatedUsage, resolveEffectiveGithubToken } from '../../application/github/resolveEffectiveGithubToken.js';
import { pool } from '../../infrastructure/db/index.js';
import { memoKey } from '../../infrastructure/request/RequestMemo.js';
import { requestTabContext } from '../../infrastructure/request/RequestTabContext.js';
import { requestMemoScope } from '../../presentation/middleware/requestMemoScope.js';
import { requestTabScope } from '../../presentation/middleware/requestTabScope.js';
import { workspaceScope } from '../../presentation/middleware/workspaceScope.js';
import { now, passwordHasher, passwordResetTokenRepo, projectMemberRepo, projectRepo, requestMemo, requestWorkspaceContext, sessionRepo, userRepo, workspaceRepo } from '../core.js';
import { MAX_ATTACHMENT_BYTES, adminAuditLog, agentTokenRepo, aiConversationEventHub, aiConversationService, appBaseUrl, attachmentStorage, buyPlan, getUserUsage, gitTokenDelegationRepo, githubTokenRepo, userActivityRepo, visibleTaskIds } from '../taskServices.js';
import { mailingService } from '../messaging.js';
import { SYNC_MAX_BLOB_BYTES, fileSyncService } from '../sitesAndApps.js';
import { chatEventHub, chatService, liveEventHub, liveService } from '../liveAndChat.js';
import { authDeps, requestPasswordReset } from '../automationJobs.js';
import { emailActionService, telegramDigestActionService } from '../digests.js';
import { aiActionBatchService } from '../aiActions.js';
import { handleIncidentSignal } from '../monitoring.js';
import { deploymentAuditRuns } from '../overview.js';

export const deploymentHttpDeps: AppDeps['deployment'] = new GetDeploymentStatus({
  now,
  revision: new FileDeployedRevision(deployedBuildFile),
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
});

const appErrorReportRepo = new MysqlAppErrorReportRepository(pool);
export const appErrorsHttpDeps: AppDeps['appErrors'] = new AppErrorReports({
  repo: appErrorReportRepo,
  idGen: idGenerator,
  now,
  ...(process.env.APP_ERROR_INGEST_KEY_SHA256 ? { keySha256: process.env.APP_ERROR_INGEST_KEY_SHA256 } : {}),
  onErrorIngested: async (report) => {
    await handleIncidentSignal.handleAppErrorReport(report, (q) => appErrorReportRepo.countRecent(q));
  },
});

export const imageGenerationHttpDeps: AppDeps['imageGeneration'] = new ImageGenerationService({
  conversations: aiConversationService,
  // IMAGE_GEN_MAX_ACTIVE — одновременно (по умолчанию 4), IMAGE_GEN_DAILY_LIMIT — за сутки (0 = без лимита, по умолчанию).
  jobs: new MysqlImageGenerationRepository(pool, {
    maxActive: Math.max(0, Number(process.env.IMAGE_GEN_MAX_ACTIVE ?? 4) || 0),
    perDay: Math.max(0, Number(process.env.IMAGE_GEN_DAILY_LIMIT ?? 0) || 0),
  }),
  storage: attachmentStorage,
  dispatcherUserId: process.env.IMAGE_DISPATCHER_USER_ID ?? '',
  idGen: idGenerator,
});

export const workspaceScopeHttpDeps: AppDeps['workspaceScope'] = workspaceScope({ workspaces: workspaceRepo, run: (userId, workspace, next) => requestWorkspaceContext.run(userId, workspace, next) });

export const requestMemoScopeHttpDeps: AppDeps['requestMemoScope'] = requestMemoScope({ run: (active, next) => requestMemo.run(active, next) });

export const requestTabScopeHttpDeps: AppDeps['requestTabScope'] = requestTabScope({ run: (tabId, next) => requestTabContext.run(tabId, next) });

export const emailActionsHttpDeps: AppDeps['emailActions'] = { service: emailActionService, appUrl: appBaseUrl };

export const mailingHttpDeps: AppDeps['mailing'] = { service: mailingService };

export const telegramDigestActionsHttpDeps: AppDeps['telegramDigestActions'] = { service: telegramDigestActionService };

export const authHttpDeps: AppDeps['auth'] = {
  register: new Register(authDeps),
  login: new Login(authDeps),
  logout: new Logout(sessionRepo),
  impersonation: new Impersonation({ users: userRepo, sessions: sessionRepo, idGen: idGenerator, now, audit: adminAuditLog }),
  getCurrentUser: new GetCurrentUser({
    users: userRepo,
    sessions: sessionRepo,
    now,
    lastSeen: new LastSeenTracker(userActivityRepo),
    onUserResolved: (user, currentWorkspaceId) => {
      requestMemo.seed(memoKey('users.isAdmin', user.id), user.isAdmin);
      requestMemo.seed(memoKey('users.getById', user.id), user);
      if (currentWorkspaceId !== undefined) {
        requestMemo.seed(memoKey('workspace.currentId', user.id), currentWorkspaceId);
      }
    },
  }),
  requestPasswordReset,
  resetPassword: new ResetPassword({
    users: userRepo,
    tokens: passwordResetTokenRepo,
    sessions: sessionRepo,
    agentTokens: agentTokenRepo,
    passwordHasher,
    now,
  }),
};

export const userHttpDeps: AppDeps['user'] = {
  updateProfile: new UpdateProfile(userRepo),
  uploadAvatar: new UploadUserAvatar({ users: userRepo, storage: attachmentStorage }),
  getUserUsage,
  buyPlan,
};

export const fileSyncHttpDeps: AppDeps['fileSync'] = {
  service: fileSyncService,
  maxBlobBytes: SYNC_MAX_BLOB_BYTES,
};

export const liveHttpDeps: AppDeps['live'] = {
  activity: new GetProjectWorkerActivity({
    projects: projectRepo,
    members: projectMemberRepo,
    activity: new MysqlTaskWorkerActivityRepository(pool),
    visibleTaskIds,
  }),
  service: liveService,
  liveEventHub,
};

export const chatHttpDeps: AppDeps['chat'] = {
  service: chatService,
  chatEventHub,
  storage: attachmentStorage,
  idGen: idGenerator,
  maxAttachmentBytes: MAX_ATTACHMENT_BYTES,
};

export const aiConversationsHttpDeps: AppDeps['aiConversations'] = {
  service: aiConversationService,
  eventHub: aiConversationEventHub,
};

export const aiActionBatchesHttpDeps: AppDeps['aiActionBatches'] = { service: aiActionBatchService };
