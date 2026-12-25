// Зависимости HTTP-слоя для createApp (см. index.ts): projects.
import type { AppDeps } from '../../presentation/http.js';
import { CheckGitCollision } from '../../application/project/CheckGitCollision.js';
import { ConvertProjectToPlatformBackend } from '../../application/site/ConvertProjectToPlatformBackend.js';
import { CreateProject } from '../../application/project/CreateProject.js';
import { CreateProjectRepo } from '../../application/project/CreateProjectRepo.js';
import { CreateTask } from '../../application/task/CreateTask.js';
import { DeleteProject } from '../../application/project/DeleteProject.js';
import { DrizzleBoardViewRepository } from '../../infrastructure/repositories/DrizzleBoardViewRepository.js';
import { DrizzleTaskPropertyRepository } from '../../infrastructure/repositories/DrizzleTaskPropertyRepository.js';
import { DrizzleTaskTemplateRepository } from '../../infrastructure/repositories/DrizzleTaskTemplateRepository.js';
import { EnsureProjectAppRepo } from '../../application/project/EnsureProjectAppRepo.js';
import { FilePlatformBackendContract } from '../../infrastructure/site/FilePlatformBackendContract.js';
import { GetOrCreateInbox } from '../../application/project/GetOrCreateInbox.js';
import { GetProject } from '../../application/project/GetProject.js';
import { GetProjectSite } from '../../application/site/GetProjectSite.js';
import { GetProjectWorkerOverview } from '../../application/agent/GetProjectWorkerOverview.js';
import { ImportProjectRepo } from '../../application/project/ImportProjectRepo.js';
import { LaunchProject } from '../../application/site/LaunchProject.js';
import { ListDispatcherCandidates } from '../../application/project/ListDispatcherCandidates.js';
import { ListGitTokenAccessLog } from '../../application/project/ListGitTokenAccessLog.js';
import { ListProjectCommits } from '../../application/github/ListProjectCommits.js';
import { ListProjectMembers } from '../../application/project/ListProjectMembers.js';
import { ListProjects } from '../../application/project/ListProjects.js';
import { ListSharedMembers } from '../../application/project/ListSharedMembers.js';
import { ManageKanbanColumns } from '../../application/kanban/ManageKanbanColumns.js';
import { PublishProject } from '../../application/project/PublishProject.js';
import { ReorderFavoriteProjects } from '../../application/project/ReorderFavoriteProjects.js';
import { ReorderProjects } from '../../application/project/ReorderProjects.js';
import { RequestProjectJoin } from '../../application/project/RequestProjectJoin.js';
import { ResolveProjectJoinRequest } from '../../application/project/ResolveProjectJoinRequest.js';
import { SetGitTokenDelegation } from '../../application/project/SetGitTokenDelegation.js';
import { SetProjectDispatcher } from '../../application/project/SetProjectDispatcher.js';
import { SetProjectGroupHints } from '../../application/project/SetProjectGroupHints.js';
import { SetProjectMultiTaskWorker } from '../../application/project/SetProjectMultiTaskWorker.js';
import { SetPublicAppearance } from '../../application/project/SetPublicAppearance.js';
import { SetPublicIndexing } from '../../application/project/SetPublicIndexing.js';
import { ToggleProjectFavorite } from '../../application/project/ToggleProjectFavorite.js';
import { UnpublishProject } from '../../application/project/UnpublishProject.js';
import { UpdateProject } from '../../application/project/UpdateProject.js';
import { db } from '../../infrastructure/db/index.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { now, projectMemberRepo, projectRepo, resolveActiveWorkspace, resolveWorkspaceId, setActiveWorkspaceForProject, userRepo, workerPolicy, workspaceRepo } from '../core.js';
import { activityRecorder, notificationRepo, notifyProjectChanged, notifyTaskChanged, projectJoinRequestRepo } from '../notifications.js';
import { MAX_COVER_BYTES, agentTokenRepo, appBaseUrl, attachmentStorage, automationRepo, emailSender, gitTokenDelegationRepo, githubApi, githubTokenRepo, hiddenTaskIds, mayUsePlatformDispatcher, projectPackageJsonReader, resolveDefaultDispatcher, resolveTaskOrigin, taskApprovalService, taskAttachmentRepo, taskRepo, taskVersionRecorder } from '../taskServices.js';
import { SITE_BASE_DOMAIN, siteArtifactRepo, siteArtifactStorage } from '../sitesAndApps.js';
import { liveRepo } from '../liveAndChat.js';
import { projectImportAnalyzer } from '../digests.js';
import { createdPublicBoardSnapshotCache } from '../aiActions.js';

export const projectsHttpDeps: AppDeps['projects'] = {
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
  publicBoardCache: createdPublicBoardSnapshotCache,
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
    mayUsePlatformDispatcher,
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
    mayUsePlatformDispatcher,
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
};
