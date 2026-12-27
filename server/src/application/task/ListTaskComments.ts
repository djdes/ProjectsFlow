import type { TaskComment } from '../../domain/task/TaskComment.js';
import type { TaskAttachment } from '../../domain/task/TaskAttachment.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireTaskReadAccess } from './taskAuthorization.js';
import type { TaskRepository } from './TaskRepository.js';
import type { TaskCommentRepository } from './TaskCommentRepository.js';
import type { TaskAttachmentRepository } from './TaskAttachmentRepository.js';
import type { CommentAcknowledgementRepository } from './CommentAcknowledgementRepository.js';
import type { CommentAcknowledgement } from '../../domain/task/CommentAcknowledgement.js';

// Read-model: комментарий + его вложения (для ленты обсуждения).
export type TaskCommentWithAttachments = TaskComment & {
  readonly attachments: TaskAttachment[];
  readonly acknowledgements: CommentAcknowledgement[];
};

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly comments: TaskCommentRepository;
  readonly attachments: TaskAttachmentRepository;
  readonly acknowledgements?: CommentAcknowledgementRepository;
};

export class ListTaskComments {
  constructor(private readonly deps: Deps) {}

  async execute(
    projectId: string,
    ownerUserId: string,
    taskId: string,
  ): Promise<TaskCommentWithAttachments[]> {
    // requireTaskReadAccess already validates that the task exists and belongs to projectId.
    await requireTaskReadAccess(this.deps, projectId, taskId, ownerUserId);
    const comments = await this.deps.comments.listByTask(taskId);
    if (comments.length === 0) return [];
    const commentIds = comments.map((c) => c.id);
    const [byComment, accepted] = await Promise.all([
      this.deps.attachments.listByCommentIds(commentIds),
      this.deps.acknowledgements ? this.deps.acknowledgements.listByComments(commentIds) : Promise.resolve([]),
    ]);
    const acceptedByComment = new Map<string, CommentAcknowledgement[]>();
    for (const a of accepted) {
      const list = acceptedByComment.get(a.commentId);
      if (list) list.push(a);
      else acceptedByComment.set(a.commentId, [a]);
    }
    return comments.map((c) => ({
      ...c,
      attachments: byComment.get(c.id) ?? [],
      acknowledgements: acceptedByComment.get(c.id) ?? [],
    }));
  }
}
