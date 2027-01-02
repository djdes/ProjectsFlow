// Рассылки, поддержка, комментарии и приёмка.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { CreateTaskComment } from '../application/task/CreateTaskComment.js';
import { DispatchCommentNotifications } from '../application/notifications/DispatchCommentNotifications.js';
import { DrizzleCommentNotificationLogRepository } from '../infrastructure/repositories/DrizzleCommentNotificationLogRepository.js';
import { DrizzleSupportTicketRepository } from '../infrastructure/repositories/DrizzleSupportTicketRepository.js';
import { MailingService } from '../application/mailing/MailingService.js';
import { MaybeReopenForClarification } from '../application/task/MaybeReopenForClarification.js';
import { MoveTask } from '../application/task/MoveTask.js';
import { MysqlMailingRepository } from '../infrastructure/repositories/MysqlMailingRepository.js';
import { RejectTaskApproval } from '../application/task/RejectTaskApproval.js';
import { RunMailingQueue } from '../application/mailing/RunMailingQueue.js';
import { SubmitSupportTicket } from '../application/help/SubmitSupportTicket.js';
import { WithdrawTaskApproval } from '../application/task/WithdrawTaskApproval.js';
import { db, pool } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { parsePerMinute } from '../domain/mailing/deliveryPolicy.js';
import { now, projectMemberRepo, projectRepo, userRepo, workerPolicy } from './core.js';
import { activityRecorder, notificationRepo } from './notifications.js';
import { appBaseUrl, emailSender, envRepoAccessSecret, sendAgentTelegramNotification, workerTaskNotifications, taskApprovalService, taskCommentRepo, taskRepo } from './taskServices.js';


// --- Рассылки админки (db/176) ---
// mailing_recipients — durable-очередь: воркер тикает каждые 5 с и шлёт не больше
// MAILING_PER_MINUTE писем в скользящую минуту (лимит SMTP-провайдера). Запуск будит очередь сразу.
export const mailingRepo = new MysqlMailingRepository(pool);
export const mailingTokenSecret = process.env['MAILING_TOKEN_SECRET'] || envRepoAccessSecret || 'dev-mailing-secret';
export let mailingQueue: RunMailingQueue | null = null;
export const mailingService = new MailingService({
  repo: mailingRepo, email: emailSender, appUrl: appBaseUrl, tokenSecret: mailingTokenSecret,
  idGen: idGenerator, now, wakeQueue: () => mailingQueue?.wake(),
});
mailingQueue = new RunMailingQueue({
  repo: mailingRepo, email: emailSender, perMinute: parsePerMinute(process.env['MAILING_PER_MINUTE']),
  unsubscribeUrl: (userId) => mailingService.unsubscribeUrl(userId), assetBaseUrl: appBaseUrl, now,
});
setInterval(mailingQueue.wake, 5_000).unref();

// --- Чат-виджет: поддержка ---
// Обращения сохраняются в support_tickets и доставляются админам/руту in-app уведомлением
// (раздел «Администрирование» → вкладка «Поддержка»; бейдж у рута через SSE). Telegram-доставка
// отключена — UI поддержки больше не обещает ответ в Telegram.
export const supportTicketRepo = new DrizzleSupportTicketRepository(db);
export const submitSupportTicket = new SubmitSupportTicket({
  tickets: supportTicketRepo,
  users: userRepo,
  notifications: notificationRepo,
  idGen: idGenerator,
});
// Журнал доставки уведомлений по комментарию + оркестратор (email + TG адресно).
// Единый источник «кто уведомлён» — питает меню ⋮ у комментария.
export const commentNotificationLogRepo = new DrizzleCommentNotificationLogRepository(db);
export const dispatchCommentNotifications = new DispatchCommentNotifications({
  notifications: notificationRepo,
  users: userRepo,
  members: projectMemberRepo,
  projects: projectRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  email: emailSender,
  tgSend: sendAgentTelegramNotification,
  log: commentNotificationLogRepo,
  idGen: idGenerator,
  appUrl: appBaseUrl,
});

// CreateTaskComment + MaybeReopenForClarification используются и в HTTP-роутерах (см. ниже),
// и в HandleTelegramWebhook (reply→ralph-answer ветка). Один экземпляр на оба чтобы не
// дублировать конструкцию и не разъезжаться по поведению.
export const createTaskCommentUseCase = new CreateTaskComment({
  onCreated: async (input, comment) => {
    await Promise.all([workerTaskNotifications.onComment(comment, input.projectId), dispatchCommentNotifications.execute({
    projectId: input.projectId, actorUserId: input.ownerUserId,
    source: input.actorKind === 'agent' ? 'mcp' : 'team',
    audience: { mode: input.notifyMode ?? 'all', userIds: input.notifyUserIds },
    comment,
  })]);
  },
  approval: taskApprovalService,
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  comments: taskCommentRepo,
  notifications: notificationRepo,
  idGen: idGenerator,
  activityRecorder,
});

// Приёмка (db/150): исполнитель забирает свою задачу из очереди утверждения. Гейт
// «только ответственный» — в use-case, снятие заморозки ровно для этого перехода — в MoveTask.
export const withdrawTaskApprovalUseCase = new WithdrawTaskApproval({
  tasks: taskRepo,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
  }),
});

// Приёмка (db/150): возврат работы исполнителю. Комментарий обязателен (гейт в use-case),
// перенос делаем тем же MoveTask, что и остальные пути — политика приёмки внутри него.
export const rejectTaskApprovalUseCase = new RejectTaskApproval({
  projects: projectRepo,
  members: projectMemberRepo,
  tasks: taskRepo,
  approval: taskApprovalService,
  createComment: createTaskCommentUseCase,
  moveTask: new MoveTask({
    projects: projectRepo,
    approval: taskApprovalService,
    workerPolicy,
    members: projectMemberRepo,
    tasks: taskRepo,
    activityRecorder,
  }),
});

export const maybeReopenForClarification = new MaybeReopenForClarification({ tasks: taskRepo });

