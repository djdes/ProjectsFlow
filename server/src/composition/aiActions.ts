// Журнал батчей действий ассистента, кэш публичных досок.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { AiActionBatchService } from '../application/ai-action/AiActionBatchService.js';
import { DeleteProject } from '../application/project/DeleteProject.js';
import { DeleteTask } from '../application/task/DeleteTask.js';
import { DrizzleAiActionBatchRepository } from '../infrastructure/repositories/DrizzleAiActionBatchRepository.js';
import { FilePublicBoardSnapshotCache } from '../infrastructure/promo-cache/FilePublicBoardSnapshotCache.js';
import { RestoreDeletedTask } from '../application/task/RestoreDeletedTask.js';
import { UpdateTask } from '../application/task/UpdateTask.js';
import { db } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { projectMemberRepo, projectRepo, userRepo } from './core.js';
import { activityRecorder, setPublicBoardSnapshotCache } from './notifications.js';
import { aiConversationService, attachmentStorage, taskApprovalService, taskAttachmentRepo, taskCommentRepo, taskRepo } from './taskServices.js';

// Журнал батчей действий ассистента (db/135). Откат намеренно ходит через ТЕ ЖЕ
// use-case'ы, что и обычные HTTP-роуты, — иначе Undo обошёл бы проверки прав.
export const aiActionUndoTaskDeps = { projects: projectRepo, members: projectMemberRepo, tasks: taskRepo };
export const aiActionUndoUpdateTask = new UpdateTask({
  ...aiActionUndoTaskDeps,
  approval: taskApprovalService,
  activity: activityRecorder,
});
export const aiActionUndoDeleteTask = new DeleteTask({
  ...aiActionUndoTaskDeps,
  comments: taskCommentRepo,
  activityRecorder,
});
export const aiActionUndoRestoreTask = new RestoreDeletedTask(aiActionUndoTaskDeps);
export const aiActionUndoDeleteProject = new DeleteProject({
  projects: projectRepo,
  members: projectMemberRepo,
  attachments: taskAttachmentRepo,
  storage: attachmentStorage,
});
export const aiActionBatchService = new AiActionBatchService({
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

export const createdPublicBoardSnapshotCache = new FilePublicBoardSnapshotCache({
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  users: userRepo,
});
setPublicBoardSnapshotCache(createdPublicBoardSnapshotCache);
void createdPublicBoardSnapshotCache.refreshAll().catch((err) => {
  console.warn('[promo-cache] initial warm failed:', (err as Error)?.message ?? err);
});

