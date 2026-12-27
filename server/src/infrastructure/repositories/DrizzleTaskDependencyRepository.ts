import { aliasedTable, and, asc, eq, isNull, or } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { taskDependencies, tasks } from '../db/schema.js';
import type { TaskDependencyEdge } from '../../domain/task/TaskDependency.js';
import type {
  AddTaskDependencyInput,
  TaskDependencyRepository,
} from '../../application/task/TaskDependencyRepository.js';

export class DrizzleTaskDependencyRepository implements TaskDependencyRepository {
  constructor(private readonly db: Database) {}

  async listByProject(projectId: string): Promise<TaskDependencyEdge[]> {
    const dependentTask = aliasedTable(tasks, 'dep_child_task');
    const blockerTask = aliasedTable(tasks, 'dep_parent_task');
    const rows = await this.db
      .select({
        taskId: taskDependencies.taskId,
        dependsOnTaskId: taskDependencies.dependsOnTaskId,
        createdBy: taskDependencies.createdBy,
        createdAt: taskDependencies.createdAt,
      })
      .from(taskDependencies)
      .innerJoin(dependentTask, eq(dependentTask.id, taskDependencies.taskId))
      .innerJoin(blockerTask, eq(blockerTask.id, taskDependencies.dependsOnTaskId))
      .where(
        and(
          eq(dependentTask.projectId, projectId),
          eq(blockerTask.projectId, projectId),
          isNull(dependentTask.deletedAt),
          isNull(blockerTask.deletedAt),
        ),
      )
      .orderBy(asc(taskDependencies.createdAt), asc(taskDependencies.taskId));
    return rows.map((r) => ({
      taskId: r.taskId,
      dependsOnTaskId: r.dependsOnTaskId,
      createdBy: r.createdBy ?? null,
      createdAt: r.createdAt,
    }));
  }

  async listDependencies(taskId: string): Promise<TaskDependencyEdge[]> {
    const rows = await this.db
      .select({
        taskId: taskDependencies.taskId,
        dependsOnTaskId: taskDependencies.dependsOnTaskId,
        createdBy: taskDependencies.createdBy,
        createdAt: taskDependencies.createdAt,
      })
      .from(taskDependencies)
      .innerJoin(tasks, eq(tasks.id, taskDependencies.dependsOnTaskId))
      .where(and(eq(taskDependencies.taskId, taskId), isNull(tasks.deletedAt)))
      .orderBy(asc(taskDependencies.createdAt), asc(taskDependencies.dependsOnTaskId));
    return rows.map((r) => ({
      taskId: r.taskId,
      dependsOnTaskId: r.dependsOnTaskId,
      createdBy: r.createdBy ?? null,
      createdAt: r.createdAt,
    }));
  }

  async listDependents(dependsOnTaskId: string): Promise<TaskDependencyEdge[]> {
    const rows = await this.db
      .select({
        taskId: taskDependencies.taskId,
        dependsOnTaskId: taskDependencies.dependsOnTaskId,
        createdBy: taskDependencies.createdBy,
        createdAt: taskDependencies.createdAt,
      })
      .from(taskDependencies)
      .innerJoin(tasks, eq(tasks.id, taskDependencies.taskId))
      .where(and(eq(taskDependencies.dependsOnTaskId, dependsOnTaskId), isNull(tasks.deletedAt)))
      .orderBy(asc(taskDependencies.createdAt), asc(taskDependencies.taskId));
    return rows.map((r) => ({
      taskId: r.taskId,
      dependsOnTaskId: r.dependsOnTaskId,
      createdBy: r.createdBy ?? null,
      createdAt: r.createdAt,
    }));
  }

  async add(input: AddTaskDependencyInput): Promise<boolean> {
    const result = await this.db
      .insert(taskDependencies)
      .ignore()
      .values({
        taskId: input.taskId,
        dependsOnTaskId: input.dependsOnTaskId,
        createdBy: input.createdBy,
      });
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async remove(taskId: string, dependsOnTaskId: string): Promise<boolean> {
    const result = await this.db
      .delete(taskDependencies)
      .where(
        and(
          eq(taskDependencies.taskId, taskId),
          eq(taskDependencies.dependsOnTaskId, dependsOnTaskId),
        ),
      );
    const affected = (result as unknown as [{ affectedRows: number }])[0]?.affectedRows ?? 0;
    return affected > 0;
  }

  async deleteByTask(taskId: string): Promise<void> {
    await this.db
      .delete(taskDependencies)
      .where(or(eq(taskDependencies.taskId, taskId), eq(taskDependencies.dependsOnTaskId, taskId)));
  }
}
