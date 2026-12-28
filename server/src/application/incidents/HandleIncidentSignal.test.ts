import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HandleIncidentSignal } from './HandleIncidentSignal.js';
import { ManageIncidentPolicy } from './ManageIncidentPolicy.js';
import { EvaluateAlerts } from '../monitoring/EvaluateAlerts.js';
import { AppErrorReports } from '../app-errors/AppErrorReports.js';
import type {
  IncidentPolicyRepository,
  SaveIncidentPolicyInput,
  UpsertIncidentLinkInput,
} from './IncidentPolicyRepository.js';
import type {
  IncidentPolicy,
  IncidentSourceKind,
  IncidentTaskLink,
} from '../../domain/incidents/IncidentPolicy.js';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { CreateTaskInput, TaskRepository } from '../task/TaskRepository.js';
import type { CreateTaskCommentInput, TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import { InsufficientProjectRoleError } from '../../domain/project/errors.js';
import { DEFAULT_PUBLIC_APPEARANCE } from '../../domain/project/Project.js';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'proj-1',
    workspaceId: 'ws-1',
    ownerId: 'owner-1',
    name: 'OrdersFlow',
    icon: null,
    status: 'active',
    gitRepoUrl: 'https://github.com/djdes/OrdersFlow.git',
    kbRepoFullName: null,
    kbKind: 'none',
    financeVisibility: 'owner',
    dispatcherUserId: null,
    multiTaskWorker: false,
    isInbox: false,
    description: null,
    coverUrl: null,
    coverPosition: 50,
    aliases: ['orders-app'],
    shortDescription: null,
    groupFullRunDefault: false,
    publicSlug: null,
    isPublic: false,
    publicIndexing: false,
    publicAppearance: DEFAULT_PUBLIC_APPEARANCE,
    appRepoFullName: null,
    siteSlug: 'ordersflow',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function createHarness(opts?: {
  policy?: IncidentPolicy | null;
  workerEnabled?: boolean;
  projects?: Project[];
}) {
  const policies = new Map<string, IncidentPolicy>();
  if (opts?.policy) policies.set(opts.policy.projectId, opts.policy);

  const links = new Map<string, IncidentTaskLink>();
  const linkKey = (projectId: string, sourceKind: IncidentSourceKind, fingerprint: string) =>
    `${projectId}|${sourceKind}|${fingerprint}`;

  const tasks = new Map<string, Task>();
  const createdTaskInputs: CreateTaskInput[] = [];
  const comments: TaskComment[] = [];
  const createdCommentInputs: CreateTaskCommentInput[] = [];
  const projectsList = opts?.projects ?? [makeProject()];
  const projectsById = new Map(projectsList.map((p) => [p.id, p]));

  let seq = 0;
  let currentNow = new Date('2026-12-27T12:00:00Z');

  const incidents: IncidentPolicyRepository = {
    async getPolicy(projectId) {
      return policies.get(projectId) ?? null;
    },
    async savePolicy(input: SaveIncidentPolicyInput) {
      const saved: IncidentPolicy = { ...input, updatedAt: currentNow };
      policies.set(input.projectId, saved);
      return saved;
    },
    async listEnabledPolicies() {
      return [...policies.values()].filter((p) => p.enabled);
    },
    async findLink(projectId, sourceKind, fingerprint) {
      return links.get(linkKey(projectId, sourceKind, fingerprint)) ?? null;
    },
    async upsertLink(input: UpsertIncidentLinkInput) {
      const link: IncidentTaskLink = { ...input };
      links.set(linkKey(input.projectId, input.sourceKind, input.fingerprint), link);
      return link;
    },
    async incrementLinkOccurrence(linkId, lastSeenAt) {
      for (const [k, v] of links.entries()) {
        if (v.id === linkId) {
          const next: IncidentTaskLink = {
            ...v,
            occurrenceCount: v.occurrenceCount + 1,
            lastSeenAt,
          };
          links.set(k, next);
          return next;
        }
      }
      return null;
    },
    async listLinksByProject(projectId, limit = 50) {
      return [...links.values()]
        .filter((l) => l.projectId === projectId)
        .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
        .slice(0, limit);
    },
    async listLinksByProjects(projectIds) {
      const set = new Set(projectIds);
      return [...links.values()].filter((l) => set.has(l.projectId));
    },
  };

  const projectRepo = {
    async getById(id: string) {
      return projectsById.get(id) ?? null;
    },
  } as unknown as ProjectRepository;

  const taskRepo = {
    async getById(id: string) {
      return tasks.get(id) ?? null;
    },
    async listByIds(ids: readonly string[]) {
      return ids.map((id) => tasks.get(id)).filter((t): t is Task => Boolean(t));
    },
    async getPositionBounds(projectId: string, status: TaskStatus) {
      const matching = [...tasks.values()].filter(
        (t) => t.projectId === projectId && t.status === status,
      );
      if (matching.length === 0) return null;
      const positions = matching.map((t) => t.position);
      return { min: Math.min(...positions), max: Math.max(...positions) };
    },
    async create(input: CreateTaskInput) {
      createdTaskInputs.push(input);
      const task: Task = {
        id: input.id,
        projectId: input.projectId,
        createdBy: input.createdBy,
        assignee: {
          userId: input.assigneeUserId,
          displayName: 'Owner',
          email: 'owner@example.com',
          avatarUrl: null,
        },
        description: input.description,
        icon: null,
        cover: null,
        coverPosition: 50,
        status: input.status,
        statusBeforeDone: null,
        position: input.position,
        ralphMode: 'normal',
        runMode: 'quick',
        ralphCancelRequestedAt: null,
        ralphCancelRequestedBy: null,
        ralphCancelRequestedByDisplayName: null,
        deadline: null,
        startDate: null,
        parentTaskId: null,
        priority: input.priority ?? null,
        taskType: input.taskType ?? null,
        createdAt: currentNow,
        updatedAt: currentNow,
      };
      tasks.set(task.id, task);
      return task;
    },
  } as unknown as TaskRepository;

  const commentRepo = {
    async create(input: CreateTaskCommentInput) {
      createdCommentInputs.push(input);
      const comment: TaskComment = {
        id: input.id,
        taskId: input.taskId,
        ownerUserId: input.ownerUserId,
        authorDisplayName: 'IncidentMonitor',
        authorAvatarUrl: null,
        body: input.body,
        actorKind: input.actorKind ?? 'agent',
        agentName: input.agentName ?? null,
        notifyMode: input.notifyMode ?? 'none',
        replyToCommentId: null,
        quotedText: null,
        createdAt: currentNow,
        updatedAt: currentNow,
      };
      comments.push(comment);
      return comment;
    },
  } as unknown as TaskCommentRepository;

  const workerEnabled = opts?.workerEnabled ?? true;

  const handler = new HandleIncidentSignal({
    incidents,
    projects: projectRepo,
    tasks: taskRepo,
    comments: commentRepo,
    workerPolicy: {
      async isEnabledForProject() {
        return workerEnabled;
      },
    },
    idGen: () => `id-${++seq}`,
    now: () => currentNow,
  });

  return {
    handler,
    incidents,
    projectRepo,
    taskRepo,
    tasks,
    createdTaskInputs,
    comments,
    createdCommentInputs,
    setNow(d: Date) {
      currentNow = d;
    },
    setTaskStatus(taskId: string, status: TaskStatus) {
      const existing = tasks.get(taskId);
      if (existing) tasks.set(taskId, { ...existing, status });
    },
  };
}

const baseAlert = {
  projectId: 'proj-1',
  serverId: 'srv-1',
  serverName: 'prod-eu-1',
  alertId: 'alert-1',
  ruleKind: 'process_down' as const,
  dedupKey: 'api-worker',
  severity: 'critical' as const,
  message: 'Процесс api-worker упал (errored)',
  details: { pm2Status: 'errored', restarts: 12 },
  occurredAt: new Date('2026-12-27T12:00:00Z'),
};

test('creates priority-1 bug task in backlog on first critical alert when autoAssignWorker is off', async () => {
  const h = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: false,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: new Date('2026-12-27T11:00:00Z'),
    },
  });

  const res = await h.handler.handleMonitoringAlert(baseAlert);
  assert.equal(res.action, 'created');
  assert.equal(res.status, 'backlog');
  assert.equal(res.occurrenceCount, 1);

  assert.equal(h.createdTaskInputs.length, 1);
  const created = h.createdTaskInputs[0]!;
  assert.equal(created.priority, 1);
  assert.equal(created.taskType, 'bug');
  assert.equal(created.status, 'backlog');
  assert.match(created.description, /\[Инцидент\] prod-eu-1/);
  assert.match(created.description, /"pm2Status": "errored"/);
  assert.match(created.description, /Инструкции для AI-воркера/);

  const storedLinks = await h.incidents.listLinksByProject('proj-1');
  assert.equal(storedLinks.length, 1);
  assert.equal(storedLinks[0]!.taskId, res.taskId);
  assert.equal(storedLinks[0]!.occurrenceCount, 1);
});

test('ignores alert when policy is disabled or below minAlertSeverity', async () => {
  const disabled = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: false,
      autoAssignWorker: true,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'warning',
      updatedAt: null,
    },
  });
  const r1 = await disabled.handler.handleMonitoringAlert(baseAlert);
  assert.equal(r1.action, 'ignored');
  assert.equal(disabled.createdTaskInputs.length, 0);

  const critOnly = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: false,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: null,
    },
  });
  const r2 = await critOnly.handler.handleMonitoringAlert({ ...baseAlert, severity: 'warning' });
  assert.equal(r2.action, 'ignored');
  assert.equal(critOnly.createdTaskInputs.length, 0);
});

test('deduplicates repeated alert onto same open task and appends recurrence comment', async () => {
  const h = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: false,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: null,
    },
  });

  const first = await h.handler.handleMonitoringAlert(baseAlert);
  assert.equal(first.action, 'created');

  h.setNow(new Date('2026-12-27T12:10:00Z'));
  const second = await h.handler.handleMonitoringAlert({
    ...baseAlert,
    alertId: 'alert-2',
    occurredAt: new Date('2026-12-27T12:10:00Z'),
  });
  assert.equal(second.action, 'deduplicated');
  assert.equal(second.taskId, first.taskId);
  assert.equal(second.occurrenceCount, 2);

  assert.equal(h.createdTaskInputs.length, 1);
  assert.equal(h.createdCommentInputs.length, 1);
  assert.equal(h.createdCommentInputs[0]!.taskId, first.taskId);
  assert.match(h.createdCommentInputs[0]!.body, /#2/);
});

test('opens a fresh task when previous linked task is done', async () => {
  const h = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: false,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: null,
    },
  });

  const first = await h.handler.handleMonitoringAlert(baseAlert);
  assert.equal(first.action, 'created');
  h.setTaskStatus(first.taskId, 'done');

  h.setNow(new Date('2026-12-27T13:00:00Z'));
  const second = await h.handler.handleMonitoringAlert({
    ...baseAlert,
    alertId: 'alert-3',
    occurredAt: new Date('2026-12-27T13:00:00Z'),
  });
  assert.equal(second.action, 'created');
  assert.notEqual(second.taskId, first.taskId);
  assert.equal(second.occurrenceCount, 1);
  assert.equal(h.createdTaskInputs.length, 2);
  assert.equal(h.createdCommentInputs.length, 0);

  const links = await h.incidents.listLinksByProject('proj-1');
  assert.equal(links.length, 1);
  assert.equal(links[0]!.taskId, second.taskId);
  assert.equal(links[0]!.occurrenceCount, 1);
});

test('respects autoAssignWorker and workerPolicy (todo when allowed, backlog when disabled)', async () => {
  const allowed = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: true,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: null,
    },
    workerEnabled: true,
  });
  const rAllowed = await allowed.handler.handleMonitoringAlert(baseAlert);
  assert.equal(rAllowed.action, 'created');
  assert.equal(rAllowed.status, 'todo');

  const blockedByWorkspace = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: true,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: null,
    },
    workerEnabled: false,
  });
  const rBlocked = await blockedByWorkspace.handler.handleMonitoringAlert(baseAlert);
  assert.equal(rBlocked.action, 'created');
  assert.equal(rBlocked.status, 'backlog');
});

test('app error spike respects threshold, matches project alias, and deduplicates onto open task', async () => {
  const h = createHarness({
    policy: {
      projectId: 'proj-1',
      enabled: true,
      autoAssignWorker: true,
      errorSpikeThreshold: 5,
      errorSpikeWindowMinutes: 15,
      minAlertSeverity: 'critical',
      updatedAt: null,
    },
    workerEnabled: true,
  });

  const report = {
    program: 'orders-app',
    version: '2.4.1',
    machine: 'CASHIER-02',
    userName: 'anna',
    level: 'error',
    caption: 'NullReferenceException при печати чека',
    details: 'at ReceiptPrinter.Print(Receipt r) line 42',
    logTail: '[ERROR] Receipt is null',
    occurredAt: new Date('2026-12-27T12:00:00Z'),
  };

  // Below threshold (4 < 5): ignored.
  const below = await h.handler.handleAppErrorReport(report, async () => 4);
  assert.equal(below.length, 1);
  assert.equal(below[0]!.action, 'ignored');
  assert.equal(h.createdTaskInputs.length, 0);

  // Reaches threshold (5 >= 5): creates task in todo with stack trace and log tail.
  const hit = await h.handler.handleAppErrorReport(report, async () => 5);
  assert.equal(hit.length, 1);
  assert.equal(hit[0]!.action, 'created');
  assert.equal(hit[0]!.status, 'todo');
  assert.equal(h.createdTaskInputs.length, 1);
  assert.match(h.createdTaskInputs[0]!.description, /ReceiptPrinter\.Print/);
  assert.match(h.createdTaskInputs[0]!.description, /\[ERROR\] Receipt is null/);

  // Another spike while open: deduplicates with recurrence comment.
  h.setNow(new Date('2026-12-27T12:05:00Z'));
  const repeat = await h.handler.handleAppErrorReport(report, async () => 8);
  assert.equal(repeat.length, 1);
  assert.equal(repeat[0]!.action, 'deduplicated');
  assert.equal(repeat[0]!.occurrenceCount, 2);
  assert.equal(h.createdTaskInputs.length, 1);
  assert.equal(h.createdCommentInputs.length, 1);
});

test('ManageIncidentPolicy enforces read_project for reading and update_project for saving', async () => {
  const h = createHarness();
  const memberRoles = new Map<string, 'viewer' | 'editor'>([
    ['viewer-1', 'viewer'],
    ['editor-1', 'editor'],
  ]);
  const members = {
    async findForProject(projectId: string, userId: string) {
      const role = memberRoles.get(userId);
      if (!role) return null;
      return { projectId, userId, role, joinedAt: new Date() };
    },
  } as unknown as ProjectMemberRepository;

  const manage = new ManageIncidentPolicy({
    projects: h.projectRepo,
    members,
    incidents: h.incidents,
    tasks: h.taskRepo,
  });

  // Viewer can read default policy and links.
  const def = await manage.getPolicy('proj-1', 'viewer-1');
  assert.equal(def.enabled, false);
  assert.equal(def.minAlertSeverity, 'critical');
  assert.deepEqual(await manage.listLinks('proj-1', 'viewer-1'), []);

  // Viewer cannot save policy.
  await assert.rejects(
    () =>
      manage.savePolicy('proj-1', 'viewer-1', {
        enabled: true,
        autoAssignWorker: false,
        errorSpikeThreshold: 5,
        errorSpikeWindowMinutes: 15,
        minAlertSeverity: 'critical',
      }),
    InsufficientProjectRoleError,
  );

  // Editor can save policy.
  const saved = await manage.savePolicy('proj-1', 'editor-1', {
    enabled: true,
    autoAssignWorker: true,
    errorSpikeThreshold: 10,
    errorSpikeWindowMinutes: 30,
    minAlertSeverity: 'warning',
  });
  assert.equal(saved.enabled, true);
  assert.equal(saved.autoAssignWorker, true);
  assert.equal(saved.errorSpikeThreshold, 10);
  assert.equal(saved.errorSpikeWindowMinutes, 30);
  assert.equal(saved.minAlertSeverity, 'warning');
});

test('EvaluateAlerts and AppErrorReports hooks are best-effort and non-blocking on error', async () => {
  const fired: string[] = [];
  const alerts: import('../../domain/monitoring/Alert.js').ServerAlert[] = [];
  const evaluator = new EvaluateAlerts({
    alerts: {
      async insert(a) {
        alerts.push(a);
      },
      async listActiveByServer() {
        return [];
      },
      async touchLastSeen() {},
      async markNotified() {},
      async resolve() {},
      async listByProject() {
        return [];
      },
      async listActiveByProject() {
        return [];
      },
    } as never,
    servers: {} as never,
    snapshots: {} as never,
    projects: {
      async getById() {
        return makeProject();
      },
    } as never,
    notifier: {
      async notify() {},
    },
    idGen: () => 'alert-hook-1',
    now: () => new Date('2026-12-27T12:00:00Z'),
    onAlertFired: async ({ alert }) => {
      fired.push(alert.id);
      throw new Error('incident hook boom');
    },
  });

  await evaluator.evaluateForSnapshot(
    {
      id: 'srv-1',
      projectId: 'proj-1',
      name: 'prod-1',
      kind: 'remote',
      enabled: true,
      mutedUntil: null,
      lastSnapshotAt: null,
    } as never,
    {
      id: 'snap-1',
      serverId: 'srv-1',
      projectId: 'proj-1',
      status: 'down',
      reachable: false,
      metrics: null,
      collectedAt: new Date('2026-12-27T12:00:00Z'),
    } as never,
    null,
  );
  assert.deepEqual(fired, ['alert-hook-1']);
  assert.equal(alerts.length, 1);

  const ingested: string[] = [];
  const reports = new AppErrorReports({
    repo: {
      async insert() {
        return true;
      },
      async search() {
        return [];
      },
      async purgeOlderThan() {},
    },
    idGen: () => 'err-1',
    now: () => new Date('2026-12-27T12:00:00Z'),
    onErrorIngested: async (r) => {
      ingested.push(r.id);
      throw new Error('error hook boom');
    },
  });

  await reports.ingest({
    reportId: 'rep-12345678',
    program: 'OrdersFlow',
    level: 'error',
    caption: 'Unhandled crash',
  });
  assert.deepEqual(ingested, ['err-1']);
});
