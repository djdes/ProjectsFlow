import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ManageTimeTracking } from './ManageTimeTracking.js';
import type {
  CreateTimeEntryInput,
  LiveSessionCostReader,
  TaskAiCostAggregate,
  TimeEntryRepository,
} from './TimeEntryRepository.js';
import type { TimeEntry } from '../../domain/time-tracking/TimeEntry.js';
import {
  TimeEntryAlreadyStoppedError,
  TimeEntryForbiddenError,
  TimeEntryValidationError,
} from '../../domain/time-tracking/errors.js';
import { InsufficientProjectRoleError, ProjectNotFoundError } from '../../domain/project/errors.js';
import type { Employee, ProjectExpense } from '../../domain/finance/types.js';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectMembership } from '../../domain/project/ProjectMembership.js';
import type { Task } from '../../domain/task/Task.js';
import type { User } from '../../domain/user/User.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { UserRepository } from '../user/UserRepository.js';
import type { EmployeeRepository } from '../finance/EmployeeRepository.js';
import type {
  CreateExpenseInput,
  ProjectFinanceRepository,
} from '../finance/ProjectFinanceRepository.js';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    name: 'Проект',
    icon: null,
    status: 'active',
    gitRepoUrl: null,
    kbRepoFullName: null,
    kbKind: 'none',
    financeVisibility: 'owner',
    dispatcherUserId: null,
    multiTaskWorker: false,
    isInbox: false,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: {
      accentColor: '#2383e2',
      showCover: true,
      showIcon: true,
      showDescription: true,
      showTaskMeta: true,
    },
    appRepoFullName: null,
    siteSlug: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeTask(id: string, projectId = 'proj-1', description = 'Задача 1\nПодробности'): Task {
  return {
    id,
    projectId,
    description,
    status: 'in_progress',
    position: 0,
    assignee: { userId: 'dev-1', displayName: 'Иван Петров', avatarUrl: null },
    createdBy: 'owner-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ralphMode: 'normal',
    runMode: 'quick',
    commitCount: 0,
    attachmentCount: 0,
    commentCount: 0,
    ralphCancelRequestedAt: null,
    ralphCancelRequestedBy: null,
    deadline: null,
    startDate: null,
    parentTaskId: null,
    priority: null,
    taskType: null,
    icon: null,
    cover: null,
    coverPosition: 50,
    statusBeforeDone: null,
    originWorkspaceId: null,
    recurrence: null,
  } as Task;
}

function createHarness(options?: {
  memberships?: ProjectMembership[];
  employees?: Employee[];
  users?: User[];
  aiTaskCosts?: Record<string, { costUsd: number; sessionCount: number }>;
  usdToRubRate?: number;
}) {
  let currentTime = new Date('2026-12-27T10:00:00.000Z');
  let seq = 0;

  const projectMap = new Map<string, Project>([['proj-1', makeProject()]]);
  const taskMap = new Map<string, Task>([
    ['task-1', makeTask('task-1', 'proj-1', '# Сделать таймер\nОписание')],
    ['task-2', makeTask('task-2', 'proj-1', 'Интеграция с финансами')],
  ]);
  const memberships: ProjectMembership[] = options?.memberships ?? [
    { projectId: 'proj-1', userId: 'owner-1', role: 'owner', joinedAt: new Date() },
    { projectId: 'proj-1', userId: 'dev-1', role: 'editor', joinedAt: new Date() },
    { projectId: 'proj-1', userId: 'viewer-1', role: 'viewer', joinedAt: new Date() },
  ];
  const userList: User[] = options?.users ?? [
    {
      id: 'owner-1',
      email: 'owner@example.com',
      displayName: 'Владелец',
      avatarUrl: null,
      locale: null,
      isAdmin: false,
      createdAt: new Date(),
    },
    {
      id: 'dev-1',
      email: 'ivan@example.com',
      displayName: 'Иван Петров',
      avatarUrl: null,
      locale: null,
      isAdmin: false,
      createdAt: new Date(),
    },
    {
      id: 'viewer-1',
      email: 'viewer@example.com',
      displayName: 'Наблюдатель',
      avatarUrl: null,
      locale: null,
      isAdmin: false,
      createdAt: new Date(),
    },
  ];
  const employeeList: Employee[] = options?.employees ?? [
    {
      id: 'emp-1',
      ownerUserId: 'owner-1',
      name: 'Иван Петров',
      // 160 000 RUB/month -> 1 000 RUB/hr = 100 000 kopecks/hr
      monthlySalaryKopecks: 16_000_000,
      active: true,
      createdAt: new Date(),
    },
  ];
  const entries = new Map<string, TimeEntry>();
  const expenses: ProjectExpense[] = [];
  const aiCostsMap = options?.aiTaskCosts ?? {};

  const timeEntriesRepo: TimeEntryRepository = {
    async getById(id) {
      return entries.get(id) ?? null;
    },
    async findRunningByUser(userId) {
      return [...entries.values()].filter((e) => e.userId === userId && e.endedAt === null);
    },
    async listByTask(taskId) {
      return [...entries.values()]
        .filter((e) => e.taskId === taskId)
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    },
    async listByProject(projectId) {
      return [...entries.values()]
        .filter((e) => e.projectId === projectId)
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    },
    async create(input: CreateTimeEntryInput) {
      const entry: TimeEntry = {
        ...input,
        syncedFinanceEntryId: null,
        createdAt: new Date(currentTime),
      };
      entries.set(entry.id, entry);
      return entry;
    },
    async stopEntry(id, endedAt, durationSec) {
      const existing = entries.get(id);
      if (!existing || existing.endedAt !== null) return existing ?? null;
      const updated: TimeEntry = { ...existing, endedAt, durationSec };
      entries.set(id, updated);
      return updated;
    },
    async delete(id) {
      return entries.delete(id);
    },
    async markSyncedToFinance(entryIds, financeEntryId) {
      let marked = 0;
      for (const id of entryIds) {
        const e = entries.get(id);
        if (e && e.endedAt !== null && e.syncedFinanceEntryId === null) {
          entries.set(id, { ...e, syncedFinanceEntryId: financeEntryId });
          marked += 1;
        }
      }
      return marked;
    },
  };

  const aiCosts: LiveSessionCostReader = {
    async sumCostForTask(taskId) {
      return aiCostsMap[taskId] ?? { costUsd: 0, sessionCount: 0 };
    },
    async sumCostByTaskForProject() {
      const rows: TaskAiCostAggregate[] = Object.entries(aiCostsMap).map(([taskId, v]) => ({
        taskId,
        costUsd: v.costUsd,
        sessionCount: v.sessionCount,
      }));
      return rows;
    },
  };

  const financeRepo = {
    async createExpense(input: CreateExpenseInput): Promise<ProjectExpense> {
      const exp: ProjectExpense = { ...input, createdAt: new Date(currentTime) };
      expenses.push(exp);
      return exp;
    },
    async listExpenses() {
      return expenses;
    },
  } as unknown as ProjectFinanceRepository;

  const projectsRepo = {
    async getById(id: string) {
      return projectMap.get(id) ?? null;
    },
  } as unknown as ProjectRepository;

  const membersRepo = {
    async findForProject(projectId: string, userId: string) {
      return memberships.find((m) => m.projectId === projectId && m.userId === userId) ?? null;
    },
  } as unknown as ProjectMemberRepository;

  const tasksRepo = {
    async getById(id: string) {
      return taskMap.get(id) ?? null;
    },
    async listByIds(ids: readonly string[]) {
      return ids.map((id) => taskMap.get(id)).filter((t): t is Task => Boolean(t));
    },
  } as unknown as TaskRepository;

  const usersRepo = {
    async getById(id: string) {
      return userList.find((u) => u.id === id) ?? null;
    },
    async getManyByIds(ids: readonly string[]) {
      return userList.filter((u) => ids.includes(u.id));
    },
  } as unknown as UserRepository;

  const employeesRepo = {
    async listByOwner(ownerUserId: string) {
      return employeeList.filter((e) => e.ownerUserId === ownerUserId);
    },
  } as unknown as EmployeeRepository;

  const service = new ManageTimeTracking({
    projects: projectsRepo,
    members: membersRepo,
    tasks: tasksRepo,
    users: usersRepo,
    employees: employeesRepo,
    finance: financeRepo,
    timeEntries: timeEntriesRepo,
    aiCosts,
    idGen: () => `id-${++seq}`,
    now: () => new Date(currentTime),
    usdToRubRate: options?.usdToRubRate ?? 100,
  });

  return {
    service,
    entries,
    expenses,
    advanceSeconds(sec: number) {
      currentTime = new Date(currentTime.getTime() + sec * 1000);
    },
  };
}

describe('ManageTimeTracking', () => {
  it('starts a timer, snapshots employee hourly rate, and auto-stops prior running timer', async () => {
    const h = createHarness();

    const first = await h.service.startTimer('proj-1', 'task-1', 'dev-1', 'Первая задача');
    assert.equal(first.endedAt, null);
    assert.equal(first.hourlyRateKopecks, 100_000); // 16_000_000 / 160
    assert.equal(first.note, 'Первая задача');

    const active = await h.service.getActiveTimer('dev-1');
    assert.equal(active?.id, first.id);

    // Проходит 30 минут, запускаем таймер на другой задаче -> первый должен автоматически остановиться
    h.advanceSeconds(1800);
    const second = await h.service.startTimer('proj-1', 'task-2', 'dev-1');
    assert.equal(second.endedAt, null);
    assert.equal(second.taskId, 'task-2');

    const stoppedFirst = h.entries.get(first.id)!;
    assert.notEqual(stoppedFirst.endedAt, null);
    assert.equal(stoppedFirst.durationSec, 1800);

    // Останавливаем второй через 10 минут
    h.advanceSeconds(600);
    const stoppedSecond = await h.service.stopTimer(second.id, 'dev-1');
    assert.equal(stoppedSecond.durationSec, 600);
    assert.equal(await h.service.getActiveTimer('dev-1'), null);

    // Повторная остановка -> ошибка 409
    await assert.rejects(() => h.service.stopTimer(second.id, 'dev-1'), TimeEntryAlreadyStoppedError);
  });

  it('logs manual time, validates inputs, and computes task true cost (human + AI)', async () => {
    const h = createHarness({
      aiTaskCosts: { 'task-1': { costUsd: 2.5, sessionCount: 3 } },
      usdToRubRate: 100,
    });

    await assert.rejects(
      () => h.service.logManualTime('proj-1', 'task-1', 'dev-1', 0, 'invalid'),
      TimeEntryValidationError,
    );

    const entry = await h.service.logManualTime('proj-1', 'task-1', 'dev-1', 3600, 'Код-ревью');
    assert.equal(entry.durationSec, 3600);
    assert.equal(entry.hourlyRateKopecks, 100_000);
    assert.equal(entry.note, 'Код-ревью');

    const summary = await h.service.getTaskTimeSummary('proj-1', 'task-1', 'dev-1');
    assert.equal(summary.totalHumanSeconds, 3600);
    assert.equal(summary.totalHumanCostKopecks, 100_000); // 1 000 RUB
    assert.equal(summary.aiCostUsd, 2.5);
    assert.equal(summary.aiCostKopecks, 25_000); // $2.5 * 100 RUB = 250 RUB
    assert.equal(summary.aiSessionCount, 3);
    assert.equal(summary.totalCostKopecks, 125_000); // 1 250 RUB
    assert.equal(summary.entries[0]?.userDisplayName, 'Иван Петров');
  });

  it('enforces deletion permissions (author or project owner only)', async () => {
    const h = createHarness();
    const entry = await h.service.logManualTime('proj-1', 'task-1', 'dev-1', 900, null);

    // Другой не-владелец не может удалить чужую запись
    await assert.rejects(() => h.service.deleteEntry(entry.id, 'viewer-1'), TimeEntryForbiddenError);
    // Чужак получает 404 (не палим проект)
    await assert.rejects(() => h.service.deleteEntry(entry.id, 'outsider'), ProjectNotFoundError);
    // Владелец проекта может удалить
    await h.service.deleteEntry(entry.id, 'owner-1');
    assert.equal(h.entries.has(entry.id), false);
  });

  it('syncs completed unsynced entries to project finance idempotently (owner only)', async () => {
    const h = createHarness({
      aiTaskCosts: { 'task-1': { costUsd: 1.0, sessionCount: 1 } },
      usdToRubRate: 100,
    });

    // 2 завершённые записи по 1 часу (по 1 000 RUB) + 1 активный таймер (не должен выгружаться)
    const e1 = await h.service.logManualTime('proj-1', 'task-1', 'dev-1', 3600, 'Фича');
    const e2 = await h.service.logManualTime('proj-1', 'task-2', 'dev-1', 1800, 'Тесты');
    const active = await h.service.startTimer('proj-1', 'task-1', 'dev-1');
    h.advanceSeconds(600);

    // Не-владелец не может синхронизировать финансы
    await assert.rejects(
      () => h.service.syncToFinance('proj-1', 'dev-1'),
      InsufficientProjectRoleError,
    );

    const before = await h.service.getProjectCostBreakdown('proj-1', 'owner-1');
    assert.equal(before.unsyncedEntryCount, 2);
    assert.equal(before.unsyncedSeconds, 5400);
    assert.equal(before.unsyncedCostKopecks, 150_000); // 1.5 ч * 1000 RUB
    assert.equal(before.totalAiCostKopecks, 10_000); // $1 * 100 RUB

    // Первая синхронизация создаёт ровно 1 расход на 150_000 коп и помечает e1, e2 (но НЕ active)
    const sync1 = await h.service.syncToFinance('proj-1', 'owner-1');
    assert.equal(sync1.syncedEntryCount, 2);
    assert.equal(sync1.syncedSeconds, 5400);
    assert.equal(sync1.amountKopecks, 150_000);
    assert.ok(sync1.financeExpenseId);
    assert.equal(h.expenses.length, 1);
    assert.equal(h.expenses[0]?.amountKopecks, 150_000);
    assert.equal(h.expenses[0]?.category, 'time_tracking');
    assert.equal(h.entries.get(e1.id)?.syncedFinanceEntryId, sync1.financeExpenseId);
    assert.equal(h.entries.get(e2.id)?.syncedFinanceEntryId, sync1.financeExpenseId);
    assert.equal(h.entries.get(active.id)?.syncedFinanceEntryId, null);

    // Повторный вызов полностью идемпотентен — новых расходов нет
    const sync2 = await h.service.syncToFinance('proj-1', 'owner-1');
    assert.equal(sync2.syncedEntryCount, 0);
    assert.equal(sync2.amountKopecks, 0);
    assert.equal(sync2.financeExpenseId, null);
    assert.equal(h.expenses.length, 1);

    const after = await h.service.getProjectCostBreakdown('proj-1', 'owner-1');
    assert.equal(after.unsyncedEntryCount, 0);
    assert.equal(after.unsyncedSeconds, 0);
    assert.equal(after.unsyncedCostKopecks, 0);
  });
});
