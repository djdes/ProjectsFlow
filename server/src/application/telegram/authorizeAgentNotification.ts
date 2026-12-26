import { TaskNotFoundError } from '../../domain/task/errors.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireDispatcherAccess } from '../project/projectAccess.js';
import type { TaskRepository } from '../task/TaskRepository.js';

export type AgentNotificationVerdict = 'ok' | 'not_dispatcher' | 'not_project_member';

export type AgentNotificationCommand = {
  readonly callerUserId: string;
  readonly callerIsAdmin: boolean;
  readonly taskId: string | null;
  // null means a task broadcast: the server picks the recipients.
  readonly recipientUserId: string | null;
};

export type AuthorizeAgentNotification = (cmd: AgentNotificationCommand) => Promise<AgentNotificationVerdict>;

type Deps = {
  readonly tasks: Pick<TaskRepository, 'getById'>;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
};

// The bot writes to people only about project work. With a task the caller must be that project's
// dispatcher (or an admin) and a chosen recipient a project member. Without a task only the caller
// may be written to (admins: anyone). A foreign project answers 403/404 via requireDispatcherAccess.
export function authorizeAgentNotification(deps: Deps): AuthorizeAgentNotification {
  return async (cmd) => {
    const self = cmd.recipientUserId === cmd.callerUserId;
    if (!cmd.taskId) return self || cmd.callerIsAdmin ? 'ok' : 'not_dispatcher';
    const task = await deps.tasks.getById(cmd.taskId);
    if (!task) throw new TaskNotFoundError(cmd.taskId);
    await requireDispatcherAccess(deps, task.projectId, cmd.callerUserId);
    if (cmd.recipientUserId === null || self) return 'ok';
    const membership = await deps.members.findForProject(task.projectId, cmd.recipientUserId);
    return membership ? 'ok' : 'not_project_member';
  };
}
