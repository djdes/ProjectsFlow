import { CommitSyncScheduler } from './infrastructure/scheduler/CommitSyncScheduler.js';
import { DailyDigestScheduler } from './infrastructure/scheduler/DailyDigestScheduler.js';
import { DrizzleLeadDigestStateRepository } from './infrastructure/repositories/DrizzleLeadDigestStateRepository.js';
import { DrizzleUrgentTaskReminderRepository } from './infrastructure/repositories/DrizzleUrgentTaskReminderRepository.js';
import { LeadDigestScheduler } from './infrastructure/scheduler/LeadDigestScheduler.js';
import { SendLeadDigest } from './application/lead/SendLeadDigest.js';
import { SendUrgentTaskReminders } from './application/urgent-reminder/SendUrgentTaskReminders.js';
import { SendWorkspaceEodReminder } from './application/eod/SendWorkspaceEodReminder.js';
import { UrgentTaskReminderScheduler } from './infrastructure/scheduler/UrgentTaskReminderScheduler.js';
import { WorkspaceAssigneeDigestScheduler } from './infrastructure/scheduler/WorkspaceAssigneeDigestScheduler.js';
import { config } from './presentation/config.js';
import { createApp } from './presentation/http.js';
import { sseConnections } from './presentation/sseConnections.js';
import { db, pool } from './infrastructure/db/index.js';
import { scheduledBroadcastsPaused } from './infrastructure/scheduler/broadcastPause.js';
// composition root: модули ниже выполняются в порядке импорта — это порядок инициализации.
import { projectMemberRepo, projectRepo, userRepo, workspaceRepo } from './composition/core.js';
import './composition/notifications.js';
import { aiSpend, appBaseUrl, automationRepo, digestSettingsRepo, emailSender, groqVoiceTranscriber, manageProjectRepositoryCode, sendAgentTelegramNotification, stopLlmQueueRunner, taskRepo, telegramBotToken, telegramClient, telegramMessageTaskRepo, telegramWebhookSecret, telegramWebhookUrl, workspaceAssigneeDigestRepo } from './composition/taskServices.js';
import './composition/messaging.js';
import { telegramDraftAutoCreateTimer, telegramPoller, telegramWorkerResultTimer } from './composition/telegramComposer.js';
import './composition/sitesAndApps.js';
import './composition/liveAndChat.js';
import './composition/monitoring.js';
import { commitSyncBatchProgress, createEmailActionToken, enqueueCommitSyncJob, telegramDigestActionDeliveryRepo } from './composition/automationJobs.js';
import { sendDailyDigest, sendWorkspaceAssigneeDigest, sendWorkspacePersonalDigest } from './composition/digests.js';
import './composition/aiActions.js';
import './composition/overview.js';
import { antiCloneHttpDeps } from './composition/antiClone.js';
import { deploymentHttpDeps, appErrorsHttpDeps, imageGenerationHttpDeps, workspaceScopeHttpDeps, requestMemoScopeHttpDeps, requestTabScopeHttpDeps, emailActionsHttpDeps, mailingHttpDeps, telegramDigestActionsHttpDeps, authHttpDeps, userHttpDeps, fileSyncHttpDeps, liveHttpDeps, chatHttpDeps, aiConversationsHttpDeps, aiActionBatchesHttpDeps } from './composition/http/coreDeps.js';
import { projectsHttpDeps } from './composition/http/projectsDeps.js';
import { aiPlannerHttpDeps, approvalSummaryHttpDeps, translationHttpDeps, workerBudgetHttpDeps, workspaceTaskTemplatesHttpDeps, pushHttpDeps, desktopNotesHttpDeps, projectSharingHttpDeps, workspacesHttpDeps, activityHttpDeps, notificationsHttpDeps, recentTaskViewsHttpDeps, projectAnalyticsHttpDeps, helpHttpDeps, invitesHttpDeps, milestonesHttpDeps, publicHttpDeps, intakeHttpDeps, siteHttpDeps, appBackendHttpDeps, appTrafficHttpDeps } from './composition/http/workspaceDeps.js';
import { seoService, integrationsHttpDeps, automationHttpDeps, siteEditorHttpDeps, searchHttpDeps, semanticSearchHttpDeps, telegramHttpDeps, llmHttpDeps, adminHttpDeps, financeHttpDeps, timeTrackingHttpDeps, secretsHttpDeps, monitoringHttpDeps, incidentsHttpDeps, kbHttpDeps } from './composition/http/integrationsDeps.js';
import { taskDependenciesHttpDeps, tasksHttpDeps } from './composition/http/tasksDeps.js';
import { digestHttpDeps, telemetryHttpDeps, meStatsHttpDeps, assigneesHttpDeps } from './composition/http/assigneesDeps.js';
import { agentHttpDeps, githubHttpDeps } from './composition/http/agentDeps.js';

await seoService.initialize().catch(() => console.warn('[seo] Editorial snapshot unavailable, serving static pages'));
const { app, devProxyUpgrade } = createApp({
  deployment: deploymentHttpDeps,
  appErrors: appErrorsHttpDeps,
  imageGeneration: imageGenerationHttpDeps,
  aiSpend,
  antiClone: antiCloneHttpDeps,
  voiceTranscriber: groqVoiceTranscriber,
  workspaceScope: workspaceScopeHttpDeps,
  requestMemoScope: requestMemoScopeHttpDeps,
  requestTabScope: requestTabScopeHttpDeps,
  emailActions: emailActionsHttpDeps,
  mailing: mailingHttpDeps,
  telegramDigestActions: telegramDigestActionsHttpDeps,
  auth: authHttpDeps,
  user: userHttpDeps,
  fileSync: fileSyncHttpDeps,
  live: liveHttpDeps,
  chat: chatHttpDeps,
  aiConversations: aiConversationsHttpDeps,
  aiActionBatches: aiActionBatchesHttpDeps,
  projects: projectsHttpDeps,
  approvalSummary: approvalSummaryHttpDeps,
  workerBudget: workerBudgetHttpDeps,
  translation: translationHttpDeps,
  aiPlanner: aiPlannerHttpDeps,
  workspaceTaskTemplates: workspaceTaskTemplatesHttpDeps,
  push: pushHttpDeps,
  desktopNotes: desktopNotesHttpDeps,
  projectSharing: projectSharingHttpDeps,
  workspaces: workspacesHttpDeps,
  activity: activityHttpDeps,
  notifications: notificationsHttpDeps,
  recentTaskViews: recentTaskViewsHttpDeps,
  projectAnalytics: projectAnalyticsHttpDeps,
  help: helpHttpDeps,
  invites: invitesHttpDeps,
  milestones: milestonesHttpDeps,
  public: publicHttpDeps,
  intake: intakeHttpDeps,
  site: siteHttpDeps,
  appBackend: appBackendHttpDeps,
  appTraffic: appTrafficHttpDeps,
  integrations: integrationsHttpDeps,
  automation: automationHttpDeps,
  repositoryCode: manageProjectRepositoryCode,
  siteEditor: siteEditorHttpDeps,
  search: searchHttpDeps,
  semanticSearch: semanticSearchHttpDeps,
  telegram: telegramHttpDeps,
  llm: llmHttpDeps,
  admin: adminHttpDeps,
  finance: financeHttpDeps,
  timeTracking: timeTrackingHttpDeps,
  secrets: secretsHttpDeps,
  monitoring: monitoringHttpDeps,
  incidents: incidentsHttpDeps,
  kb: kbHttpDeps,
  tasks: tasksHttpDeps,
  taskDependencies: taskDependenciesHttpDeps,
  digest: digestHttpDeps,
  telemetry: telemetryHttpDeps,
  meStats: meStatsHttpDeps,
  assignees: assigneesHttpDeps,
  agent: agentHttpDeps,
  github: githubHttpDeps,
});

// Ежедневная сводка по задачам (db/064). Полностью серверный планировщик: тик раз в
// минуту, шлёт по выбранным каналам (почта / личный TG / группа / in-app уведомление).
const dailyDigestScheduler = new DailyDigestScheduler({
  settings: digestSettingsRepo,
  send: sendDailyDigest,
  isPaused: scheduledBroadcastsPaused,
});
dailyDigestScheduler.start();

const sendWorkspaceEodReminder = new SendWorkspaceEodReminder({
  settings: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  projects: projectRepo,
  tasks: taskRepo,
  users: userRepo,
  telegram: telegramClient,
  createEmailActionToken,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  appUrl: appBaseUrl,
  messageTasks: telegramMessageTaskRepo,
});
const workspaceAssigneeDigestScheduler = new WorkspaceAssigneeDigestScheduler({
  settings: workspaceAssigneeDigestRepo,
  send: sendWorkspaceAssigneeDigest,
  sendPersonal: sendWorkspacePersonalDigest,
  projects: projectRepo,
  sendEodReminder: sendWorkspaceEodReminder,
  isPaused: scheduledBroadcastsPaused,
});
workspaceAssigneeDigestScheduler.start();

// Срочные задачи (приоритет 1–2 или «срочно» в тексте): по будням в 8:00 и 16:00 МСК
// исполнителю в личку бота и по задаче в рабочий чат пространства (db/179).
const urgentTaskReminderScheduler = new UrgentTaskReminderScheduler({
  send: new SendUrgentTaskReminders({
    reminders: new DrizzleUrgentTaskReminderRepository(db),
    settings: workspaceAssigneeDigestRepo,
    users: userRepo,
    telegram: telegramClient,
    appUrl: appBaseUrl,
    messageTasks: telegramMessageTaskRepo,
  }),
  isPaused: scheduledBroadcastsPaused,
});
urgentTaskReminderScheduler.start();

// Ежедневная личная сводка руководителям (role='lead'): в личный чат бота и на почту.
// Групповые чаты не задействованы — командная картина не должна утекать всей команде
// (docs/superpowers/specs/2026-07-27-lead-role-design.md §3).
const sendLeadDigest = new SendLeadDigest({
  members: projectMemberRepo,
  projects: projectRepo,
  tasks: taskRepo,
  users: userRepo,
  workspaces: workspaceRepo,
  telegram: sendAgentTelegramNotification,
  email: emailSender,
  appUrl: appBaseUrl,
});
const leadDigestScheduler = new LeadDigestScheduler({
  state: new DrizzleLeadDigestStateRepository(db),
  send: sendLeadDigest,
  isPaused: scheduledBroadcastsPaused,
});
leadDigestScheduler.start();

// Сверка коммитов теперь per-project (db/141): у каждого проекта своё время и дни, а тумблер
// «Сверка коммитов» реально включает/выключает. Раньше её гонял воркспейс-планировщик выше
// одним временем на всё пространство с forceEnabled — теперь эта ветка оттуда убрана.
const commitSyncScheduler = new CommitSyncScheduler({
  automation: automationRepo,
  enqueue: enqueueCommitSyncJob,
  // Резолв Telegram-группы проекта для ключа батча (db/143).
  projects: projectRepo,
  settings: workspaceAssigneeDigestRepo,
  // Живой прогресс (db/145): после постановки всех job'ов батча шлём одно прогресс-сообщение.
  progress: commitSyncBatchProgress,
  isPaused: scheduledBroadcastsPaused,
});
commitSyncScheduler.start();

const server = app.listen(config.port, () => {
  console.log(
    `[projectsflow] listening on http://127.0.0.1:${config.port} (${config.nodeEnv})`,
  );
  console.log(
    `[projectsflow] github integration: ${config.github.clientId ? 'enabled' : 'DISABLED (no GITHUB_CLIENT_ID)'}`,
  );
  // Telegram mode: TELEGRAM_MODE = 'webhook' | 'polling' | 'auto' (default).
  // auto = webhook если задан URL+secret, иначе polling. Полезно для хостингов где
  // inbound от Telegram блокируется — там webhook никогда не доставит апдейты.
  const tgMode = (process.env['TELEGRAM_MODE'] || 'auto').toLowerCase();
  if (telegramBotToken) {
    // Меню команд бота (кнопка «/» в TG-клиенте) — discoverability функционала. Best-effort.
    void telegramClient
      .setMyCommands([
        { command: 'tasks', description: 'Задачи по ответственным' },
        { command: 'pending', description: 'Задачи на уточнении' },
        { command: 'pause', description: 'Выключить уведомления' },
        { command: 'help', description: 'Что умеет бот' },
        { command: 'id', description: 'ID этой группы для настроек пространства' },
        { command: 'start', description: 'Подключить бота' },
      ])
      .catch((err) => console.warn('[projectsflow] telegram setMyCommands failed:', err));
  }
  if (!telegramBotToken) {
    console.log('[projectsflow] telegram bot: DISABLED (missing TELEGRAM_BOT_TOKEN)');
  } else if (
    tgMode === 'webhook' ||
    (tgMode === 'auto' && telegramWebhookUrl && telegramWebhookSecret)
  ) {
    if (!telegramWebhookUrl || !telegramWebhookSecret) {
      console.warn(
        '[projectsflow] telegram: webhook mode requested, но TELEGRAM_WEBHOOK_URL/SECRET пусты — fallback на polling',
      );
      void telegramPoller.start().catch((err) => console.warn('[tg-poller] start failed:', err));
    } else {
      telegramClient
        .setWebhook(telegramWebhookUrl, telegramWebhookSecret)
        .then(() => console.log(`[projectsflow] telegram webhook: ${telegramWebhookUrl}`))
        .catch((err) => console.warn('[projectsflow] telegram setWebhook failed:', err));
    }
  } else if (tgMode === 'polling' || tgMode === 'auto') {
    void telegramPoller.start().catch((err) => console.warn('[tg-poller] start failed:', err));
  } else {
    console.warn(`[projectsflow] telegram: unknown TELEGRAM_MODE='${tgMode}'`);
  }
});

// HMR-WebSocket: Vite-клиент конектится через тот же Express'овый origin.
// Без этого hot-reload не работает через dev-gateway.
if (devProxyUpgrade) {
  server.on('upgrade', devProxyUpgrade);
  console.log('[projectsflow] dev gateway: proxying SPA + HMR to Vite');
}

// Грациозный shutdown — останавливаем планировщики/таймеры, закрываем активные SSE-потоки,
// ждём TG-поллер, закрываем HTTP-сервер (с fallback на closeAllConnections) и pool.
let shuttingDown = false;
const shutdown = (signal: string): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[projectsflow] received ${signal}, shutting down`);

  dailyDigestScheduler.stop();
  workspaceAssigneeDigestScheduler.stop();
  urgentTaskReminderScheduler.stop();
  leadDigestScheduler.stop();
  commitSyncScheduler.stop();
  stopLlmQueueRunner();
  clearInterval(telegramWorkerResultTimer);
  clearInterval(telegramDraftAutoCreateTimer);
  sseConnections.closeAll();

  const closeHttp = new Promise<void>((resolve) => {
    const forceCloseTimer = setTimeout(() => {
      server.closeAllConnections();
    }, 5_000);
    forceCloseTimer.unref();
    server.close(() => {
      clearTimeout(forceCloseTimer);
      resolve();
    });
    server.closeIdleConnections();
  });

  void Promise.allSettled([
    closeHttp,
    telegramPoller.stop(),
  ])
    .then(() => pool.end())
    .then(() => {
      console.log('[projectsflow] pool closed, bye');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[projectsflow] shutdown error:', err);
      process.exit(1);
    });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

