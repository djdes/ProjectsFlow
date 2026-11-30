import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { taskAttachments, taskComments, taskCommits, tasks } from '../db/schema.js';
import type { ApplyTaskMergeInput, TaskMergeRepository } from '../../application/task/TaskMergeRepository.js';
import type { TaskVersionRecorder } from '../../application/task/TaskVersionRecorder.js';
import type { Task } from '../../domain/task/Task.js';
import { TaskNotFoundError } from '../../domain/task/errors.js';

type TaskReader = {
  getById(taskId: string): Promise<Task | null>;
  getByIdIncludingDeleted(taskId: string): Promise<Task | null>;
};

// Слияние задач-дублей: всё, что принадлежит A, переезжает в B одной транзакцией, A — в корзину.
// Версии (история правок) пишутся после коммита, как у DrizzleTaskRepository.
export class DrizzleTaskMergeRepository implements TaskMergeRepository {
  constructor(
    private readonly db: Database,
    private readonly reader: TaskReader,
    private readonly history?: Pick<TaskVersionRecorder, 'record'>,
  ) {}

  async apply(input: ApplyTaskMergeInput): Promise<void> {
    const { targetTaskId: B, sourceTaskId: A, actorUserId } = input;
    const targetBefore = this.history ? await this.reader.getById(B) : null;
    const sourceBefore = this.history ? await this.reader.getById(A) : null;

    await this.db.transaction(async (tx) => {
      // Блокируем обе строки до конца транзакции: параллельное удаление/слияние подождёт.
      const locked = await tx
        .select({
          id: tasks.id,
          projectId: tasks.projectId,
          deletedAt: tasks.deletedAt,
          originGroupChatId: tasks.originGroupChatId,
          originGroupTitle: tasks.originGroupTitle,
          originGroupAuthorUserId: tasks.originGroupAuthorUserId,
          originGroupAuthorName: tasks.originGroupAuthorName,
        })
        .from(tasks)
        .where(inArray(tasks.id, [A, B]))
        .for('update');
      const target = locked.find((r) => r.id === B && r.deletedAt === null);
      const source = locked.find((r) => r.id === A && r.deletedAt === null);
      if (!target) throw new TaskNotFoundError(B);
      if (!source) throw new TaskNotFoundError(A);

      // Подпись «из группы…» переезжает, только если у B своей нет.
      const origin =
        target.originGroupChatId === null && source.originGroupChatId !== null
          ? {
              originGroupChatId: source.originGroupChatId,
              originGroupTitle: source.originGroupTitle,
              originGroupAuthorUserId: source.originGroupAuthorUserId,
              originGroupAuthorName: source.originGroupAuthorName,
            }
          : {};
      await tx
        .update(tasks)
        .set({ description: input.description, deadline: input.deadline, priority: input.priority, ...origin })
        .where(eq(tasks.id, B));

      // Комментарии — по task_id на момент коммита: попадут и написанные, пока ждали диспетчера.
      await tx
        .update(taskComments)
        // updated_at — ON UPDATE CURRENT_TIMESTAMP (db/009): оставляем как было, иначе каждый
        // перенесённый комментарий показывался бы «изменён».
        .set({ taskId: B, mergedFromTaskId: A, mergedFromLabel: input.sourceLabel, updatedAt: sql`updated_at` })
        .where(eq(taskComments.taskId, A));
      // Вложения и задачи, и комментариев A (у вложений комментария task_id тоже A).
      await tx.update(taskAttachments).set({ taskId: B }).where(eq(taskAttachments.taskId, A));
      // Коммиты: UNIQUE (task_id, sha) — дубли у A удаляем до переноса.
      await tx.execute(
        sql`DELETE a FROM task_commits a JOIN task_commits b ON b.task_id = ${B} AND b.sha = a.sha WHERE a.task_id = ${A}`,
      );
      await tx.update(taskCommits).set({ taskId: B }).where(eq(taskCommits.taskId, A));
      // Подзадачи A становятся подзадачами B — кроме самой B (её могли бросить на родителя)
      // и подзадач из другого проекта: родитель всегда в том же проекте (см. CreateTask),
      // такие просто отвязываются.
      await tx
        .update(tasks)
        .set({ parentTaskId: B })
        .where(and(eq(tasks.parentTaskId, A), ne(tasks.id, B), eq(tasks.projectId, target.projectId), isNull(tasks.deletedAt)));
      await tx.update(tasks).set({ parentTaskId: null }).where(and(eq(tasks.parentTaskId, A), isNull(tasks.deletedAt)));
      // Куда бот шлёт «готово» (db/167, PK task_id): берём от A, только если у B своего нет.
      await tx.execute(
        sql`UPDATE telegram_task_origins SET task_id = ${B} WHERE task_id = ${A} AND NOT EXISTS (SELECT 1 FROM (SELECT task_id FROM telegram_task_origins WHERE task_id = ${B}) AS t)`,
      );
      await tx.execute(sql`DELETE FROM telegram_task_origins WHERE task_id = ${A}`);

      await tx.insert(taskComments).values({
        id: input.systemCommentId,
        taskId: B,
        ownerUserId: actorUserId,
        body: `Объединено с задачей «${input.sourceLabel}»`,
        actorKind: 'system',
        notifyMode: 'none',
      });
      await tx
        .update(tasks)
        .set({ deletedAt: sql`CURRENT_TIMESTAMP`, deletedBy: actorUserId })
        .where(and(eq(tasks.id, A), isNull(tasks.deletedAt)));
    });

    if (!this.history) return;
    const targetAfter = await this.reader.getById(B);
    if (targetAfter && targetBefore) await this.history.record(targetAfter, actorUserId, targetBefore);
    if (sourceBefore) await this.history.record(sourceBefore, actorUserId, sourceBefore, ['deleted']);
  }
}
