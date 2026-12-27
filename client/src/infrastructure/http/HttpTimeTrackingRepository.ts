import type {
  ProjectCostBreakdown,
  SyncTimeToFinanceResult,
  TaskTimeEntryView,
  TaskTimeSummary,
  TimeEntry,
} from '@/domain/time-tracking/TimeEntry';
import type {
  ManualTimeInput,
  TimeTrackingRepository,
} from '@/application/time-tracking/TimeTrackingRepository';
import { httpClient, type HttpClient } from './httpClient';

type TimeEntryDto = {
  id: string;
  projectId: string;
  taskId: string;
  userId: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number;
  note: string | null;
  hourlyRateKopecks: number | null;
  syncedFinanceEntryId: string | null;
  createdAt: string;
};

type TaskTimeEntryViewDto = TimeEntryDto & {
  userDisplayName: string;
  effectiveDurationSec: number;
  costKopecks: number;
};

type TaskTimeSummaryDto = {
  projectId: string;
  taskId: string;
  entries: TaskTimeEntryViewDto[];
  activeEntry: TaskTimeEntryViewDto | null;
  totalHumanSeconds: number;
  totalHumanCostKopecks: number;
  aiCostUsd: number;
  aiCostKopecks: number;
  aiSessionCount: number;
  totalCostKopecks: number;
  usdToRubRate: number;
};

function fromEntryDto(dto: TimeEntryDto): TimeEntry {
  return {
    id: dto.id,
    projectId: dto.projectId,
    taskId: dto.taskId,
    userId: dto.userId,
    startedAt: new Date(dto.startedAt),
    endedAt: dto.endedAt ? new Date(dto.endedAt) : null,
    durationSec: dto.durationSec,
    note: dto.note,
    hourlyRateKopecks: dto.hourlyRateKopecks,
    syncedFinanceEntryId: dto.syncedFinanceEntryId,
    createdAt: new Date(dto.createdAt),
  };
}

function fromEntryViewDto(dto: TaskTimeEntryViewDto): TaskTimeEntryView {
  return {
    ...fromEntryDto(dto),
    userDisplayName: dto.userDisplayName,
    effectiveDurationSec: dto.effectiveDurationSec,
    costKopecks: dto.costKopecks,
  };
}

function fromTaskSummaryDto(dto: TaskTimeSummaryDto): TaskTimeSummary {
  return {
    projectId: dto.projectId,
    taskId: dto.taskId,
    entries: dto.entries.map(fromEntryViewDto),
    activeEntry: dto.activeEntry ? fromEntryViewDto(dto.activeEntry) : null,
    totalHumanSeconds: dto.totalHumanSeconds,
    totalHumanCostKopecks: dto.totalHumanCostKopecks,
    aiCostUsd: dto.aiCostUsd,
    aiCostKopecks: dto.aiCostKopecks,
    aiSessionCount: dto.aiSessionCount,
    totalCostKopecks: dto.totalCostKopecks,
    usdToRubRate: dto.usdToRubRate,
  };
}

export class HttpTimeTrackingRepository implements TimeTrackingRepository {
  private readonly client: HttpClient;

  constructor(client: HttpClient = httpClient) {
    this.client = client;
  }

  async getActiveTimer(): Promise<TimeEntry | null> {
    const { entry } = await this.client.get<{ entry: TimeEntryDto | null }>('/time-tracking/active');
    return entry ? fromEntryDto(entry) : null;
  }

  async getTaskSummary(projectId: string, taskId: string): Promise<TaskTimeSummary> {
    const { summary } = await this.client.get<{ summary: TaskTimeSummaryDto }>(
      `/projects/${projectId}/tasks/${taskId}/time-entries`,
    );
    return fromTaskSummaryDto(summary);
  }

  async startTimer(projectId: string, taskId: string, note?: string | null): Promise<TimeEntry> {
    const { entry } = await this.client.post<{ entry: TimeEntryDto }>(
      `/projects/${projectId}/tasks/${taskId}/time-entries/start`,
      { note: note ?? null },
    );
    return fromEntryDto(entry);
  }

  async stopTimer(entryId: string): Promise<TimeEntry> {
    const { entry } = await this.client.post<{ entry: TimeEntryDto }>(
      `/time-entries/${entryId}/stop`,
    );
    return fromEntryDto(entry);
  }

  async logManualTime(
    projectId: string,
    taskId: string,
    input: ManualTimeInput,
  ): Promise<TimeEntry> {
    const { entry } = await this.client.post<{ entry: TimeEntryDto }>(
      `/projects/${projectId}/tasks/${taskId}/time-entries`,
      input,
    );
    return fromEntryDto(entry);
  }

  async deleteEntry(entryId: string): Promise<void> {
    await this.client.delete<void>(`/time-entries/${entryId}`);
  }

  async getProjectSummary(projectId: string): Promise<ProjectCostBreakdown> {
    const { summary } = await this.client.get<{ summary: ProjectCostBreakdown }>(
      `/projects/${projectId}/time-summary`,
    );
    return summary;
  }

  async syncToFinance(projectId: string): Promise<SyncTimeToFinanceResult> {
    const { result } = await this.client.post<{ result: SyncTimeToFinanceResult }>(
      `/projects/${projectId}/time-summary/sync-finance`,
    );
    return result;
  }
}
