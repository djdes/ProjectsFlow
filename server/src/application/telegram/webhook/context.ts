import type { AcceptAndMergeTaskPr } from '../../approval-summary/AcceptAndMergeTaskPr.js';
import type { ConfirmCloseProposal } from '../../close-proposal/ConfirmCloseProposal.js';
import type { DismissCloseProposal } from '../../close-proposal/DismissCloseProposal.js';
import type { SendWorkspacePersonalDigest } from '../../digest/SendWorkspacePersonalDigest.js';
import type {
  DispatchCommentNotifications,
} from '../../notifications/DispatchCommentNotifications.js';
import type { ProjectMemberRepository } from '../../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../../project/ProjectRepository.js';
import type { AttachmentStorage } from '../../task/AttachmentStorage.js';
import type { CreateTaskComment } from '../../task/CreateTaskComment.js';
import type { DeleteTask } from '../../task/DeleteTask.js';
import type { MaybeReopenForClarification } from '../../task/MaybeReopenForClarification.js';
import type { MoveTask } from '../../task/MoveTask.js';
import type { TaskAttachmentRepository } from '../../task/TaskAttachmentRepository.js';
import type { TaskRepository } from '../../task/TaskRepository.js';
import type { UserRepository } from '../../user/UserRepository.js';
import type { TelegramComposerService } from '../composer/TelegramComposerService.js';
import type { ManageTelegramWorkGroups } from '../ManageTelegramWorkGroups.js';
import type { PairTelegramAccount } from '../PairTelegramAccount.js';
import { PendingReplyComments } from '../replyCommentTarget.js';
import type { SyncTelegramGroupMembers } from '../SyncTelegramGroupMembers.js';
import type { TelegramClient } from '../TelegramClient.js';
import type { TelegramGroupOnboarding } from '../TelegramGroupOnboarding.js';
import type { TelegramGroupOwnerRepository } from '../TelegramGroupOwnerRepository.js';
import type { TelegramMessageTaskRepository } from '../TelegramMessageTaskRepository.js';
import type { TelegramRalphQuestionRepository } from '../TelegramRalphQuestionRepository.js';
import type {
  TelegramDraftAttachment,
  TelegramTaskDraftRepository,
} from '../TelegramTaskDraftRepository.js';
import type { TelegramTaskMessageRepository } from '../TelegramTaskMessageRepository.js';
import type { VoiceTranscriber } from '../VoiceTranscriber.js';
import type { TelegramMessage } from './types.js';

export type Deps = {
  readonly pairing?: PairTelegramAccount;
  readonly users: UserRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  // Черновики по sourceKey: правка сообщения не создаёт второй черновик поверх уже существующего.
  readonly drafts: Pick<TelegramTaskDraftRepository, 'findBySourceKey'>;
  readonly projects: ProjectRepository;
  readonly attachments: TaskAttachmentRepository;
  readonly attachmentStorage: Pick<AttachmentStorage, 'read'>;
  readonly client: TelegramClient;
  readonly appUrl: string;
  // Signs task attachment URLs because Telegram fetches them without an app session.
  readonly signingSecret: string;
  readonly botUsername: string | null;
  // Reply→ralph-answer ветка. См. spec telegram-reply-to-ralph-answer.md.
  readonly ralphQuestionMessages: TelegramRalphQuestionRepository;
  // Reply→обычный комментарий: маппинг task-сообщений бота → задача (db/049).
  readonly taskMessages: TelegramTaskMessageRepository;
  // Reply на сообщение со списком задач (сводки, «На утверждении», db/160) → комментарий к
  // задаче из него. Отсутствие — reply на сводку отвечает подсказкой, как раньше.
  readonly messageTasks?: Pick<TelegramMessageTaskRepository, 'listByMessage' | 'attach'>;
  // Привязка группового чата к владельцу (db/099) — для гибрид-маршрутизации задач из групп.
  readonly groupOwners: TelegramGroupOwnerRepository;
  // Рабочие группы пространства (db/181): привязка по коду из deep link, «чья группа», переезд
  // группы на новый id. Без них группы ведут себя как раньше.
  readonly workGroups?: Pick<ManageTelegramWorkGroups, 'bindFromCode' | 'resolveChat' | 'migrateChat'> &
    Partial<Pick<ManageTelegramWorkGroups, 'handleBotAdded' | 'handleBotRemoved' | 'chooseDraftWorkspace' | 'decideTransferFromTelegram'>>;
  // Участники рабочих групп (db/191): авторы сообщений, вступления/выходы, права бота.
  readonly groupMembers?: Pick<
    SyncTelegramGroupMembers,
    'recordMessageAuthor' | 'handleMemberUpdate' | 'handleBotRightsChanged'
  >;
  // Подключение людей, написавших задачу в рабочей группе (нет аккаунта или вне пространства).
  readonly onboarding?: Pick<
    TelegramGroupOnboarding,
    'prompt' | 'handlePrivateStart' | 'handleJoinCallback' | 'completeAfterPairing'
  >;
  readonly isWorkspaceMember?: (workspaceId: string, userId: string) => Promise<boolean>;
  // Пауза перед приветствием, когда бота добавили в группу: если за это время группу подключили
  // кнопкой (тот же Telegram шлёт /start с кодом), приветствие не нужно. По умолчанию 3 с.
  readonly greetingDelayMs?: number;
  readonly createComment: CreateTaskComment;
  // Инлайн «✅ Завершить» / «↩️ Отменить» на задачных уведомлениях (nd:/nu: callback).
  readonly moveTask: MoveTask;
  // Инлайн «🔀 Принять и смержить PR» на уведомлении о задаче на утверждении (am: callback).
  readonly acceptAndMergeTaskPr?: Pick<AcceptAndMergeTaskPr, 'execute'>;
  readonly deleteTask: Pick<DeleteTask, 'execute'>;
  readonly sendPersonalDigestPage: (workspaceId: string, userId: string, chatId: number, messageId: number) => ReturnType<SendWorkspacePersonalDigest['execute']>;
  // Инлайн «✅ Закрыть» / «✕ Не она» на предложениях закрыть (pd:/px: callback, db/101).
  readonly confirmCloseProposal: ConfirmCloseProposal;
  readonly dismissCloseProposal: DismissCloseProposal;
  // Рассылка email+TG участникам по комментарию (как HTTP-роут). Best-effort.
  readonly dispatchCommentNotifications: DispatchCommentNotifications;
  // Конструктор задач (+проект текст @ответственный) + обработка его кнопок.
  readonly composer: TelegramComposerService;
  // Bare voice messages in a linked work group are transcribed and enter the same task composer.
  // Optional so deployments without a speech provider keep the previous mention-only behavior.
  readonly voiceTranscriber?: VoiceTranscriber;
  readonly maybeReopenForClarification: MaybeReopenForClarification;
  // Live-обновление UI после auto-create комментария / auto-return статуса.
  // Best-effort — webhook не блокирует ответ на SSE.
  readonly notifyTaskChanged: (projectId: string) => void;
  readonly notifyCommentAdded: (
    projectId: string,
    taskId: string,
    commentId: string,
    ownerUserId: string,
    actorKind?: 'user' | 'agent' | 'system',
    agentName?: string | null,
  ) => void;
  readonly notifyStatusChanged: (
    projectId: string,
    taskId: string,
    oldStatus: string,
    newStatus: string,
    actorUserId: string,
  ) => void;
};

export type MediaGroupBuffer = {
  message: TelegramMessage;
  attachments: Map<
    string,
    { readonly attachment: TelegramDraftAttachment; readonly messageId: number }
  >;
  timer: ReturnType<typeof setTimeout>;
  waiters: Array<{ readonly resolve: () => void; readonly reject: (error: unknown) => void }>;
};

// Состояние вебхука (живёт столько же, сколько экземпляр HandleTelegramWebhook).
export type Ctx = {
  readonly deps: Deps;
  readonly mediaGroups: Map<string, MediaGroupBuffer>;
  readonly processedVoiceSources: Map<string, number>;
  // sourceKey сообщений, правка которых уже запустила обработку (см. handleEditedMessage).
  readonly processedEditSources: Set<string>;
  // Комментарии к сводке, ждущие выбора задачи кнопкой (rc:<id>:<n>).
  readonly pendingReplyComments: PendingReplyComments;
  // Группы, только что подключённые кодом: им приветствие «как меня подключить» не нужно.
  readonly recentlyBoundChats: Map<number, number>;
};

export function createWebhookContext(deps: Deps): Ctx {
  return {
    deps,
    mediaGroups: new Map(),
    processedVoiceSources: new Map(),
    processedEditSources: new Set(),
    pendingReplyComments: new PendingReplyComments(),
    recentlyBoundChats: new Map(),
  };
}
