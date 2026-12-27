// Ежедневные сводки.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { BulkSetWorkspaceCommitSync } from '../application/commit-sync/BulkSetWorkspaceCommitSync.js';
import { EmailActionService } from '../application/email-action/EmailActionService.js';
import { ListWorkspaceCommitSyncProjects } from '../application/commit-sync/ListWorkspaceCommitSyncProjects.js';
import { ManageWorkspaceAssigneeDigest } from '../application/digest/ManageWorkspaceAssigneeDigest.js';
import { MoveTask } from '../application/task/MoveTask.js';
import { ProjectImportAnalyzer } from '../application/project/ProjectImportAnalyzer.js';
import { SendDailyDigest } from '../application/digest/SendDailyDigest.js';
import { SendWorkspaceAssigneeDigest } from '../application/digest/SendWorkspaceAssigneeDigest.js';
import { SendWorkspacePersonalDigest } from '../application/digest/SendWorkspacePersonalDigest.js';
import { SetWorkspaceCommitSyncProjects } from '../application/commit-sync/SetWorkspaceCommitSyncProjects.js';
import { TelegramDigestActionService } from '../application/digest/TelegramDigestActionService.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { late } from './late.js';
import { now, projectMemberRepo, projectRepo, taskVisibility, userRepo, workerPolicy, workspaceRepo } from './core.js';
import { activityRecorder, notificationRepo, notifyTaskChanged } from './notifications.js';
import { advanceUnblockedDependents, appBaseUrl, automationRepo, digestSettingsRepo, emailSender, repoAccessSecret, sendAgentTelegramNotification, taskApprovalService, taskCommentRepo, taskRepo, telegramClient, telegramMessageTaskRepo, workspaceAssigneeDigestRepo } from './taskServices.js';
import { createTaskCommentUseCase } from './messaging.js';
import { createEmailActionToken, emailActionTokenRepo, telegramDigestActionDeliveryRepo } from './automationJobs.js';

// Ежедневная сводка (db/064): один общий SendDailyDigest для планировщика и кнопки
// «Отправить сейчас». Полностью серверная рассылка (почта / личный TG / группа / in-app).
// One-click действия из писем-сводок (db/086): токены + публичный сервис.
export const emailActionService = new EmailActionService({
  tokens: emailActionTokenRepo,
  tasks: taskRepo,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
    advanceUnblockedDependents,
  }),
  createTaskComment: createTaskCommentUseCase,
  now,
});
export const telegramDigestActionService = new TelegramDigestActionService({
  emailActions: emailActionService,
  deliveries: telegramDigestActionDeliveryRepo,
  telegram: telegramClient,
  notifyTaskChanged,
});

export const sendDailyDigest = new SendDailyDigest({
  visibility: taskVisibility,
  tasks: taskRepo,
  comments: taskCommentRepo,
  projects: projectRepo,
  members: projectMemberRepo,
  email: emailSender,
  notifications: notificationRepo,
  telegram: sendAgentTelegramNotification,
  telegramClient,
  users: userRepo,
  settings: digestSettingsRepo,
  appUrl: appBaseUrl,
  idGen: idGenerator,
  createEmailActionToken,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  signingSecret: repoAccessSecret,
  messageTasks: telegramMessageTaskRepo,
});
export const sendWorkspaceAssigneeDigest = new SendWorkspaceAssigneeDigest({
  settings: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  projects: projectRepo,
  tasks: taskRepo,
  users: userRepo,
  telegram: telegramClient,
  appUrl: appBaseUrl,
  createEmailActionToken,
  telegramDigestActions: telegramDigestActionDeliveryRepo,
  messageTasks: telegramMessageTaskRepo,
  visibility: taskVisibility,
});
// Личная сводка в бота (db/161): каждому участнику его задачи карточками с кнопками.
export const sendWorkspacePersonalDigest = new SendWorkspacePersonalDigest({
  settings: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  telegram: sendAgentTelegramNotification,
  messageTasks: telegramMessageTaskRepo,
  appUrl: appBaseUrl,
  visibility: taskVisibility,
});
late.sendWorkspacePersonalDigest = sendWorkspacePersonalDigest;
export const manageWorkspaceAssigneeDigest = new ManageWorkspaceAssigneeDigest({
  repo: workspaceAssigneeDigestRepo,
  workspaces: workspaceRepo,
  users: userRepo,
  telegram: telegramClient,
  send: sendWorkspaceAssigneeDigest,
  sendPersonal: sendWorkspacePersonalDigest,
  projects: projectRepo,
});
// Применить общее расписание сверки коммитов ко всем проектам пространства (db/141).
export const bulkSetWorkspaceCommitSync = new BulkSetWorkspaceCommitSync({
  workspaces: workspaceRepo,
  automation: automationRepo,
});
// Чеклист «какие проекты пространства включены в сверку» (пер-проектный commit_sync_enabled).
export const listWorkspaceCommitSyncProjects = new ListWorkspaceCommitSyncProjects({
  workspaces: workspaceRepo,
  automation: automationRepo,
});
export const setWorkspaceCommitSyncProjects = new SetWorkspaceCommitSyncProjects({
  workspaces: workspaceRepo,
  automation: automationRepo,
});

export const projectImportAnalyzer = new ProjectImportAnalyzer();

