import type { TaskPriority } from '../../domain/task/Task.js';

// Атомарный перенос данных при слиянии задач-дублей (spec 2026-11-30-task-merge-design.md).
export type ApplyTaskMergeInput = {
  readonly targetTaskId: string;
  readonly sourceTaskId: string;
  readonly actorUserId: string;
  // Готовое описание B (заголовок + описание от диспетчера), срок и приоритет по mergeScalarFields.
  readonly description: string;
  readonly deadline: string | null;
  readonly priority: TaskPriority | null;
  // Первая строка описания A (≤255) — «из задачи «…»» и системный комментарий.
  readonly sourceLabel: string;
  readonly systemCommentId: string;
};

export interface TaskMergeRepository {
  // Одна транзакция. Любая из задач уже удалена → TaskNotFoundError, ничего не меняется.
  apply(input: ApplyTaskMergeInput): Promise<void>;
}
