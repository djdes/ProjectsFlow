import { type TelegramClient, type TelegramDownloadedFile, type InlineKeyboardMarkup } from '../TelegramClient.js';
import { type TelegramTaskDraftRepository, type TelegramReplyContext } from '../TelegramTaskDraftRepository.js';
import { type EnqueueAiPromptJob } from '../../ai-prompt/EnqueueAiPromptJob.js';
import { type WaitForAiPromptJob } from '../../ai-prompt/WaitForAiPromptJob.js';
import { type TelegramTaskMessageRepository } from '../TelegramTaskMessageRepository.js';
import { type TelegramTaskOriginRepository } from '../TelegramTaskOriginRepository.js';
import { type WorkerPolicy } from '../../workspace/WorkerPolicy.js';
import { type SendAgentTelegramNotification } from '../SendAgentTelegramNotification.js';
import { type ProjectMemberRepository } from '../../project/ProjectMemberRepository.js';
import { type ProjectRepository } from '../../project/ProjectRepository.js';
import { type UserRepository } from '../../user/UserRepository.js';
import { type CreateTask } from '../../task/CreateTask.js';
import { type GetOrCreateInbox } from '../../project/GetOrCreateInbox.js';
import { type UploadTaskAttachment } from '../../task/UploadTaskAttachment.js';
import { type UpdateTask } from '../../task/UpdateTask.js';
import { type TaskGroupOrigin } from '../../../domain/task/Task.js';
import { type MoveTask } from '../../task/MoveTask.js';
import { type CreateTaskComment } from '../../task/CreateTaskComment.js';
import { type TaskRepository } from '../../task/TaskRepository.js';
import { type GenerateLlmText } from '../../llm/LlmTextGenerator.js';
import { type ComposerWorkspaceDeps, type WorkspaceOption } from './resolveDraftWorkspace.js';
import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';

// Минимальный slice callback_query, который мы обрабатываем (см. TG Bot API #callbackquery).
export type TelegramCallbackQuery = {
  readonly id: string;
  readonly from: { readonly id: number };
  readonly message?: {
    readonly message_id: number;
    readonly chat: { readonly id: number };
  };
  readonly data?: string;
};

// Контекст группового сообщения для гибрид-маршрутизации (см. spec
// 2026-07-08-telegram-group-multi-user-tasks-design). ownerUserId — владелец группы (null,
// если не привязана); senderName/groupTitle — для атрибуции задачи-фолбэка.
export type TelegramGroupContext = {
  readonly ownerUserId: string | null;
  readonly senderName: string;
  readonly groupTitle: string | null;
  // Рабочая группа в режиме incident (spec 2026-11-17, раздел 3): задачи ставятся от того,
  // кто подключил группу, а реальный автор — в подписанном источнике.
  // mode='mixed' — смешанная группа (db/193), сообщение без исполнителя: задача воркеру.
  readonly incident?: { readonly addedByUserId: string | null; readonly mode?: 'incident' | 'mixed' };
  // Смешанная группа: автор без аккаунта (или не участник) ставит задачу человеку — задача
  // создаётся от того, кто подключил группу; кнопки черновика может нажимать и сам автор.
  readonly actAsUserId?: string;
};

export type Deps = {
  readonly drafts: TelegramTaskDraftRepository;
  readonly taskMessages: TelegramTaskMessageRepository;
  readonly taskOrigins?: Pick<TelegramTaskOriginRepository, 'attach'>;
  readonly workerPolicy?: Pick<WorkerPolicy, 'requireEnabledForProject'>;
  readonly members: ProjectMemberRepository;
  readonly projects: ProjectRepository;
  readonly users: UserRepository;
  readonly createTask: CreateTask;
  readonly getOrCreateInbox: GetOrCreateInbox;
  // Пространство «Входящих» ответственного при делегировании: его текущее, если
  // отправитель тоже там состоит; null — как раньше, активное у отправителя.
  readonly resolveDelegatedInboxWorkspace?: (ownerUserId: string, actorUserId: string) => Promise<string | null>;
  readonly sendNotification: SendAgentTelegramNotification;
  readonly client: TelegramClient;
  readonly idGen: () => string;
  readonly shortIdGen: () => string;
  readonly appUrl: string;
  // Источник времени для срока по умолчанию. Необязателен — прод берёт системные часы;
  // тесты подставляют фиксированную дату, иначе «конец недели» плавал бы по дню прогона.
  readonly now?: () => Date;
  // AI-перефраз сообщения в задачи (простой/быстрый compose pass-1). Best-effort: если
  // диспетчер офлайн / job упал / таймаут — конструктор откатывается на ручной флоу.
  readonly enqueueAiPromptJob: EnqueueAiPromptJob;
  readonly waitForAiPromptJob: WaitForAiPromptJob;
  readonly uploadAttachment?: UploadTaskAttachment;
  readonly updateTask?: UpdateTask;
  readonly moveTask?: Pick<MoveTask, 'execute'>;
  // Оригинал сообщения — первым комментарием созданной задачи (см. postOriginalComment).
  readonly createTaskComment: Pick<CreateTaskComment, 'execute'>;
  // Проверка сегментов-дополнений (existingTaskId). Опционально: без него такие сегменты
  // деградируют в обычные новые задачи.
  readonly tasks?: Pick<TaskRepository, 'getById'>;
  // Выбор пространства для задач без проекта (см. resolveDraftWorkspace): бот решает сам, а
  // не может — спрашивает кнопками. Опционально: без него «Входящие» берутся в активном
  // пространстве автора, как раньше.
  readonly workspaces?: ComposerWorkspaceDeps;
  // Выбор подходящего пространства на таймауте авто-создания, когда человек не нажал кнопку.
  readonly llm?: GenerateLlmText;
  // Проекты рабочей группы (db/189): задачи из группы ставятся только в них. Пусто — без
  // ограничения (все проекты, как раньше). Необязательно.
  readonly groupProjects?: {
    allowedProjectIds(chatId: number): Promise<readonly string[]>;
    // Активная группа обычного режима (db/190): её название — в пометку «из группы» задачи.
    standardGroupInfo?(chatId: number): Promise<{ readonly title: string | null } | null>;
  };
  // Пометка «задача из группы» на созданной задаче (db/190).
  readonly groupOrigins?: { setGroupOrigin(taskId: string, origin: TaskGroupOrigin): Promise<void> };
};

// Пространство задач черновика без проекта — для карточки и создания.
//  off      — решать нечего: нет задач без проекта, нет пространств или черновик старый
//             (тогда «Входящие» в активном пространстве автора, как раньше);
//  decided  — current известно (выбрано, вычислено или пространство единственное);
//  pending  — бот не решил, ждём кнопку.
export type WorkspaceView = {
  readonly mode: 'off' | 'decided' | 'pending';
  readonly current: WorkspaceOption | null;
  // Из чего можно выбрать (с учётом ответственного задачи без проекта).
  readonly options: readonly WorkspaceOption[];
  // Пространств у автора больше одного — показываем строку и кнопку «Пространство».
  readonly multiple: boolean;
  // Справочник пространств временно недоступен — при авто-создании нужно повторить тик позже,
  // а не парковать черновик навсегда.
  readonly transientError?: boolean;
};

// Одна ссылка блока «Связанные задачи» в комментарии-оригинале.
export type RelatedTaskLink = {
  readonly taskId: string;
  readonly projectId: string;
  readonly label: string;
};

export type Card = { readonly text: string; readonly replyMarkup?: InlineKeyboardMarkup };

export type AttachmentResult = { readonly attached: number; readonly failed: number };

export type AttachmentDownloadCache = Map<string, Promise<TelegramDownloadedFile | null>>;

export type TelegramMessageIngestOptions = {
  readonly sourceKey?: string | null;
  readonly sourceMessageId?: number;
  readonly sourceThreadId?: number | null;
  // The Telegram transport only waits until the draft is durable. AI enrichment continues in
  // the background, so polling/webhook acknowledgements never depend on a long-running job.
  readonly background?: boolean;
  // Сообщение — ответ на другое сообщение чата. Только тогда ИИ может дописать его в уже
  // существующую задачу (existingTaskId); обычное сообщение всегда даёт новые задачи.
  readonly reply?: boolean;
  // Задачу ставят ответом на сообщение, не привязанное к задаче (алерт другого бота, реплика
  // коллеги): это сообщение уходит в комментарий созданной задачи как контекст.
  readonly replyContext?: TelegramReplyContext | null;
  // Id сообщения, на которое ответили: если из него уже сделали задачу, новая встаёт в тот же
  // контекст — проект, ответственный, колонка (см. replyDefaults).
  readonly replyToMessageId?: number;
};

// Чем заполнить задачу из ответа, если сам текст этого не называет (см. replyDefaults).
export type ReplyDefaults = {
  readonly projectId: string | null;
  readonly assigneeUserId: string | null;
  readonly status: VisibleKanbanStatus | null;
};

export type ManualFlowExtras = {
  readonly replyContext?: TelegramReplyContext | null;
  readonly defaults?: ReplyDefaults | null;
  // Строка над карточкой: почему черновик собран без ИИ.
  readonly notice?: string | null;
};
