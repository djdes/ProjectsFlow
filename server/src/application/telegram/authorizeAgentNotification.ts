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
  // null — broadcast по задаче: получателей выбирает сервер.
  readonly recipientUserId: string | null;
};

export type AuthorizeAgentNotification = (cmd: AgentNotificationCommand) => Promise<AgentNotificationVerdict>;

type Deps = {
  readonly tasks: Pick<TaskRepository, 'getById'>;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
};

// Бот пишет людям только по делу проекта. По задаче вызывать может диспетчер её проекта (или admin),
// а выбранный им получатель — участник этого проекта. Без задачи — только самому себе (admin — кому
// угодно). Чужой проект отвечает 403/404 из requireDispatcherAccess.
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
