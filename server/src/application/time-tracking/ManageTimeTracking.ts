import { InsufficientProjectRoleError } from '../../domain/project/errors.js';
import { hasOwnerRights } from '../../domain/project/permissions.js';
import { TaskNotFoundError } from '../../domain/task/errors.js';
import {
  DEFAULT_USD_TO_RUB_RATE,
  MAX_MANUAL_DURATION_SEC,
  MAX_NOTE_LENGTH,
  computeEntryDurationSec,
  computeLaborCostKopecks,
  computeTaskTrueCost,
  monthlySalaryToHourlyRateKopecks,
  type TimeEntry,
} from '../../domain/time-tracking/TimeEntry.js';
import {
  TimeEntryAlreadyStoppedError,
  TimeEntryForbiddenError,
  TimeEntryNotFoundError,
  TimeEntryValidationError,
} from '../../domain/time-tracking/errors.js';
import type { Employee } from '../../domain/finance/types.js';
import type { EmployeeRepository } from '../finance/EmployeeRepository.js';
import type { ProjectFinanceRepository } from '../finance/ProjectFinanceRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { UserRepository } from '../user/UserRepository.js';
import type { LiveSessionCostReader, TimeEntryRepository } from './TimeEntryRepository.js';

export type ManageTimeTrackingDeps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly users: UserRepository;
  readonly employees: EmployeeRepository;
  readonly finance: ProjectFinanceRepository;
  readonly timeEntries: TimeEntryRepository;
  readonly aiCosts: LiveSessionCostReader;
  readonly idGen: () => string;
  readonly now: () => Date;
  readonly usdToRubRate?: number;
};

export type TaskTimeEntryView = TimeEntry & {
  readonly userDisplayName: string;
  readonly effectiveDurationSec: number;
  readonly costKopecks: number;
};

export type TaskTimeSummary = {
  readonly projectId: string;
  readonly taskId: string;
  readonly entries: readonly TaskTimeEntryView[];
  readonly activeEntry: TaskTimeEntryView | null;
  readonly totalHumanSeconds: number;
  readonly totalHumanCostKopecks: number;
  readonly aiCostUsd: number;
  readonly aiCostKopecks: number;
  readonly aiSessionCount: number;
  readonly totalCostKopecks: number;
  readonly usdToRubRate: number;
};

export type ProjectTaskCostBreakdown = {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly humanSeconds: number;
  readonly humanCostKopecks: number;
  readonly aiCostUsd: number;
  readonly aiCostKopecks: number;
  readonly totalCostKopecks: number;
  readonly unsyncedSeconds: number;
  readonly unsyncedCostKopecks: number;
};

export type ProjectCostBreakdown = {
  readonly projectId: string;
  readonly totalHumanSeconds: number;
  readonly totalHumanCostKopecks: number;
  readonly totalAiCostUsd: number;
  readonly totalAiCostKopecks: number;
  readonly totalCostKopecks: number;
  readonly unsyncedSeconds: number;
  readonly unsyncedEntryCount: number;
  readonly unsyncedCostKopecks: number;
  readonly usdToRubRate: number;
  readonly tasks: readonly ProjectTaskCostBreakdown[];
};

export type SyncTimeToFinanceResult = {
  readonly syncedEntryCount: number;
  readonly syncedSeconds: number;
  readonly amountKopecks: number;
  readonly financeExpenseId: string | null;
};

function toDateOnly(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function validateNote(note: string | null | undefined): string | null {
  if (note === undefined || note === null) return null;
  const trimmed = note.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_NOTE_LENGTH) {
    throw new TimeEntryValidationError('Заметка не длиннее 300 символов');
  }
  return trimmed;
}

function extractTaskTitle(description: string | null | undefined): string {
  if (!description) return 'Без названия';
  const firstLine = description
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find((line) => line.length > 0);
  if (!firstLine) return 'Без названия';
  return firstLine.length > 120 ? `${firstLine.slice(0, 117)}…` : firstLine;
}

function matchEmployeeToUser(
  roster: readonly Employee[],
  userId: string,
  displayName: string | null,
  email: string | null,
): Employee | null {
  const active = roster.filter((emp) => emp.active && emp.monthlySalaryKopecks > 0);
  if (active.length === 0) return null;

  const byId = active.find((emp) => emp.id === userId);
  if (byId) return byId;

  if (displayName) {
    const targetName = normalizeText(displayName);
    const byName = active.find((emp) => normalizeText(emp.name) === targetName);
    if (byName) return byName;
  }

  if (email) {
    const targetEmail = normalizeText(email);
    const localPart = targetEmail.split('@')[0] ?? '';
    const byEmail = active.find((emp) => {
      const n = normalizeText(emp.name);
      return n === targetEmail || (localPart.length > 0 && n === localPart);
    });
    if (byEmail) return byEmail;
  }

  return null;
}

export class ManageTimeTracking {
  private readonly usdToRubRate: number;

  constructor(private readonly deps: ManageTimeTrackingDeps) {
    this.usdToRubRate =
      deps.usdToRubRate !== undefined &&
      Number.isFinite(deps.usdToRubRate) &&
      deps.usdToRubRate > 0
        ? deps.usdToRubRate
        : DEFAULT_USD_TO_RUB_RATE;
  }

  async getActiveTimer(userId: string): Promise<TimeEntry | null> {
    const running = await this.deps.timeEntries.findRunningByUser(userId);
    if (running.length === 0) return null;
    // Самый свежий запущенный таймер пользователя.
    return [...running].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())[0] ?? null;
  }

  async startTimer(
    projectId: string,
    taskId: string,
    userId: string,
    note?: string | null,
  ): Promise<TimeEntry> {
    const { project } = await requireProjectAccess(this.deps, projectId, userId, 'read_project');
    const task = await this.deps.tasks.getById(taskId);
    if (!task || task.projectId !== projectId) throw new TaskNotFoundError(taskId);

    const cleanedNote = validateNote(note);
    const now = this.deps.now();

    // Автоматически останавливаем любой ранее запущенный таймер этого пользователя.
    const running = await this.deps.timeEntries.findRunningByUser(userId);
    for (const prev of running) {
      const elapsed = computeEntryDurationSec(prev, now);
      await this.deps.timeEntries.stopEntry(prev.id, now, elapsed);
    }

    const hourlyRateKopecks = await this.resolveHourlyRateKopecks(project.ownerId, userId);

    return this.deps.timeEntries.create({
      id: this.deps.idGen(),
      projectId,
      taskId,
      userId,
      startedAt: now,
      endedAt: null,
      durationSec: 0,
      note: cleanedNote,
      hourlyRateKopecks,
    });
  }

  async stopTimer(entryId: string, userId: string): Promise<TimeEntry> {
    const entry = await this.deps.timeEntries.getById(entryId);
    if (!entry) throw new TimeEntryNotFoundError();

    const { membership } = await requireProjectAccess(
      this.deps,
      entry.projectId,
      userId,
      'read_project',
    );
    if (entry.userId !== userId && !hasOwnerRights(membership.role)) {
      throw new TimeEntryForbiddenError('Остановить таймер может его автор или владелец проекта');
    }
    if (entry.endedAt !== null) {
      throw new TimeEntryAlreadyStoppedError();
    }

    const now = this.deps.now();
    const durationSec = computeEntryDurationSec(entry, now);
    const stopped = await this.deps.timeEntries.stopEntry(entry.id, now, durationSec);
    if (!stopped) throw new TimeEntryNotFoundError();
    return stopped;
  }

  async logManualTime(
    projectId: string,
    taskId: string,
    userId: string,
    durationSec: number,
    note?: string | null,
  ): Promise<TimeEntry> {
    const { project } = await requireProjectAccess(this.deps, projectId, userId, 'read_project');
    if (!Number.isInteger(durationSec) || durationSec <= 0 || durationSec > MAX_MANUAL_DURATION_SEC) {
      throw new TimeEntryValidationError('Длительность должна быть больше 0 секунд');
    }

    const cleanedNote = validateNote(note);
    const task = await this.deps.tasks.getById(taskId);
    if (!task || task.projectId !== projectId) throw new TaskNotFoundError(taskId);

    const now = this.deps.now();
    const startedAt = new Date(now.getTime() - durationSec * 1000);
    const hourlyRateKopecks = await this.resolveHourlyRateKopecks(project.ownerId, userId);

    return this.deps.timeEntries.create({
      id: this.deps.idGen(),
      projectId,
      taskId,
      userId,
      startedAt,
      endedAt: now,
      durationSec,
      note: cleanedNote,
      hourlyRateKopecks,
    });
  }

  async deleteEntry(entryId: string, userId: string): Promise<void> {
    const entry = await this.deps.timeEntries.getById(entryId);
    if (!entry) throw new TimeEntryNotFoundError();

    const { membership } = await requireProjectAccess(
      this.deps,
      entry.projectId,
      userId,
      'read_project',
    );
    if (entry.userId !== userId && !hasOwnerRights(membership.role)) {
      throw new TimeEntryForbiddenError('Удалить запись может её автор или владелец проекта');
    }

    await this.deps.timeEntries.delete(entryId);
  }

  async getTaskTimeSummary(
    projectId: string,
    taskId: string,
    userId: string,
  ): Promise<TaskTimeSummary> {
    await requireProjectAccess(this.deps, projectId, userId, 'read_project');
    const task = await this.deps.tasks.getById(taskId);
    if (!task || task.projectId !== projectId) throw new TaskNotFoundError(taskId);

    const now = this.deps.now();
    const [entries, aiCost] = await Promise.all([
      this.deps.timeEntries.listByTask(taskId),
      this.deps.aiCosts.sumCostForTask(taskId),
    ]);

    const userIds = [...new Set(entries.map((e) => e.userId))];
    const userMap = new Map(
      (userIds.length > 0 ? await this.deps.users.getManyByIds(userIds) : []).map((u) => [
        u.id,
        u.displayName,
      ]),
    );

    let totalHumanSeconds = 0;
    let totalHumanCostKopecks = 0;
    let activeEntry: TaskTimeEntryView | null = null;

    const views: TaskTimeEntryView[] = entries.map((entry) => {
      const effectiveDurationSec = computeEntryDurationSec(entry, now);
      const costKopecks = computeLaborCostKopecks(effectiveDurationSec, entry.hourlyRateKopecks);
      totalHumanSeconds += effectiveDurationSec;
      totalHumanCostKopecks += costKopecks;
      const view: TaskTimeEntryView = {
        ...entry,
        userDisplayName: userMap.get(entry.userId) ?? 'Участник',
        effectiveDurationSec,
        costKopecks,
      };
      if (entry.endedAt === null && entry.userId === userId && activeEntry === null) {
        activeEntry = view;
      }
      return view;
    });

    const trueCost = computeTaskTrueCost({
      humanCostKopecks: totalHumanCostKopecks,
      aiCostUsd: aiCost.costUsd,
      usdToRubRate: this.usdToRubRate,
    });

    return {
      projectId,
      taskId,
      entries: views,
      activeEntry,
      totalHumanSeconds,
      totalHumanCostKopecks: trueCost.humanCostKopecks,
      aiCostUsd: trueCost.aiCostUsd,
      aiCostKopecks: trueCost.aiCostKopecks,
      aiSessionCount: aiCost.sessionCount,
      totalCostKopecks: trueCost.totalCostKopecks,
      usdToRubRate: trueCost.usdToRubRate,
    };
  }

  async getProjectCostBreakdown(
    projectId: string,
    userId: string,
  ): Promise<ProjectCostBreakdown> {
    const { project, membership } = await requireProjectAccess(
      this.deps,
      projectId,
      userId,
      'read_project_data',
    );
    if (!hasOwnerRights(membership.role) && project.financeVisibility !== 'members') {
      throw new InsufficientProjectRoleError(membership.role, 'manage_finance');
    }

    const now = this.deps.now();
    const [entries, aiRows] = await Promise.all([
      this.deps.timeEntries.listByProject(projectId),
      this.deps.aiCosts.sumCostByTaskForProject(projectId),
    ]);

    const taskBuckets = new Map<
      string,
      {
        humanSeconds: number;
        humanCostKopecks: number;
        aiCostUsd: number;
        unsyncedSeconds: number;
        unsyncedCostKopecks: number;
      }
    >();

    const ensureBucket = (taskId: string) => {
      let bucket = taskBuckets.get(taskId);
      if (!bucket) {
        bucket = {
          humanSeconds: 0,
          humanCostKopecks: 0,
          aiCostUsd: 0,
          unsyncedSeconds: 0,
          unsyncedCostKopecks: 0,
        };
        taskBuckets.set(taskId, bucket);
      }
      return bucket;
    };

    let totalHumanSeconds = 0;
    let totalHumanCostKopecks = 0;
    let unsyncedSeconds = 0;
    let unsyncedEntryCount = 0;
    let unsyncedCostKopecks = 0;

    for (const entry of entries) {
      const durationSec = computeEntryDurationSec(entry, now);
      const costKopecks = computeLaborCostKopecks(durationSec, entry.hourlyRateKopecks);
      totalHumanSeconds += durationSec;
      totalHumanCostKopecks += costKopecks;

      const bucket = ensureBucket(entry.taskId);
      bucket.humanSeconds += durationSec;
      bucket.humanCostKopecks += costKopecks;

      if (entry.endedAt !== null && entry.syncedFinanceEntryId === null) {
        unsyncedSeconds += durationSec;
        unsyncedEntryCount += 1;
        unsyncedCostKopecks += costKopecks;
        bucket.unsyncedSeconds += durationSec;
        bucket.unsyncedCostKopecks += costKopecks;
      }
    }

    let totalAiCostUsdRaw = 0;
    for (const row of aiRows) {
      if (row.costUsd <= 0) continue;
      totalAiCostUsdRaw += row.costUsd;
      const bucket = ensureBucket(row.taskId);
      bucket.aiCostUsd += row.costUsd;
    }

    const allTaskIds = [...taskBuckets.keys()];
    const taskTitleMap = new Map<string, string>();
    if (allTaskIds.length > 0) {
      const foundTasks = await this.deps.tasks.listByIds(allTaskIds);
      for (const task of foundTasks) {
        taskTitleMap.set(task.id, extractTaskTitle(task.description));
      }
    }

    const tasks: ProjectTaskCostBreakdown[] = allTaskIds
      .map((taskId) => {
        const b = taskBuckets.get(taskId)!;
        const trueCost = computeTaskTrueCost({
          humanCostKopecks: b.humanCostKopecks,
          aiCostUsd: b.aiCostUsd,
          usdToRubRate: this.usdToRubRate,
        });
        return {
          taskId,
          taskTitle: taskTitleMap.get(taskId) ?? 'Задача',
          humanSeconds: b.humanSeconds,
          humanCostKopecks: trueCost.humanCostKopecks,
          aiCostUsd: trueCost.aiCostUsd,
          aiCostKopecks: trueCost.aiCostKopecks,
          totalCostKopecks: trueCost.totalCostKopecks,
          unsyncedSeconds: b.unsyncedSeconds,
          unsyncedCostKopecks: b.unsyncedCostKopecks,
        };
      })
      .sort((a, b) => b.totalCostKopecks - a.totalCostKopecks || b.humanSeconds - a.humanSeconds);

    const totalTrueCost = computeTaskTrueCost({
      humanCostKopecks: totalHumanCostKopecks,
      aiCostUsd: totalAiCostUsdRaw,
      usdToRubRate: this.usdToRubRate,
    });

    return {
      projectId,
      totalHumanSeconds,
      totalHumanCostKopecks: totalTrueCost.humanCostKopecks,
      totalAiCostUsd: totalTrueCost.aiCostUsd,
      totalAiCostKopecks: totalTrueCost.aiCostKopecks,
      totalCostKopecks: totalTrueCost.totalCostKopecks,
      unsyncedSeconds,
      unsyncedEntryCount,
      unsyncedCostKopecks,
      usdToRubRate: totalTrueCost.usdToRubRate,
      tasks,
    };
  }

  async syncToFinance(projectId: string, userId: string): Promise<SyncTimeToFinanceResult> {
    // Только владелец / руководитель проекта или системный админ (admin-bypass).
    await requireProjectAccess(this.deps, projectId, userId, 'manage_finance');

    const now = this.deps.now();
    const entries = await this.deps.timeEntries.listByProject(projectId);
    const unsynced = entries.filter(
      (entry) => entry.endedAt !== null && entry.syncedFinanceEntryId === null,
    );

    if (unsynced.length === 0) {
      return {
        syncedEntryCount: 0,
        syncedSeconds: 0,
        amountKopecks: 0,
        financeExpenseId: null,
      };
    }

    let syncedSeconds = 0;
    let amountKopecks = 0;
    for (const entry of unsynced) {
      const sec = computeEntryDurationSec(entry, now);
      syncedSeconds += sec;
      amountKopecks += computeLaborCostKopecks(sec, entry.hourlyRateKopecks);
    }

    const financeExpenseId = this.deps.idGen();
    const entryIds = unsynced.map((entry) => entry.id);

    // Атомарно резервируем записи до создания расхода — при повторном или параллельном вызове
    // проигравший получит marked === 0 и не создаст дубль в project_expenses.
    const marked = await this.deps.timeEntries.markSyncedToFinance(entryIds, financeExpenseId);
    if (marked === 0) {
      return {
        syncedEntryCount: 0,
        syncedSeconds: 0,
        amountKopecks: 0,
        financeExpenseId: null,
      };
    }

    const hours = Math.round((syncedSeconds / 3600) * 100) / 100;
    const description = `Учёт времени: ${hours} ч (${marked} зап.)`;

    await this.deps.finance.createExpense({
      id: financeExpenseId,
      projectId,
      amountKopecks,
      category: 'time_tracking',
      description,
      incurredOn: toDateOnly(now),
      createdBy: userId,
    });

    return {
      syncedEntryCount: marked,
      syncedSeconds,
      amountKopecks,
      financeExpenseId,
    };
  }

  private async resolveHourlyRateKopecks(
    projectOwnerId: string,
    userId: string,
  ): Promise<number | null> {
    const user = await this.deps.users.getById(userId);
    const ownerRoster = await this.deps.employees.listByOwner(projectOwnerId);
    let matched = matchEmployeeToUser(
      ownerRoster,
      userId,
      user?.displayName ?? null,
      user?.email ?? null,
    );
    if (!matched && userId !== projectOwnerId) {
      const selfRoster = await this.deps.employees.listByOwner(userId);
      matched = matchEmployeeToUser(
        selfRoster,
        userId,
        user?.displayName ?? null,
        user?.email ?? null,
      );
    }
    if (!matched) return null;
    const hourly = monthlySalaryToHourlyRateKopecks(matched.monthlySalaryKopecks);
    return hourly > 0 ? hourly : null;
  }
}
