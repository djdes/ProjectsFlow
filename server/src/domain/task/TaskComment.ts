// Тип актора-автора комментария. См. spec comment-actor-kind.md.
//   'user'   — реальный человек через session/cookie endpoint.
//   'agent'  — автомат через /agent/* bearer agent-token (Ralph-диспетчер/воркер).
//   'system' — внутренние авто-действия сервера (миграции, авто-уведомления). Пока не используется.
export type TaskCommentActorKind = 'user' | 'agent' | 'system';

// Известные agent-name (расширяемо строкой — для будущих агентов без миграции).
// UI маппит на читаемый title. NULL для actorKind != 'agent'.
export type KnownAgentName =
  | 'ralph-dispatcher'
  | 'ralph-worker'
  | 'ralph-grillme'
  | 'ralph-verify';

// Режим адресации уведомления, выбранный автором в композере. См. db/047.
//   'all'      — уведомить всех участников (по их персональным prefs).
//   'selected' — только выбранных (подмножество).
//   'none'     — никого.
export type CommentNotifyMode = 'all' | 'selected' | 'none';

export type TaskComment = {
  readonly id: string;
  readonly taskId: string;
  readonly ownerUserId: string;
  readonly body: string;
  readonly actorKind: TaskCommentActorKind;
  readonly agentName: string | null;
  // Режим адресации уведомления (для меню ⋮ «Кто уведомлён»). DEFAULT 'all'.
  readonly notifyMode: CommentNotifyMode;
  // Ответ/цитата (db/080). replyToCommentId — id коммента, на который отвечают (и обычный
  // ответ, и цитата); quotedText — выделенный фрагмент исходного коммента (только цитата),
  // иначе NULL.
  readonly replyToCommentId: string | null;
  readonly quotedText: string | null;
  // Перенесён из задачи-дубля при слиянии (db/195): id и подпись «из задачи «…»».
  // Опционально: фейки и старые места создания комментариев его не заполняют.
  readonly mergedFromTaskId?: string | null;
  readonly mergedFromLabel?: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
};
