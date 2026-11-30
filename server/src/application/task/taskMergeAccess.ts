import type { Task } from '../../domain/task/Task.js';
import { TaskNotFoundError } from '../../domain/task/errors.js';
import { requireTaskDeleteAccess, requireTaskModifyAccess, type TaskModifyAccessDeps } from './taskAuthorization.js';

// Права на слияние: цель (B) пользователь правит, источник (A) — удаляет (он уйдёт в корзину).
// Возвращает живую задачу; чужой проект / нет прав — те же ошибки, что у правки и удаления.
export type TaskMergeAccess = (input: {
  readonly userId: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly role: 'target' | 'source';
}) => Promise<Task>;

export function taskMergeAccess(deps: TaskModifyAccessDeps): TaskMergeAccess {
  return async ({ userId, projectId, taskId, role }) => {
    if (role === 'target') await requireTaskModifyAccess(deps, projectId, taskId, userId, 'update_task');
    else await requireTaskDeleteAccess(deps, projectId, taskId, userId, 'delete_task');
    const task = await deps.tasks.getById(taskId);
    if (!task) throw new TaskNotFoundError(taskId);
    return task;
  };
}
