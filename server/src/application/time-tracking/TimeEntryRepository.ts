import type { TimeEntry } from '../../domain/time-tracking/TimeEntry.js';

export type CreateTimeEntryInput = {
  readonly id: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly userId: string;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly durationSec: number;
  readonly note: string | null;
  readonly hourlyRateKopecks: number | null;
};

export interface TimeEntryRepository {
  getById(id: string): Promise<TimeEntry | null>;
  findRunningByUser(userId: string): Promise<TimeEntry[]>;
  listByTask(taskId: string): Promise<TimeEntry[]>;
  listByProject(projectId: string): Promise<TimeEntry[]>;
  create(input: CreateTimeEntryInput): Promise<TimeEntry>;
  stopEntry(id: string, endedAt: Date, durationSec: number): Promise<TimeEntry | null>;
  delete(id: string): Promise<boolean>;
  // Атомарно помечает завершённые невыгруженные записи (ended_at IS NOT NULL AND synced_finance_entry_id IS NULL).
  // Возвращает число реально обновлённых строк для защиты от дублей.
  markSyncedToFinance(entryIds: readonly string[], financeEntryId: string): Promise<number>;
}

export type TaskAiCostAggregate = {
  readonly taskId: string;
  readonly costUsd: number;
  readonly sessionCount: number;
};

// Лёгкий read-порт стоимости AI-сессий (live_sessions) по задаче и по проекту целиком.
export interface LiveSessionCostReader {
  sumCostForTask(taskId: string): Promise<{ readonly costUsd: number; readonly sessionCount: number }>;
  sumCostByTaskForProject(projectId: string): Promise<TaskAiCostAggregate[]>;
}
