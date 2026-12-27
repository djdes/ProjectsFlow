import type {
  ProjectCostBreakdown,
  SyncTimeToFinanceResult,
  TaskTimeSummary,
  TimeEntry,
} from '@/domain/time-tracking/TimeEntry';

export type ManualTimeInput = {
  readonly durationSec: number;
  readonly note?: string | null;
};

export interface TimeTrackingRepository {
  getActiveTimer(): Promise<TimeEntry | null>;
  getTaskSummary(projectId: string, taskId: string): Promise<TaskTimeSummary>;
  startTimer(projectId: string, taskId: string, note?: string | null): Promise<TimeEntry>;
  stopTimer(entryId: string): Promise<TimeEntry>;
  logManualTime(projectId: string, taskId: string, input: ManualTimeInput): Promise<TimeEntry>;
  deleteEntry(entryId: string): Promise<void>;
  getProjectSummary(projectId: string): Promise<ProjectCostBreakdown>;
  syncToFinance(projectId: string): Promise<SyncTimeToFinanceResult>;
}
