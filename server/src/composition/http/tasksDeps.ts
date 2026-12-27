// Зависимости HTTP-слоя для createApp (см. index.ts): tasks.
import type { AppDeps } from '../../presentation/http.js';
import { AcknowledgeTaskComment } from '../../application/task/AcknowledgeTaskComment.js';
import { CommitTaskMerge } from '../../application/task/CommitTaskMerge.js';
import { CreateTask } from '../../application/task/CreateTask.js';
import { DeleteTask } from '../../application/task/DeleteTask.js';
import { DeleteTaskAttachment } from '../../application/task/DeleteTaskAttachment.js';
import { DeleteTaskComment } from '../../application/task/DeleteTaskComment.js';
import { DrizzleTaskMergeRepository } from '../../infrastructure/repositories/DrizzleTaskMergeRepository.js';
import { ExportTasksDigest } from '../../application/task/ExportTasksDigest.js';
import { GetCommentNotifications } from '../../application/task/GetCommentNotifications.js';
import { GetProjectTaskVersions } from '../../application/task/GetProjectTaskVersions.js';
import { GetTask } from '../../application/task/GetTask.js';
import { GetTaskAttachment } from '../../application/task/GetTaskAttachment.js';
import { GetTaskVersions } from '../../application/task/GetTaskVersions.js';
import { LinkCommit } from '../../application/task/LinkCommit.js';
import { ListCommentNotifyCandidates } from '../../application/task/ListCommentNotifyCandidates.js';
import { ListTaskAttachments } from '../../application/task/ListTaskAttachments.js';
import { ListTaskComments } from '../../application/task/ListTaskComments.js';
import { ListTaskCommits } from '../../application/task/ListTaskCommits.js';
import { ListTasks } from '../../application/task/ListTasks.js';
import { ListTrashedTasks } from '../../application/task/ListTrashedTasks.js';
import { MoveTask } from '../../application/task/MoveTask.js';
import { PrepareTaskMerge } from '../../application/task/PrepareTaskMerge.js';
import { PurgeDeletedTask } from '../../application/task/PurgeDeletedTask.js';
import { RequestRalphCancel } from '../../application/task/RequestRalphCancel.js';
import { RestoreDeletedTask } from '../../application/task/RestoreDeletedTask.js';
import { RestoreTaskVersion } from '../../application/task/RestoreTaskVersion.js';
import { RevokeRalphCancel } from '../../application/task/RevokeRalphCancel.js';
import { SyncTaskCommits } from '../../application/task/SyncTaskCommits.js';
import { UnlinkCommit } from '../../application/task/UnlinkCommit.js';
import { UpdateTask } from '../../application/task/UpdateTask.js';
import { UpdateTaskComment } from '../../application/task/UpdateTaskComment.js';
import { UploadTaskAttachment } from '../../application/task/UploadTaskAttachment.js';
import { db } from '../../infrastructure/db/index.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { projectMemberRepo, projectRepo, userRepo, workerPolicy } from '../core.js';
import { activityRecorder, notifyCommentAdded, notifyStatusChanged, notifyTaskChanged } from '../notifications.js';
import { MAX_ATTACHMENT_BYTES, advanceUnblockedDependents, aiPromptJobRepo, appBaseUrl, attachmentStorage, commentAcknowledgementRepo, digestSettingsRepo, emailSender, gitTokenDelegationRepo, githubApi, githubTokenRepo, hiddenTaskIds, manageTaskDependencies, repoAccessSecret, resolveTaskOrigin, sendAgentTelegramNotification, serverHandlesAiPromptMode, taskApprovalService, taskAttachmentRepo, taskCommentRepo, taskCommitRepo, taskRepo, taskVersionRecorder, taskVersionRepo, telegramClient } from '../taskServices.js';
import { commentNotificationLogRepo, createTaskCommentUseCase, dispatchCommentNotifications, maybeReopenForClarification, rejectTaskApprovalUseCase, withdrawTaskApprovalUseCase } from '../messaging.js';
import { broadcastTelegramByTask, enqueueAiPromptJob } from '../telegramComposer.js';
import { liveRepo, taskMergeAccessCheck } from '../liveAndChat.js';

export const tasksHttpDeps: AppDeps['tasks'] = {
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
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
    advanceUnblockedDependents,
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
};

export const taskDependenciesHttpDeps: AppDeps['taskDependencies'] = {
  manage: manageTaskDependencies,
  notifyTaskChanged,
};
