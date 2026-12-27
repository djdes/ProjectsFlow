import type { Task } from '../../domain/task/Task.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { TaskRepository } from './TaskRepository.js';
import type { TaskCommitRepository } from './TaskCommitRepository.js';
import type { TaskAttachmentRepository } from './TaskAttachmentRepository.js';
import type { TaskCommentRepository } from './TaskCommentRepository.js';
import { canMember, hasOwnerRights } from '../../domain/project/permissions.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly taskCommits: TaskCommitRepository;
  readonly attachments: TaskAttachmentRepository;
  readonly comments: TaskCommentRepository;
};

export type TaskWithCounts = Task & {
  // Non-interactive digest projections also reuse this type.
  readonly canEdit?: boolean;
  readonly canCancelWork?: boolean;
  readonly commitCount: number;
  readonly attachmentCount: number;
  readonly commentCount: number;
};

export class ListTasks {
  constructor(private readonly deps: Deps) {}

  async execute(projectId: string, ownerUserId: string): Promise<TaskWithCounts[]> {
    const { membership } = await requireProjectAccess(this.deps, projectId, ownerUserId, 'read_project');

    // Доска возвращает строго свои физические задачи. Подмешивать чужие личные не нужно:
    // личная задача всегда лежит во входящих своего ответственного (перенос владения живёт
    // в ChangeTaskAssignee), поэтому «моя» задача и так на моей доске.
    // Общий проект (db/182): только задачи, которые видны в пространстве запроса.
    const all = await this.deps.tasks.listByProject(projectId);
    const tasks = this.deps.members.filterVisibleTasks
      ? await this.deps.members.filterVisibleTasks(ownerUserId, all)
      : all;

    const ids = tasks.map((t) => t.id);
    const [commitCounts, attachmentCounts, commentCounts] = await Promise.all([
      this.deps.taskCommits.countsByTasks(ids),
      this.deps.attachments.countsByTasks(ids),
      this.deps.comments.countsByTasks(ids),
    ]);
    return tasks.map((t) => {
      const canEdit = t.assignee.userId === ownerUserId || hasOwnerRights(membership.role);
      return {
        ...t,
        canEdit,
        // Остановка воркера — для любого редактора проекта (см. checkTaskModifyAccess).
        canCancelWork: canEdit || canMember(membership, 'cancel_agent_job'),
        commitCount: commitCounts.get(t.id) ?? 0,
        attachmentCount: attachmentCounts.get(t.id) ?? 0,
        commentCount: commentCounts.get(t.id) ?? 0,
      };
    });
  }
}
