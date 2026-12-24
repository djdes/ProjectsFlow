// Commit-sync, local-collect и фоновые задания автоматизации.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { ClaimCommitSyncJob } from '../application/commit-sync/ClaimCommitSyncJob.js';
import { CommitSyncBatchProgress } from '../application/commit-sync/CommitSyncBatchProgress.js';
import { CommitSyncJobCleanup } from '../application/commit-sync/CommitSyncJobCleanup.js';
import { CommitSyncPolicy } from '../application/commit-sync/CommitSyncPolicy.js';
import { CompleteCommitSyncJob } from '../application/commit-sync/CompleteCommitSyncJob.js';
import { CreateEmailActionToken } from '../application/email-action/CreateEmailActionToken.js';
import { DrizzleCommitSyncBatchProgressRepository } from '../infrastructure/repositories/DrizzleCommitSyncBatchProgressRepository.js';
import { DrizzleCommitSyncJobRepository } from '../infrastructure/repositories/DrizzleCommitSyncJobRepository.js';
import { DrizzleEmailActionTokenRepository } from '../infrastructure/repositories/DrizzleEmailActionTokenRepository.js';
import { DrizzleTelegramDigestActionDeliveryRepository } from '../infrastructure/repositories/DrizzleTelegramDigestActionDeliveryRepository.js';
import { EnqueueCommitSyncJob } from '../application/commit-sync/EnqueueCommitSyncJob.js';
import { FlushCommitSyncBatch } from '../application/commit-sync/FlushCommitSyncBatch.js';
import { LinkCommit } from '../application/task/LinkCommit.js';
import { ListPendingCommitSyncJobs } from '../application/commit-sync/ListPendingCommitSyncJobs.js';
import { ListProjectCommits } from '../application/github/ListProjectCommits.js';
import { ManageAppBackendData } from '../application/app-backend/ManageAppBackendData.js';
import { ManageAppDashboardSettings } from '../application/app-backend/AppDashboardSettings.js';
import { MonitoringKbSnapshotWriter } from '../application/monitoring/MonitoringKbSnapshotWriter.js';
import { PrepareCommitReviewResult } from '../application/commit-sync/PrepareCommitReviewResult.js';
import { RequestPasswordReset } from '../application/auth/RequestPasswordReset.js';
import { RunCommitSyncJobWithLlm } from '../application/commit-sync/RunCommitSyncJobWithLlm.js';
import { SendWorkspaceCommitReview } from '../application/commit-sync/SendWorkspaceCommitReview.js';
import { WriteKbDocument } from '../application/kb/WriteKbDocument.js';
import { isSystemAdmin } from '../application/project/projectAccess.js';
import { commitSyncServerQueue } from '../application/commit-sync/commitSyncServerQueue.js';
import { db } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { sessionTtlMs } from '../presentation/config.js';
import { createDefaultWorkspace, now, passwordHasher, passwordResetTokenRepo, projectMemberRepo, projectRepo, sessionRepo, userRepo, workspaceRepo } from './core.js';
import { appBaseUrl, automationRepo, checkBudget, emailSender, gitTokenDelegationRepo, githubApi, githubTokenRepo, kbStore, llmQueueAdapters, llmServerPolicy, llmTextGenerator, recordUsage, taskApprovalService, taskCommitRepo, taskRepo, taskVersionRecorder, telegramClient, telegramMessageTaskRepo, userActivityRepo, workspaceAssigneeDigestRepo } from './taskServices.js';
import { createCloseProposals } from './telegramComposer.js';
import { appAdminAuditRepo, appBackendRepo, appDashboardSettingsRepo, appDatabaseStore } from './sitesAndApps.js';
import { collectLocalSnapshot, evaluateAlerts, monitoringAlertRepo, serverRepo, snapshotRepo } from './monitoring.js';

// Ежедневная commit-sync (db/072): планировщик ставит job, диспетчер матчит коммиты с
// задачами, сервер двигает статусы по порогу. Зеркало monitoring_analysis_jobs.
export const commitSyncJobRepo = new DrizzleCommitSyncJobRepository(db);
// Shared one-click action infrastructure is created before commit-sync so the
// 17:00 consolidated review can embed task actions directly in its rich table.
export const emailActionTokenRepo = new DrizzleEmailActionTokenRepository(db);
export const telegramDigestActionDeliveryRepo =
  new DrizzleTelegramDigestActionDeliveryRepository(db);
export const createEmailActionToken = new CreateEmailActionToken({
  tokens: emailActionTokenRepo,
  idGen: idGenerator,
  now,
  ttlMs: 7 * 24 * 60 * 60 * 1000,
});
export const manageAppBackendData = new ManageAppBackendData({
  appBackends: appBackendRepo,
  appDb: appDatabaseStore,
  adminAudit: appAdminAuditRepo,
  projects: projectRepo,
  members: projectMemberRepo,
});
export const manageAppDashboardSettings = new ManageAppDashboardSettings({
  projects: projectRepo,
  members: projectMemberRepo,
  settings: appDashboardSettingsRepo,
  // Срез 4: security-скан читает схему приложения и durable-аудит (db/136), чтобы находить
  // публичные таблицы с чувствительными колонками и недавнее снятие флага sensitive.
  appBackends: appBackendRepo,
  adminAudit: appAdminAuditRepo,
});
export const enqueueCommitSyncJob = new EnqueueCommitSyncJob({
  projects: projectRepo,
  workspaces: workspaceRepo,
  commitSyncPolicy: new CommitSyncPolicy({ projects: projectRepo, workspaces: workspaceRepo }),
  automation: automationRepo,
  tasks: taskRepo,
  listProjectCommits: new ListProjectCommits({
    projects: projectRepo,
    members: projectMemberRepo,
    tokens: githubTokenRepo,
    api: githubApi,
  }),
  commitSyncJobs: commitSyncJobRepo,
  tokens: githubTokenRepo,
});
export const listPendingCommitSyncJobs = new ListPendingCommitSyncJobs({
  commitSyncJobs: commitSyncJobRepo,
  // Пока очередь исполняет сервер (подписка ChatGPT), диспетчер её не видит.
  serverHandles: () => llmServerPolicy.handles('commit_sync'),
});
export const claimCommitSyncJob = new ClaimCommitSyncJob({ commitSyncJobs: commitSyncJobRepo, checkBudget });
// Объединённый дайджест сверки коммитов: собирает результаты нескольких проектов батча в одно
// сообщение (db/143). Готовит per-project payload'ы — PrepareCommitReviewResult.
export const sendWorkspaceCommitReview = new SendWorkspaceCommitReview({
  telegram: telegramClient,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  messageTasks: telegramMessageTaskRepo,
});
export const prepareCommitReviewResult = new PrepareCommitReviewResult({
  settings: workspaceAssigneeDigestRepo,
  projects: projectRepo,
  tasks: taskRepo,
  createEmailActionToken,
  appUrl: appBaseUrl,
});
// Живой прогресс сверки коммитов в Telegram (db/145): одно редактируемое сообщение на многопроектный
// плановый батч (⏳→✅/⚠️), удаляется в финале и заменяется свёрнутым итогом.
export const commitSyncBatchProgressRepo = new DrizzleCommitSyncBatchProgressRepository(db);
export const commitSyncBatchProgress = new CommitSyncBatchProgress({
  telegram: telegramClient,
  commitSyncJobs: commitSyncJobRepo,
  progress: commitSyncBatchProgressRepo,
});
export const flushCommitSyncBatch = new FlushCommitSyncBatch({
  commitSyncJobs: commitSyncJobRepo,
  sendReview: sendWorkspaceCommitReview,
  // Финал батча: удалить прогресс-сообщение перед отправкой итога (db/145).
  progress: commitSyncBatchProgress,
});
export const completeCommitSyncJob = new CompleteCommitSyncJob({
  commitSyncJobs: commitSyncJobRepo,
  tasks: taskRepo,
  projects: projectRepo,
  approval: taskApprovalService,
  recordUsage,
  // Ветка action='propose' (db/101): создаём предложения закрыть вместо авто-перемещения.
  createProposals: createCloseProposals,
  prepareReview: prepareCommitReviewResult,
  flush: flushCommitSyncBatch,
  // Перерисовка прогресс-сообщения при завершении каждого job'а батча (db/145).
  progress: commitSyncBatchProgress,
  // Привязка совпавшего коммита к карточке (best-effort, сбой не валит move).
  linkCommit: new LinkCommit({
    projects: projectRepo,
    members: projectMemberRepo,
    tasks: taskRepo,
    taskCommits: taskCommitRepo,
    tokens: githubTokenRepo,
    api: githubApi,
    delegations: gitTokenDelegationRepo,
    users: userRepo,
    versions: taskVersionRecorder,
  }),
});
llmQueueAdapters.push(
  commitSyncServerQueue({
    commitSyncJobs: commitSyncJobRepo,
    claim: claimCommitSyncJob,
    run: new RunCommitSyncJobWithLlm({ complete: completeCommitSyncJob, llm: llmTextGenerator }),
    complete: completeCommitSyncJob,
  }),
);
export const commitSyncJobCleanup = new CommitSyncJobCleanup({
  commitSyncJobs: commitSyncJobRepo,
  // Safety flush: досылаем батчи, осиротевшие после добивания зависших job'ов (db/143).
  flush: flushCommitSyncBatch,
});
setInterval(() => {
  void commitSyncJobCleanup
    .runOnce(new Date())
    .then((r) => {
      if (r.cancelled > 0 || r.deleted > 0 || r.flushed > 0) {
        console.log(
          `[commit-sync-cleanup] cancelled=${r.cancelled} deleted=${r.deleted} flushed=${r.flushed}`,
        );
      }
    })
    .catch((err) => console.warn('[commit-sync-cleanup] failed:', err));
}, 60 * 1000).unref();

export const monitoringKbSnapshotWriter = new MonitoringKbSnapshotWriter({
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
  projects: projectRepo,
  kb: kbStore,
  writeKbDocument: new WriteKbDocument({
    projects: projectRepo,
    members: projectMemberRepo,
    kb: kbStore,
  }),
});

// Периодический local-collect: на win32-dev по умолчанию OFF (нет pm2/df), на linux-prod ON.
// MONITOR_LOCAL_COLLECT=on|off — явный override.
export const monitoringLocalCollectEnabled =
  process.env['MONITOR_LOCAL_COLLECT'] === 'on' ||
  (process.platform !== 'win32' && process.env['MONITOR_LOCAL_COLLECT'] !== 'off');
if (monitoringLocalCollectEnabled) {
  // Тик каждые 30с; конкретный сервер собираем не чаще его collect_interval_seconds.
  const localCollectLast = new Map<string, number>();
  setInterval(() => {
    void (async () => {
      const servers = await serverRepo.listEnabledByKind('local');
      const nowMs = Date.now();
      for (const s of servers) {
        const last = localCollectLast.get(s.id) ?? 0;
        const intervalMs = Math.max(30, s.collectIntervalSeconds) * 1000;
        if (nowMs - last < intervalMs) continue;
        localCollectLast.set(s.id, nowMs);
        try {
          // The local server is this host: only collect it for projects of platform admins.
          const project = await projectRepo.getById(s.projectId);
          if (!project || !(await isSystemAdmin(project.ownerId))) continue;
          await collectLocalSnapshot.collect(s, { force: true });
        } catch (e) {
          console.warn('[monitoring] local collect failed for', s.id, e);
        }
      }
    })().catch((e) => console.warn('[monitoring] local collect loop error:', e));
  }, 30 * 1000).unref();
}
// Прунинг старых снимков (TTL 30 дней по умолчанию).
export const SNAPSHOT_TTL_DAYS = Number(process.env['MONITOR_SNAPSHOT_TTL_DAYS'] ?? 30);
setInterval(
  () => {
    const cutoff = new Date(Date.now() - SNAPSHOT_TTL_DAYS * 86_400 * 1000);
    void snapshotRepo
      .pruneOlderThan(cutoff, 500)
      .then((n) => {
        if (n > 0) console.log(`[monitoring] pruned ${n} old snapshots`);
      })
      .catch((e) => console.warn('[monitoring] prune error:', e));
  },
  10 * 60 * 1000,
).unref();
// Staleness-sweep: сервер замолчал → snapshot_stale.
setInterval(
  () => {
    void evaluateAlerts
      .sweepStaleness()
      .catch((e) => console.warn('[monitoring] staleness sweep error:', e));
  },
  5 * 60 * 1000,
).unref();
// Anomaly-sweep: ползущая деградация метрик (baseline + σ). Реже staleness — нужна история.
setInterval(
  () => {
    void evaluateAlerts
      .sweepAnomalies()
      .catch((e) => console.warn('[monitoring] anomaly sweep error:', e));
  },
  10 * 60 * 1000,
).unref();
// KB-снимки (markdown, только метрики). MONITOR_KB_SNAPSHOTS=off — выключить.
if (process.env['MONITOR_KB_SNAPSHOTS'] !== 'off') {
  setInterval(
    () => {
      void monitoringKbSnapshotWriter
        .writeForAll()
        .catch((e) => console.warn('[monitoring] kb snapshot error:', e));
    },
    60 * 60 * 1000,
  ).unref();
}

export const authDeps = {
  users: userRepo,
  sessions: sessionRepo,
  passwordHasher,
  idGen: idGenerator,
  sessionTtlMs: sessionTtlMs(),
  now,
  createDefaultWorkspace,
  activity: userActivityRepo,
};
export const requestPasswordReset = new RequestPasswordReset({
  users: userRepo,
  tokens: passwordResetTokenRepo,
  email: emailSender,
  idGen: idGenerator,
  now,
  ttlMs: 60 * 60 * 1000, // 1 час
  appUrl: appBaseUrl,
});

