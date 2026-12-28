// Мониторинг серверов.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { AlertNotificationDispatcher } from '../application/monitoring/AlertNotificationDispatcher.js';
import { ClaimMonitoringAnalysisJob } from '../application/monitoring-analysis/ClaimMonitoringAnalysisJob.js';
import { CollectLocalSnapshot } from '../application/monitoring/CollectLocalSnapshot.js';
import { CompleteMonitoringAnalysisJob } from '../application/monitoring-analysis/CompleteMonitoringAnalysisJob.js';
import { DrizzleMonitoringAlertRepository } from '../infrastructure/repositories/DrizzleMonitoringAlertRepository.js';
import { DrizzleMonitoringAlertRuleRepository } from '../infrastructure/repositories/DrizzleMonitoringAlertRuleRepository.js';
import { DrizzleMonitoringAnalysisJobRepository } from '../infrastructure/repositories/DrizzleMonitoringAnalysisJobRepository.js';
import { DrizzleIncidentPolicyRepository } from '../infrastructure/repositories/DrizzleIncidentPolicyRepository.js';
import { DrizzleServerRepository } from '../infrastructure/repositories/DrizzleServerRepository.js';
import { DrizzleSnapshotRepository } from '../infrastructure/repositories/DrizzleSnapshotRepository.js';
import { EnqueueMonitoringAnalysisJob } from '../application/monitoring-analysis/EnqueueMonitoringAnalysisJob.js';
import { EvaluateAlerts } from '../application/monitoring/EvaluateAlerts.js';
import { GetAlertCenter } from '../application/monitoring/GetAlertCenter.js';
import { GetMonitoringOverview } from '../application/monitoring/GetMonitoringOverview.js';
import { HandleIncidentSignal } from '../application/incidents/HandleIncidentSignal.js';
import { IngestAgentSnapshot } from '../application/monitoring/IngestAgentSnapshot.js';
import { ListMonitoredServers } from '../application/monitoring/ListMonitoredServers.js';
import { ListPendingMonitoringAnalysisJobs } from '../application/monitoring-analysis/ListPendingMonitoringAnalysisJobs.js';
import { ListProjects } from '../application/project/ListProjects.js';
import { ListServerAnalysisHistory } from '../application/monitoring-analysis/ListServerAnalysisHistory.js';
import { ListServers } from '../application/monitoring/ListServers.js';
import { ManageAlertRules } from '../application/monitoring/ManageAlertRules.js';
import { ManageIncidentPolicy } from '../application/incidents/ManageIncidentPolicy.js';
import { ManageServers } from '../application/monitoring/ManageServers.js';
import { MonitoringAnalysisJobCleanup } from '../application/monitoring-analysis/MonitoringAnalysisJobCleanup.js';
import { MonitoringQueries } from '../application/monitoring/MonitoringQueries.js';
import { MysqlDbHealthProbe } from '../infrastructure/monitoring/MysqlDbHealthProbe.js';
import { RunMonitoringAnalysisJobWithLlm } from '../application/monitoring-analysis/RunMonitoringAnalysisJobWithLlm.js';
import { type ServerSnapshot } from '../domain/monitoring/ServerSnapshot.js';
import { ShellLocalServerCollector } from '../infrastructure/monitoring/ShellLocalServerCollector.js';
import { WaitForMonitoringAnalysisJob } from '../application/monitoring-analysis/WaitForMonitoringAnalysisJob.js';
import { db, pool } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { monitoringAnalysisServerQueue } from '../application/monitoring-analysis/monitoringAnalysisServerQueue.js';
import { now, projectMemberRepo, projectRepo, resolveActiveWorkspace, userRepo, workerPolicy } from './core.js';
import { notificationRepo, notifyTaskChanged, projectEventBroadcaster } from './notifications.js';
import { agentRateLimiter, appBaseUrl, checkBudget, emailSender, llmQueueAdapters, llmServerPolicy, llmTextGenerator, recordUsage, sendAgentTelegramNotification, taskCommentRepo, taskRepo } from './taskServices.js';

// ===== Мониторинг серверов (миграции db/050-052) + автореакция на инциденты (db/203) =====
export const incidentPolicyRepo = new DrizzleIncidentPolicyRepository(db);
export const manageIncidentPolicy = new ManageIncidentPolicy({
  projects: projectRepo,
  members: projectMemberRepo,
  incidents: incidentPolicyRepo,
  tasks: taskRepo,
});
export const handleIncidentSignal = new HandleIncidentSignal({
  incidents: incidentPolicyRepo,
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  workerPolicy,
  idGen: idGenerator,
  now,
  onTaskCreated: async (task) => {
    notifyTaskChanged(task.projectId);
  },
  onCommentCreated: async (projectId) => {
    notifyTaskChanged(projectId);
  },
});
export const serverRepo = new DrizzleServerRepository(db);
export const snapshotRepo = new DrizzleSnapshotRepository(db);
export const monitoringAlertRepo = new DrizzleMonitoringAlertRepository(db);
export const monitoringAlertRuleRepo = new DrizzleMonitoringAlertRuleRepository(db);
export const localServerCollector = new ShellLocalServerCollector();
export const alertNotificationDispatcher = new AlertNotificationDispatcher({
  notifications: notificationRepo,
  sendTelegram: sendAgentTelegramNotification,
  members: projectMemberRepo,
  email: emailSender,
  idGen: idGenerator,
  appUrl: appBaseUrl,
});
export const evaluateAlerts = new EvaluateAlerts({
  alerts: monitoringAlertRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  projects: projectRepo,
  notifier: alertNotificationDispatcher,
  rules: monitoringAlertRuleRepo,
  idGen: idGenerator,
  now,
  // Авто-анализ critical-алерта через диспетчера (db/063). enqueueMonitoringAnalysisJob
  // объявлен ниже — замыкание вызывается в рантайме (при алерте), не при инициализации.
  autoAnalyzeCriticalAlert: async (input) => {
    await enqueueMonitoringAnalysisJob.enqueueAuto(input);
  },
  onAlertFired: async ({ projectId, server, alert }) => {
    await handleIncidentSignal.handleMonitoringAlert({
      projectId,
      serverId: server.id,
      serverName: server.name,
      alertId: alert.id,
      ruleKind: alert.ruleKind,
      dedupKey: alert.dedupKey,
      severity: alert.severity,
      message: alert.message,
      details: alert.details,
      occurredAt: alert.firstSeenAt,
    });
  },
});
// Хук: после сохранения любого снимка (local-collect / agent-ingest) оцениваем алерты.
export const onMonitoringSnapshotStored = (
  snapshot: ServerSnapshot,
  prev: ServerSnapshot | null,
): void => {
  void evaluateAlerts
    .onSnapshotStored(snapshot, prev)
    .catch((e) => console.warn('[monitoring] alert eval failed:', e));
  // Лёгкий realtime-сигнал участникам: страница «Мониторинг» перекрасит статус без polling'а.
  void projectEventBroadcaster
    .broadcastSnapshotStored(snapshot.projectId, snapshot.serverId, snapshot.status)
    .catch(() => {});
};
export const collectLocalSnapshot = new CollectLocalSnapshot({
  servers: serverRepo,
  snapshots: snapshotRepo,
  collector: localServerCollector,
  idGen: idGenerator,
  now,
  dbHealthProbe: new MysqlDbHealthProbe(pool),
  onSnapshotStored: onMonitoringSnapshotStored,
});
export const ingestAgentSnapshot = new IngestAgentSnapshot({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  idGen: idGenerator,
  now,
  onSnapshotStored: onMonitoringSnapshotStored,
});
export const manageServers = new ManageServers({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  idGen: idGenerator,
  collectLocal: collectLocalSnapshot,
  rateLimiter: agentRateLimiter,
});
export const listServersUseCase = new ListServers({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
});
export const monitoringQueries = new MonitoringQueries({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
});
export const manageAlertRules = new ManageAlertRules({
  projects: projectRepo,
  members: projectMemberRepo,
  rules: monitoringAlertRuleRepo,
});
export const listMonitoredServers = new ListMonitoredServers({ servers: serverRepo });
export const monitoringOverview = new GetMonitoringOverview({
  listProjects: new ListProjects({ members: projectMemberRepo, resolveActiveWorkspace }),
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
});
export const monitoringAlertCenter = new GetAlertCenter({
  listProjects: new ListProjects({ members: projectMemberRepo, resolveActiveWorkspace }),
  servers: serverRepo,
  alerts: monitoringAlertRepo,
  incidents: incidentPolicyRepo,
});
// AI-анализ мониторинга через диспетчера (db/063) — зеркало ai_prompt_jobs.
export const monitoringAnalysisJobRepo = new DrizzleMonitoringAnalysisJobRepository(db);
export const enqueueMonitoringAnalysisJob = new EnqueueMonitoringAnalysisJob({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  snapshots: snapshotRepo,
  alerts: monitoringAlertRepo,
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  rateLimiter: agentRateLimiter,
  serverHandles: () => llmServerPolicy.handles('monitoring'),
});
export const waitForMonitoringAnalysisJob = new WaitForMonitoringAnalysisJob({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  isAdmin: async (userId) => (await userRepo.getById(userId))?.isAdmin ?? false,
});
export const listServerAnalysisHistory = new ListServerAnalysisHistory({
  projects: projectRepo,
  members: projectMemberRepo,
  servers: serverRepo,
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
});
export const listPendingMonitoringAnalysisJobs = new ListPendingMonitoringAnalysisJobs({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  serverHandles: () => llmServerPolicy.handles('monitoring'),
});
export const claimMonitoringAnalysisJob = new ClaimMonitoringAnalysisJob({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  checkBudget,
});
export const completeMonitoringAnalysisJob = new CompleteMonitoringAnalysisJob({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
  recordUsage,
});
llmQueueAdapters.push(
  monitoringAnalysisServerQueue({
    monitoringAnalysisJobs: monitoringAnalysisJobRepo,
    claim: claimMonitoringAnalysisJob,
    run: new RunMonitoringAnalysisJobWithLlm({
      complete: completeMonitoringAnalysisJob,
      llm: llmTextGenerator,
    }),
  }),
);
// Housekeeping каждые 60 сек (зеркало ai-prompt cleanup).
export const monitoringAnalysisJobCleanup = new MonitoringAnalysisJobCleanup({
  monitoringAnalysisJobs: monitoringAnalysisJobRepo,
});
setInterval(() => {
  void monitoringAnalysisJobCleanup
    .runOnce(new Date())
    .then((r) => {
      if (r.cancelled > 0 || r.deleted > 0) {
        console.log(`[monitoring-analysis-cleanup] cancelled=${r.cancelled} deleted=${r.deleted}`);
      }
    })
    .catch((err) => console.warn('[monitoring-analysis-cleanup] failed:', err));
}, 60 * 1000).unref();

