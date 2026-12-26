// Зависимости HTTP-слоя для createApp (см. index.ts): digest, telemetry, meStats, assignees.
import type { AppDeps } from '../../presentation/http.js';
import { ChangeTaskAssignee } from '../../application/task/ChangeTaskAssignee.js';
import { CountMyCompletedToday } from '../../application/stats/CountMyCompletedToday.js';
import { GetDigestSettings } from '../../application/digest/GetDigestSettings.js';
import { GetInboxOverview } from '../../application/task/GetInboxOverview.js';
import { GetMyCompletedStats } from '../../application/stats/GetMyCompletedStats.js';
import { GetOrCreateInbox } from '../../application/project/GetOrCreateInbox.js';
import { ListMemberTasksForLead } from '../../application/task/ListMemberTasksForLead.js';
import { ListUnreadTasks } from '../../application/task/ListUnreadTasks.js';
import { MoveTaskToProject } from '../../application/task/MoveTaskToProject.js';
import { SaveDigestSettings } from '../../application/digest/SaveDigestSettings.js';
import { TriggerDailyDigestNow } from '../../application/digest/TriggerDailyDigestNow.js';
import { idGenerator } from '../../infrastructure/id/idGenerator.js';
import { productTelemetryRepo, projectMemberRepo, projectRepo, recentTaskViewRepo, resolveActiveWorkspace, resolveWorkspaceId, userRepo, workspaceRepo } from '../core.js';
import { activityRecorder, activityRepo, notifyTaskChanged, workflowEffects } from '../notifications.js';
import { TaskNotFoundError } from '../../domain/task/errors.js';
import { digestSettingsRepo, resolveTaskOrigin, taskApprovalService, taskAttachmentRepo, taskCommentRepo, taskCommitRepo, taskRepo, telegramClient } from '../taskServices.js';
import { isWorkspaceMember } from '../telegramComposer.js';
import { sendDailyDigest } from '../digests.js';
import { listApprovalQueue, listAssignedToMe, listAssignedToOthers, listAwaitingMyReply, listPersonalOfColleagues } from '../overview.js';

export const digestHttpDeps: AppDeps['digest'] = {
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
};

export const telemetryHttpDeps: AppDeps['telemetry'] = {
  repo: productTelemetryRepo,
};

export const meStatsHttpDeps: AppDeps['meStats'] = {
  countMyCompletedToday: new CountMyCompletedToday({ activity: activityRepo, resolveActiveWorkspace }),
  getMyCompletedStats: new GetMyCompletedStats({
    tasks: taskRepo,
    activity: activityRepo,
    workspaces: workspaceRepo,
  }),
  listUnreadTasks: new ListUnreadTasks({ views: recentTaskViewRepo, resolveActiveWorkspace }),
};

const changeAssignee = new ChangeTaskAssignee({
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
});

// Боевые эффекты правил «событие → действие» (холдер — у RunWorkflow в notifications.ts).
// Правило создаёт тот, у кого есть update_project, и срабатывает без живого пользователя, поэтому
// действие идёт от имени владельца проекта — через те же проверки, что и ручное назначение
// (ответственным может стать только участник проекта). Доска узнаёт об изменении сразу.
async function projectOwnerId(projectId: string): Promise<string> {
  const project = await projectRepo.getById(projectId);
  if (!project) throw new Error('проект не найден');
  return project.ownerId;
}
workflowEffects.delegate = async (projectId, taskId, assigneeUserId) => {
  const ownerId = await projectOwnerId(projectId);
  const task = await changeAssignee.execute(projectId, taskId, ownerId, assigneeUserId);
  notifyTaskChanged(task.projectId, [task.assignee.userId]);
};
workflowEffects.setPriority = async (projectId, taskId, priority) => {
  const task = await taskRepo.getById(taskId);
  if (!task || task.projectId !== projectId) throw new TaskNotFoundError(taskId);
  if (task.priority === priority) return;
  const updated = await taskRepo.update(taskId, { priority }, await projectOwnerId(projectId));
  if (!updated) throw new TaskNotFoundError(taskId);
  notifyTaskChanged(projectId, [updated.assignee.userId]);
};

export const assigneesHttpDeps: AppDeps['assignees'] = {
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
  changeAssignee,
};
