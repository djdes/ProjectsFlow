// Списки входящих (assignees overview).
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { ListApprovalQueue } from '../application/task/ListApprovalQueue.js';
import { ListPersonalTasksOfColleagues } from '../application/task/ListPersonalTasksOfColleagues.js';
import { ListTasksAssignedToMe } from '../application/task/ListTasksAssignedToMe.js';
import { ListTasksAssignedToOthers } from '../application/task/ListTasksAssignedToOthers.js';
import { ListTasksAwaitingMyReply } from '../application/task/ListTasksAwaitingMyReply.js';
import { memoKey, requestScopedCountsByTasks } from '../infrastructure/request/RequestMemo.js';
import { projectMemberRepo, projectRepo, requestMemo, resolveActiveWorkspace, userRepo, workspaceRepo } from './core.js';
import { taskApprovalService, taskAttachmentRepo, taskCommentRepo, taskCommitRepo, taskRepo } from './taskServices.js';

// The inbox lists: each has its own endpoint, and /api/assignees/overview runs all five at once.
// Memoize read-only project/user lookups for the duration of one GET request (requestMemoScope),
// so the five parallel overview lists don't query the same projects and users repeatedly.
export const overviewProjects: typeof projectRepo = Object.assign(Object.create(Object.getPrototypeOf(projectRepo)), projectRepo, {
  getById: (id: string) => requestMemo.memoize(memoKey('projects.getById', id), () => projectRepo.getById(id)),
  isInWorkspace: (projectId: string, workspaceId: string) =>
    requestMemo.memoize(memoKey('projects.isInWorkspace', projectId, workspaceId), () =>
      projectRepo.isInWorkspace(projectId, workspaceId),
    ),
});
export const overviewUsers: typeof userRepo = Object.assign(Object.create(Object.getPrototypeOf(userRepo)), userRepo, {
  getById: (id: string) => requestMemo.memoize(memoKey('users.getById', id), () => userRepo.getById(id)),
});
export const overviewTaskCommits: typeof taskCommitRepo = Object.assign(Object.create(Object.getPrototypeOf(taskCommitRepo)), taskCommitRepo, {
  countsByTasks: requestScopedCountsByTasks(requestMemo, 'commits', (ids) => taskCommitRepo.countsByTasks(ids)),
});
export const overviewAttachments: typeof taskAttachmentRepo = Object.assign(Object.create(Object.getPrototypeOf(taskAttachmentRepo)), taskAttachmentRepo, {
  countsByTasks: requestScopedCountsByTasks(requestMemo, 'attachments', (ids) => taskAttachmentRepo.countsByTasks(ids)),
});
export const overviewComments: typeof taskCommentRepo = Object.assign(Object.create(Object.getPrototypeOf(taskCommentRepo)), taskCommentRepo, {
  countsByTasks: requestScopedCountsByTasks(requestMemo, 'comments', (ids) => taskCommentRepo.countsByTasks(ids)),
});
export const listAssignedToMe = new ListTasksAssignedToMe({
  projects: overviewProjects,
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});
export const listAssignedToOthers = new ListTasksAssignedToOthers({
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});
export const listPersonalOfColleagues = new ListPersonalTasksOfColleagues({
  projects: overviewProjects,
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
});
export const listApprovalQueue = new ListApprovalQueue({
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
export const listAwaitingMyReply = new ListTasksAwaitingMyReply({
  projects: overviewProjects,
  members: projectMemberRepo,
  tasks: taskRepo,
  taskCommits: overviewTaskCommits,
  attachments: overviewAttachments,
  comments: overviewComments,
  resolveActiveWorkspace,
  users: overviewUsers,
});

export const deploymentAuditRuns = new Set<string>();
