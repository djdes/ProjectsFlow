import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import { requireProjectAccess, requireDispatcherAccess } from '../project/projectAccess.js';
import { isTaskHiddenByRules } from '../task/taskAuthorization.js';
import type { ProjectEventBroadcaster } from '../realtime/ProjectEventBroadcaster.js';
import type { LiveRepository, FinishLiveSessionInput } from './LiveRepository.js';
import type { LiveEventPublisher } from './LiveEventPublisher.js';
import type { LiveSession, LiveSessionFinalStatus } from '../../domain/live/LiveSession.js';
import type { LiveEvent, LiveEventInput } from '../../domain/live/LiveEvent.js';
import type { LiveFileDiff, LiveFileChange } from '../../domain/live/LiveFileDiff.js';
import { LiveSessionNotFoundError } from '../../domain/live/errors.js';
import type { RecordUsage } from '../usage/RecordUsage.js';
import { assertDispatcherAllowed, type CheckBudget } from '../usage/CheckBudget.js';
import type { TaskBillingAttributionRepository } from '../usage/TaskBillingAttributionRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { ReportTelegramWorkerResult } from '../telegram/ReportTelegramWorkerResult.js';
import type { GetTaskRunDiffs } from './GetTaskRunDiffs.js';
import type { EvaluateWorkerBudgetGuard } from '../worker-budget/EvaluateWorkerBudgetGuard.js';
import { WorkerBudgetExceededError } from '../../domain/worker-budget/WorkerBudget.js';

export type LiveServiceDeps = {
  readonly repo: LiveRepository;
  // projects/members — для requireProjectAccess / requireDispatcherAccess (тот же приём,
  // что в FileSyncService.accessDeps).
  readonly access: {
    readonly projects: ProjectRepository;
    readonly members: ProjectMemberRepository;
  };
  readonly broadcaster: ProjectEventBroadcaster;
  // Firehose live-событий для открытых SSE-вкладок (task-scoped, не per-user bus).
  readonly liveEventHub: LiveEventPublisher;
  readonly idGen: () => string;
  // Метеринг расхода ИИ: списываем с профиля создателя задачи. Best-effort.
  readonly recordUsage?: RecordUsage;
  // Гейт лимитов: если у создателя free-тариф или исчерпано окно → старт запрещён.
  readonly checkBudget?: CheckBudget;
  // Только legacy-фолбэк биллинга для строк до tasks.created_by; не участвует в назначении.
  readonly legacyAttribution: TaskBillingAttributionRepository;
  readonly tasks: TaskRepository;
  readonly workerResults?: Pick<ReportTelegramWorkerResult, 'request'>;
  readonly runDiffs?: Pick<GetTaskRunDiffs, 'execute'>;
  // Проектные лимиты воркера ($/задача, попытки, дневной бюджет) — опционально.
  readonly budgetGuard?: Pick<EvaluateWorkerBudgetGuard, 'execute'>;
  // TTL retention сессии (lazy-GC по expires_at). default 30 дней.
  readonly sessionTtlSeconds?: number;
};

const DEFAULT_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 дней

export type StartSessionInput = {
  readonly agentName: string;
  readonly attempt?: number;
  readonly model?: string | null;
  readonly headBefore?: string | null;
};

export type FinishSessionDiffInput = {
  readonly path: string;
  readonly change: LiveFileChange;
  readonly additions: number;
  readonly deletions: number;
  readonly unifiedDiff?: string | null;
  readonly isBinary?: boolean;
  readonly truncated?: boolean;
};

export class LiveService {
  constructor(private readonly deps: LiveServiceDeps) {}

  private get accessDeps() {
    return { projects: this.deps.access.projects, members: this.deps.access.members };
  }

  private async authDispatcher(projectId: string, userId: string): Promise<void> {
    await requireDispatcherAccess(this.accessDeps, projectId, userId);
  }

  private async authRead(projectId: string, userId: string): Promise<void> {
    await requireProjectAccess(this.accessDeps, projectId, userId, 'read_project');
  }

  // Лента конкретной задачи: участник проекта, которому задача видна по правилам общего
  // проекта (db/182). false — задачи нет или она скрыта.
  private async canReadTask(projectId: string, userId: string, taskId: string): Promise<boolean> {
    const { project } = await requireProjectAccess(this.accessDeps, projectId, userId, 'read_project');
    // С корзиной: история запусков удалённой задачи остаётся доступной, как и раньше.
    const task = await this.deps.tasks.getByIdIncludingDeleted(taskId);
    if (!task || task.projectId !== projectId) return false;
    return !(await isTaskHiddenByRules(this.accessDeps, project, task, userId));
  }

  private broadcastChanged(
    projectId: string,
    taskId: string,
    sessionId: string,
    status: LiveSession['status'],
    recipientUserIds: readonly string[] = [],
  ): void {
    // Best-effort: ошибка резолва участников не должна валить запрос.
    void this.deps.broadcaster
      .broadcastLiveSessionChanged(projectId, taskId, sessionId, status, recipientUserIds)
      .catch(() => {});
  }

  // ---------- ingest (диспетчер/админ) ----------
  async startSession(
    projectId: string,
    userId: string,
    taskId: string,
    input: StartSessionInput,
  ): Promise<{ sessionId: string; baseSeq: number }> {
    await this.authDispatcher(projectId, userId);
    // Плательщик прогона = создатель задачи (tasks.created_by, db/088). Для старых строк
    // без created_by используем только billing-фолбэк из исторической таблицы. Гейтим ЕГО, а не
    // единого диспетчера. Нет ни того ни другого (старая задача) → billedUserId=null → не
    // гейтим и позже спишем на диспетчера (userId). См. спек 2026-07-01-per-user-dispatcher-limits.
    const task = await this.deps.tasks.getById(taskId);
    const legacyCreator = task?.createdBy
      ? null
      : await this.deps.legacyAttribution.findLegacyCreatorForTask(taskId);
    const billedUserId = task?.createdBy ?? legacyCreator;
    if (billedUserId) {
      await assertDispatcherAllowed(this.deps.checkBudget, billedUserId);
    }
    if (this.deps.budgetGuard) {
      const verdict = await this.deps.budgetGuard.execute(projectId, userId, taskId);
      if (!verdict.allowed) {
        throw new WorkerBudgetExceededError(verdict.reason, verdict.message);
      }
    }
    // Если предыдущий прогон этой же задачи остался незакрытым (например, ранний выход на
    // уточнение или обрыв связи диспетчера), закрываем его при старте новой попытки.
    if (typeof this.deps.repo.listSessions === 'function') {
      const priorSessions = await this.deps.repo.listSessions(taskId);
      for (const prior of priorSessions) {
        if (prior.status !== 'running') continue;
        await this.deps.repo.finishSession(prior.id, {
          status: 'canceled',
          headAfter: null,
          costUsd: null,
          tokensIn: null,
          tokensOut: null,
        });
        this.deps.liveEventHub?.publishEnd?.(prior.id, 'canceled');
        this.broadcastChanged(projectId, taskId, prior.id, 'canceled', [userId]);
      }
    }
    const sessionId = this.deps.idGen();
    const baseSeq = (await this.deps.repo.maxSeqForTask(taskId)) + 1;
    await this.deps.repo.insertSession({
      id: sessionId,
      projectId,
      taskId,
      agentName: input.agentName,
      attempt: input.attempt ?? 1,
      model: input.model ?? null,
      billedUserId,
      headBefore: input.headBefore ?? null,
      baseSeq,
      ttlSeconds: this.deps.sessionTtlSeconds ?? DEFAULT_TTL_SECONDS,
    });
    this.broadcastChanged(projectId, taskId, sessionId, 'running', [userId]);
    return { sessionId, baseSeq };
  }

  async appendEvents(
    projectId: string,
    userId: string,
    taskId: string,
    sessionId: string,
    events: readonly LiveEventInput[],
  ): Promise<{ appended: number }> {
    await this.authDispatcher(projectId, userId);
    const session = await this.deps.repo.getSession(sessionId);
    if (!session || session.taskId !== taskId || session.projectId !== projectId) {
      throw new LiveSessionNotFoundError(sessionId);
    }

    let appended = 0;
    let maxSeq = session.lastSeq;
    const persisted: LiveEvent[] = [];
    for (const ev of events) {
      const ok = await this.deps.repo.appendEvent({
        sessionId,
        taskId,
        projectId,
        event: ev,
      });
      if (ok) {
        appended++;
        if (ev.seq > maxSeq) maxSeq = ev.seq;
        persisted.push({
          seq: ev.seq,
          kind: ev.kind,
          text: ev.text ?? null,
          payload: ev.payload ?? null,
          createdAt: new Date(),
        });
      }
    }

    if (appended > 0) {
      await this.deps.repo.bumpSession(sessionId, maxSeq, session.eventCount + appended);
      // Firehose в открытые вкладки. Только реально записанные (не дубли).
      this.deps.liveEventHub.publish(sessionId, persisted);
    }
    return { appended };
  }

  async finishSession(
    projectId: string,
    userId: string,
    taskId: string,
    sessionId: string,
    input: FinishLiveSessionInput & { fileDiffs?: readonly FinishSessionDiffInput[] },
  ): Promise<{ ok: true }> {
    await this.authDispatcher(projectId, userId);
    const session = await this.deps.repo.getSession(sessionId);
    if (!session || session.taskId !== taskId || session.projectId !== projectId) {
      throw new LiveSessionNotFoundError(sessionId);
    }

    // Финальные git-диффы → события (kind='file_diff') + одно diff_summary. Продолжаем
    // нумерацию seq с курсора сессии.
    let diffs: readonly FinishSessionDiffInput[] = input.fileDiffs ?? [];
    if (this.deps.runDiffs) {
      // Do not substitute a checkout-wide diff when commit verification is unavailable.
      try { diffs = await this.deps.runDiffs.execute(session, userId) ?? diffs; }
      catch {
        diffs = [];
        const event = { seq: session.lastSeq + 1, kind: 'worker_notice',
          text: 'Не удалось проверить итоговые изменения в GitHub. Общие изменения ветки не приписаны этой задаче.' };
        if (await this.deps.repo.appendEvent({ projectId, taskId, sessionId, event })) {
          await this.deps.repo.bumpSession(sessionId, event.seq, session.eventCount + 1);
          this.deps.liveEventHub.publish(sessionId, [{ ...event, payload: null, createdAt: new Date() }]);
        }
      }
    }
    if (diffs.length > 0) {
      let seq = session.lastSeq;
      const persisted: LiveEvent[] = [];
      for (const d of diffs) {
        seq += 1;
        const payload = {
          path: d.path,
          change: d.change,
          additions: d.additions,
          deletions: d.deletions,
          unifiedDiff: d.unifiedDiff ?? null,
          isBinary: d.isBinary ?? false,
          truncated: d.truncated ?? false,
        };
        const ok = await this.deps.repo.appendEvent({
          sessionId,
          taskId,
          projectId,
          event: { seq, kind: 'file_diff', text: null, payload },
        });
        if (ok) {
          persisted.push({ seq, kind: 'file_diff', text: null, payload, createdAt: new Date() });
        }
      }
      seq += 1;
      const summaryPayload = {
        files: diffs.map((d) => ({
          path: d.path,
          change: d.change,
          additions: d.additions,
          deletions: d.deletions,
        })),
      };
      const summaryOk = await this.deps.repo.appendEvent({
        sessionId,
        taskId,
        projectId,
        event: { seq, kind: 'diff_summary', text: null, payload: summaryPayload },
      });
      if (summaryOk) {
        persisted.push({
          seq,
          kind: 'diff_summary',
          text: null,
          payload: summaryPayload,
          createdAt: new Date(),
        });
      }
      await this.deps.repo.bumpSession(sessionId, seq, session.eventCount + persisted.length);
      this.deps.liveEventHub.publish(sessionId, persisted);
    }

    await this.deps.repo.finishSession(sessionId, {
      status: input.status,
      headAfter: input.headAfter,
      costUsd: input.costUsd,
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
    });
    // Метеринг: реальный cost_usd прогона списываем с профиля создателя,
    // зафиксированного на старте сессии. Fallback на диспетчера (userId), если инициатора нет.
    // Best-effort + идемпотентно (UNIQUE source+ref в ledger) — не должно валить завершение.
    void this.deps.recordUsage
      ?.execute({
        source: 'live',
        refId: sessionId,
        dispatcherUserId: session.billedUserId ?? userId,
        projectId,
        model: session.model,
        tokensIn: input.tokensIn,
        tokensOut: input.tokensOut,
        costUsd: input.costUsd,
      })
      .catch(() => {});
    this.deps.liveEventHub.publishEnd(sessionId, input.status);
    this.broadcastChanged(projectId, taskId, sessionId, input.status, [userId]);
    // Fallback when the dispatcher's personal notification request was unavailable.
    if (input.status === 'completed') {
      await this.deps.workerResults?.request(taskId, userId).catch((error: unknown) =>
        console.warn('[live] telegram worker result queue failed', error),
      );
    }
    return { ok: true };
  }

  // ---------- read (участник проекта) ----------
  async listRunningTaskIds(projectId: string, userId: string): Promise<string[]> {
    await this.authRead(projectId, userId);
    const ids = await this.deps.repo.listRunningTaskIds(projectId);
    const members = this.deps.access.members;
    if (ids.length === 0 || !members.filterVisibleTasks) return ids;
    // Общий проект (db/182): только задачи, видимые этому человеку.
    const tasks = await members.filterVisibleTasks(userId, await this.deps.tasks.listByIds(ids));
    const visible = new Set(tasks.map((task) => task.id));
    return ids.filter((id) => visible.has(id));
  }

  async listSessions(projectId: string, userId: string, taskId: string): Promise<LiveSession[]> {
    if (!(await this.canReadTask(projectId, userId, taskId))) return [];
    return this.deps.repo.listSessions(taskId);
  }

  async listEvents(
    projectId: string,
    userId: string,
    taskId: string,
    sessionId: string,
    afterSeq: number,
    limit: number,
  ): Promise<LiveEvent[]> {
    const readable = await this.canReadTask(projectId, userId, taskId);
    const session = readable ? await this.deps.repo.getSession(sessionId) : null;
    if (!session || session.taskId !== taskId || session.projectId !== projectId) {
      throw new LiveSessionNotFoundError(sessionId);
    }
    return this.deps.repo.listEvents(sessionId, afterSeq, limit);
  }

  async listFileDiffs(
    projectId: string,
    userId: string,
    taskId: string,
    sessionId: string,
  ): Promise<LiveFileDiff[]> {
    const readable = await this.canReadTask(projectId, userId, taskId);
    const session = readable ? await this.deps.repo.getSession(sessionId) : null;
    if (!session || session.taskId !== taskId || session.projectId !== projectId) {
      throw new LiveSessionNotFoundError(sessionId);
    }
    return this.deps.repo.listFileDiffs(sessionId);
  }

  // Для SSE-роута: гейт доступа + загрузка сессии (роут сам решает replay/subscribe/410).
  async getSessionForStream(
    projectId: string,
    userId: string,
    taskId: string,
    sessionId: string,
  ): Promise<LiveSession> {
    const readable = await this.canReadTask(projectId, userId, taskId);
    const session = readable ? await this.deps.repo.getSession(sessionId) : null;
    if (!session || session.taskId !== taskId || session.projectId !== projectId) {
      throw new LiveSessionNotFoundError(sessionId);
    }
    return session;
  }

  // Startup: зависшие running → timeout. Best-effort (вызывается без await на старте).
  async sweepStaleRunning(olderThanHours = 24): Promise<number> {
    return this.deps.repo.sweepStaleRunning(olderThanHours);
  }

  // Хелпер для SSE-роута: финальные статусы.
  static isFinalStatus(status: LiveSession['status']): status is LiveSessionFinalStatus {
    return status !== 'running';
  }
}
