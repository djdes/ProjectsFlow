import type { Task } from '@/domain/task/Task';

// Слияние задач-дублей (spec 2026-11-30-task-merge-design.md). Задача (projectId, taskId) —
// цель B, source — перетаскиваемая A.
export type TaskRef = { readonly projectId: string; readonly taskId: string };

export interface TaskMergeRepository {
  // Права, занятость воркером, job серверному ИИ. Данные задач не меняет.
  prepare(projectId: string, taskId: string, source: TaskRef): Promise<{ jobId: string }>;
  // Результат диспетчера готов — сервер переносит всё из A в B и возвращает новую B.
  commit(projectId: string, taskId: string, source: TaskRef, jobId: string): Promise<Task>;
}
