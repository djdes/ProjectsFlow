import {
  appErrorFingerprint,
  buildIncidentRecurrenceComment,
  buildIncidentTaskMarkdown,
  defaultIncidentPolicy,
  matchesProjectProgram,
  monitoringAlertFingerprint,
  shouldOpenAlertIncident,
  shouldOpenErrorSpikeIncident,
  type AppErrorIncidentSignal,
  type IncidentPolicy,
  type IncidentSignal,
  type IncidentSourceKind,
  type MonitoringAlertIncidentSignal,
} from '../../domain/incidents/IncidentPolicy.js';
import type { Task, TaskStatus } from '../../domain/task/Task.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { WorkerPolicy } from '../workspace/WorkerPolicy.js';
import type { IncidentPolicyRepository } from './IncidentPolicyRepository.js';

const POSITION_STEP = 1024;

type Deps = {
  readonly incidents: IncidentPolicyRepository;
  readonly projects: ProjectRepository;
  readonly tasks: TaskRepository;
  readonly comments: TaskCommentRepository;
  readonly workerPolicy?: Pick<WorkerPolicy, 'isEnabledForProject'>;
  readonly idGen: () => string;
  readonly now: () => Date;
  readonly onTaskCreated?: (task: Task) => Promise<void>;
  readonly onCommentCreated?: (projectId: string, taskId: string) => Promise<void>;
};

export type HandleIncidentResult =
  | { readonly action: 'ignored'; readonly reason: string }
  | {
      readonly action: 'deduplicated';
      readonly taskId: string;
      readonly linkId: string;
      readonly occurrenceCount: number;
    }
  | {
      readonly action: 'created';
      readonly taskId: string;
      readonly status: TaskStatus;
      readonly linkId: string;
      readonly occurrenceCount: number;
    };

export type AppErrorReportForIncident = {
  readonly program: string;
  readonly version: string | null;
  readonly machine: string | null;
  readonly userName: string | null;
  readonly level: string;
  readonly caption: string;
  readonly details: string | null;
  readonly logTail: string | null;
  readonly occurredAt: Date;
};

export class HandleIncidentSignal {
  constructor(private readonly deps: Deps) {}

  async handleMonitoringAlert(
    signal: Omit<MonitoringAlertIncidentSignal, 'kind'>,
  ): Promise<HandleIncidentResult> {
    const policy =
      (await this.deps.incidents.getPolicy(signal.projectId)) ??
      defaultIncidentPolicy(signal.projectId);
    if (!shouldOpenAlertIncident(policy, signal.severity)) {
      return { action: 'ignored', reason: 'policy_disabled_or_below_severity' };
    }
    const fingerprint = monitoringAlertFingerprint({
      serverId: signal.serverId,
      ruleKind: signal.ruleKind,
      dedupKey: signal.dedupKey,
    });
    return this.processSignal(policy, 'monitoring_alert', fingerprint, {
      kind: 'monitoring_alert',
      ...signal,
    });
  }

  async handleAppError(
    signal: Omit<AppErrorIncidentSignal, 'kind'>,
  ): Promise<HandleIncidentResult> {
    const policy =
      (await this.deps.incidents.getPolicy(signal.projectId)) ??
      defaultIncidentPolicy(signal.projectId);
    if (!shouldOpenErrorSpikeIncident(policy, signal.recentCount)) {
      return { action: 'ignored', reason: 'policy_disabled_or_below_threshold' };
    }
    const fingerprint = appErrorFingerprint({
      program: signal.program,
      caption: signal.caption,
    });
    return this.processSignal(policy, 'app_error', fingerprint, {
      kind: 'app_error',
      ...signal,
    });
  }

  // Matches an ingested error-kit report against all projects with enabled incident policies.
  async handleAppErrorReport(
    report: AppErrorReportForIncident,
    countRecent: (query: { program: string; caption: string; since: Date }) => Promise<number>,
  ): Promise<HandleIncidentResult[]> {
    const enabledPolicies = await this.deps.incidents.listEnabledPolicies();
    if (enabledPolicies.length === 0) return [];
    const results: HandleIncidentResult[] = [];
    const now = this.deps.now();
    for (const policy of enabledPolicies) {
      const project = await this.deps.projects.getById(policy.projectId);
      if (!project || !matchesProjectProgram(project, report.program)) continue;
      const since = new Date(now.getTime() - policy.errorSpikeWindowMinutes * 60_000);
      const recentCount = await countRecent({
        program: report.program,
        caption: report.caption,
        since,
      });
      if (!shouldOpenErrorSpikeIncident(policy, recentCount)) {
        results.push({ action: 'ignored', reason: 'below_threshold' });
        continue;
      }
      const fingerprint = appErrorFingerprint({
        program: report.program,
        caption: report.caption,
      });
      const res = await this.processSignal(policy, 'app_error', fingerprint, {
        kind: 'app_error',
        projectId: project.id,
        program: report.program,
        version: report.version,
        machine: report.machine,
        userName: report.userName,
        level: report.level,
        caption: report.caption,
        details: report.details,
        logTail: report.logTail,
        recentCount,
        windowMinutes: policy.errorSpikeWindowMinutes,
        occurredAt: report.occurredAt,
      });
      results.push(res);
    }
    return results;
  }

  private async processSignal(
    policy: IncidentPolicy,
    sourceKind: IncidentSourceKind,
    fingerprint: string,
    signal: IncidentSignal,
  ): Promise<HandleIncidentResult> {
    const now = this.deps.now();
    const existingLink = await this.deps.incidents.findLink(
      policy.projectId,
      sourceKind,
      fingerprint,
    );

    if (existingLink) {
      const existingTask = await this.deps.tasks.getById(existingLink.taskId);
      if (existingTask && existingTask.status !== 'done') {
        const updated = await this.deps.incidents.incrementLinkOccurrence(existingLink.id, now);
        const occurrenceCount = updated?.occurrenceCount ?? existingLink.occurrenceCount + 1;
        const ownerUserId = existingTask.assignee.userId || existingTask.createdBy;
        if (ownerUserId) {
          await this.deps.comments.create({
            id: this.deps.idGen(),
            taskId: existingTask.id,
            ownerUserId,
            actorKind: 'agent',
            agentName: 'IncidentMonitor',
            notifyMode: 'none',
            body: buildIncidentRecurrenceComment(signal, occurrenceCount),
          });
          if (this.deps.onCommentCreated) {
            try {
              await this.deps.onCommentCreated(existingTask.projectId, existingTask.id);
            } catch {
              // best-effort realtime broadcast
            }
          }
        }
        return {
          action: 'deduplicated',
          taskId: existingTask.id,
          linkId: existingLink.id,
          occurrenceCount,
        };
      }
    }

    const project = await this.deps.projects.getById(policy.projectId);
    if (!project) return { action: 'ignored', reason: 'project_not_found' };

    const workerAllowed = policy.autoAssignWorker
      ? this.deps.workerPolicy
        ? await this.deps.workerPolicy.isEnabledForProject(project.id)
        : true
      : false;
    const status: TaskStatus = workerAllowed ? 'todo' : 'backlog';
    const bounds = await this.deps.tasks.getPositionBounds(project.id, status);
    const position = bounds ? bounds.min - POSITION_STEP : POSITION_STEP;

    const task = await this.deps.tasks.create({
      id: this.deps.idGen(),
      projectId: project.id,
      createdBy: project.ownerId,
      actorUserId: project.ownerId,
      assigneeUserId: project.ownerId,
      description: buildIncidentTaskMarkdown(signal),
      status,
      position,
      priority: 1,
      taskType: 'bug',
    });

    const link = await this.deps.incidents.upsertLink({
      id: existingLink?.id ?? this.deps.idGen(),
      projectId: project.id,
      sourceKind,
      fingerprint,
      taskId: task.id,
      occurrenceCount: 1,
      lastSeenAt: now,
      createdAt: now,
    });

    if (this.deps.onTaskCreated) {
      try {
        await this.deps.onTaskCreated(task);
      } catch {
        // best-effort realtime broadcast
      }
    }

    return {
      action: 'created',
      taskId: task.id,
      status,
      linkId: link.id,
      occurrenceCount: 1,
    };
  }
}
