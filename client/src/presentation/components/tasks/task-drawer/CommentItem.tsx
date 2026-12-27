import { mergedFromCaption } from '@/domain/task/mergeLabel';
import * as React from 'react';
import { memo, Suspense, useMemo, useRef, useState } from 'react';
import { CornerDownRight, Download, FileText, Languages, Pencil, Reply } from 'lucide-react';
import { CommentAcknowledgement } from '../CommentAcknowledgement';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { TaskAttachment } from '@/domain/task/TaskAttachment';
import type { TaskComment } from '@/domain/task/TaskComment';
import type { ProjectMember } from '@/domain/project/ProjectMembership';
import { useContainer } from '@/infrastructure/di/container';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { CommentActionsMenu } from '@/presentation/components/tasks/CommentActionsMenu';
import { useCommentGestures } from '@/presentation/hooks/useCommentGestures';
import { getInitials } from '@/presentation/layout/projectIcons';
import { CommentBody } from '../CommentBody';
import { ClaudeIcon } from '../ClaudeIcon';
import { TranslateToggleButton } from '@/presentation/components/translation/TranslateToggleButton';
import { AttachmentLightbox } from '@/presentation/components/attachments/AttachmentLightbox';
import { formatBytes, isImageFile } from '@/presentation/components/attachments/files';
import { toMentionMembers, formatCommentTime, agentMeta } from './commentFormat';
import { RichTextEditor } from './lazyRichTextEditor';

function CommentItemImpl({
  projectId,
  taskId,
  comment,
  members,
  membersById,
  onUpdated,
  onDeleted,
  onReply,
  replyParent,
  onNavigateToComment,
  frozen = false,
}: {
  projectId: string;
  taskId: string;
  comment: TaskComment;
  // Участники проекта — для резолва автора комментария по ownerUserId (имя + аватар).
  members: readonly ProjectMember[];
  // Предсобранная карта userId -> ProjectMember (O(1) вместо O(M) find на каждый комментарий).
  membersById?: ReadonlyMap<string, ProjectMember>;
  onUpdated: (updated: TaskComment) => void;
  onDeleted: (id: string) => void;
  // Ответ/цитата (db/080).
  onReply?: (commentId: string, authorName: string, quotedText: string | null) => void;
  replyParent?: TaskComment | null;
  onNavigateToComment?: (commentId: string, quotedText?: string | null) => void;
  // Задача на утверждении и юзер её не принимает: правка/удаление коммента вернут 409,
  // поэтому ряд действий не рисуем вовсе. Читать тред при этом можно.
  frozen?: boolean;
}): React.ReactElement {
  const { taskRepository, translationRepository } = useContainer();
  const bodyRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<TaskAttachment | null>(null);
  const [translatedBody, setTranslatedBody] = useState<string | null>(null);

  const enterEdit = (): void => {
    setTranslatedBody(null);
    setDraft(comment.body);
    setEditing(true);
  };
  const cancel = (): void => {
    setDraft(comment.body);
    setEditing(false);
  };

  const save = async (): Promise<void> => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      toast.error('Комментарий не может быть пустым');
      return;
    }
    if (trimmed === comment.body.trim()) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const updated = await taskRepository.updateComment(projectId, taskId, comment.id, trimmed);
      // Сервер на update возвращает комментарий без вложений — сохраняем текущие.
      onUpdated({ ...updated, attachments: comment.attachments });
      setEditing(false);
    } catch (e) {
      toast.error(`Не удалось сохранить: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const confirm = useConfirm();
  const remove = async (): Promise<void> => {
    if (!(await confirm({ description: 'Удалить комментарий?', confirmLabel: 'Удалить', destructive: true }))) return;
    try {
      await taskRepository.deleteComment(projectId, taskId, comment.id);
      onDeleted(comment.id);
    } catch (e) {
      toast.error(`Не удалось удалить: ${(e as Error).message}`);
    }
  };

  // Esc внутри редактора → отмена правки (capture на обёртке, редактор Esc не отдаёт).
  const handleWrapperKeyDownCapture = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };
  // Кандидаты в @-упоминания — строим только в режиме редактирования, не на каждый рендер ленты.
  const mentionMembers = useMemo(
    () => (editing ? toMentionMembers(members.filter((m) => m.userId !== comment.ownerUserId)) : []),
    [editing, members, comment.ownerUserId],
  );

  const isEdited = comment.updatedAt.getTime() - comment.createdAt.getTime() > 1500;
  // Автор резолвится по ownerUserId через участников проекта (в совместных проектах
  // комментарии пишут разные люди). Фолбэк — текущий юзер (свой коммент в inbox,
  // где members может не успеть загрузиться) или «—» для вышедших из проекта.
  const { user } = useCurrentUser();
  const isAgent = comment.actorKind === 'agent';
  const isSystem = comment.actorKind === 'system';
  const findMember = (userId: string): ProjectMember | undefined =>
    membersById ? membersById.get(userId) : members.find((m) => m.userId === userId);
  const author = findMember(comment.ownerUserId)?.user ?? null;
  const displayName =
    author?.displayName ??
    (user && comment.ownerUserId === user.id ? user.displayName : '—');
  const avatarUrl =
    author?.avatarUrl ?? (user && comment.ownerUserId === user.id ? user.avatarUrl : null);
  const initials = getInitials(displayName);

  // Имя автора родительского коммента — для баннера «в ответ …» (db/080).
  const replyParentName = replyParent
    ? (findMember(replyParent.ownerUserId)?.user.displayName ??
      (user && replyParent.ownerUserId === user.id ? user.displayName : '—'))
    : null;
  // Клик «Ответить»: если внутри тела ЭТОГО коммента есть выделение — берём его как цитату.
  const handleReplyClick = (): void => {
    const sel = window.getSelection();
    const text = sel && !sel.isCollapsed ? sel.toString().trim() : '';
    const within = !!(
      sel &&
      sel.anchorNode &&
      bodyRef.current &&
      bodyRef.current.contains(sel.anchorNode)
    );
    onReply?.(comment.id, displayName, within && text ? text : null);
  };

  // Телефон: свайп вправо — ответить, долгое нажатие — меню действий (ряд кнопок у имени
  // на тач-экранах скрыт, как в Telegram/Claude). Замороженный тред жестов не принимает.
  const [menuOpen, setMenuOpen] = useState(false);
  const gestures = useCommentGestures({
    onReply: onReply && !frozen ? handleReplyClick : undefined,
    onLongPress: frozen ? undefined : () => setMenuOpen(true),
    disabled: editing,
  });

  // Лента без линий (как в приложении Claude): ни рамок, ни линии-коннектора между
  // аватарами — комментарии разделяет только воздух space-y-4.
  return (
    <li
      id={`comment-${comment.id}`}
      className={cn(
        'group relative flex scroll-mbs-4 items-start gap-3 [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none]',
        // Snap back smoothly after release; while the finger drags, the row follows 1:1.
        gestures.offset === 0 && 'motion-safe:transition-[translate] motion-safe:duration-200',
      )}
      {...gestures.handlers}
      style={gestures.offset ? { translate: `${gestures.offset}px 0` } : undefined}
    >
      {gestures.offset > 0 && (
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute -start-9 inset-bs-1 grid size-7 place-items-center rounded-full text-muted-foreground transition-colors',
            gestures.armed && 'bg-primary text-primary-foreground',
          )}
          style={{ opacity: Math.min(1, gestures.offset / 56) }}
        >
          <Reply className="size-3.5" />
        </span>
      )}
      {isAgent ? (
        // Avatar заменён на «✻»-плашку — иконка Claude в peach-кружке, не путается с
        // юзер-аватаром Denis (он был источником путаницы в исходном issue).
        <div
          className="flex size-7 shrink-0 items-center justify-center rounded-full"
          style={{ background: 'var(--claude-peach)' }}
        >
          <ClaudeIcon className="pf-claude-agent-icon" />
        </div>
      ) : (
        <Avatar className="size-7 shrink-0">
          {avatarUrl ? <AvatarImage src={avatarUrl} alt={displayName} /> : null}
          <AvatarFallback className="text-[10px]">{initials}</AvatarFallback>
        </Avatar>
      )}
      <div className="min-w-0 flex-1">
        {/* Шапка строки коммента — высотой с аватар (min-h-7, items-center), чтобы ник/
            время были по центру относительно аватара (раньше items-baseline «ронял» аву). */}
        <div className="flex min-h-7 items-center gap-2">
          {/* Телефон: имя и время — в две строки (время под именем). В одну строку рядом
              с кнопками действий имя резалось до «Денис В…», а время переносилось. */}
          <div className="flex min-w-0 items-center gap-2 max-sm:flex-col max-sm:items-start max-sm:gap-0">
          {isAgent ? (
            // Notion-style: плоский комментарий без тонированной плиты; идентичность
            // агента — peach-аватар ✻ + имя цветом Claude + модель приглушённо.
            <span className="flex min-w-0 max-w-full items-baseline gap-1.5">
              <span className="pf-claude-agent-title truncate">
                {agentMeta(comment.agentName).name}
              </span>
              <span className="truncate text-2xs text-muted-foreground/70">
                {agentMeta(comment.agentName).sub}
              </span>
            </span>
          ) : isSystem ? (
            <span className="truncate rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">
              Система
            </span>
          ) : (
            <span className="max-w-full truncate text-sm font-medium">{displayName}</span>
          )}
          <span className="whitespace-nowrap text-2xs text-muted-foreground/70">
            {formatCommentTime(comment.createdAt)}
            {isEdited && <span className="ms-1 opacity-70">· изменён</span>}
          </span>
          {mergedFromCaption(comment.mergedFromLabel) && (
            <span className="max-w-full truncate text-2xs text-muted-foreground" title={mergedFromCaption(comment.mergedFromLabel) ?? undefined}>
              {mergedFromCaption(comment.mergedFromLabel)}
            </span>
          )}
          </div>
          {/* Действия — ровный ряд size-6 кнопок (карандаш + три точки). Удаление
              переехало в меню три-точки. Native title — подпись при наведении.
              На задаче в очереди приёмки ряда нет: тред заморожен.
              На сенсорных экранах наведения нет: ряд виден всегда (раньше кнопки были
              прозрачными, но нажимались и занимали место у имени), на телефоне — 40px. */}
          <div
            className={cn(
              'ms-auto flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100',
              frozen && 'hidden',
            )}
          >
            {onReply && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 [@media(hover:none)]:hidden"
                // onMouseDown (не onClick): успеваем считать выделение ДО его схлопывания.
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleReplyClick();
                }}
                aria-label="Ответить"
                title="Ответить (выдели текст для цитаты)"
              >
                <Reply className="size-3 max-sm:size-4" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 [@media(hover:none)]:hidden"
              onClick={enterEdit}
              aria-label="Редактировать"
              title="Редактировать"
            >
              <Pencil className="size-3 max-sm:size-4" />
            </Button>
            <CommentActionsMenu
              projectId={projectId}
              taskId={taskId}
              comment={comment}
              onDelete={() => void remove()}
              onReply={onReply ? handleReplyClick : undefined}
              onEdit={enterEdit}
              menuOpen={menuOpen}
              onMenuOpenChange={setMenuOpen}
              // Тач: кнопка невидима (меню открывает долгое нажатие), но остаётся якорем.
              triggerClassName="[@media(hover:none)]:pointer-events-none [@media(hover:none)]:size-px [@media(hover:none)]:overflow-hidden"
            />
          </div>
        </div>
        {/* Баннер «в ответ …» (db/080): клик → прокрутка+подсветка исходного коммента
            (и точечно — процитированного фрагмента). Приятная заливка. */}
        {comment.replyToCommentId && (
          <button
            type="button"
            onClick={() => onNavigateToComment?.(comment.replyToCommentId as string, comment.quotedText)}
            className="mbs-1 flex max-w-full items-center gap-1.5 rounded-lg bg-primary/[0.07] px-2 py-1 text-start text-xs text-muted-foreground transition-colors hover:bg-primary/[0.12]"
            title="Перейти к исходному комментарию"
          >
            <CornerDownRight className="size-3 shrink-0 text-primary/70" />
            <span className="truncate">
              в ответ <span className="font-medium text-foreground/80">{replyParentName ?? '…'}</span>
              {comment.quotedText ? <span className="text-muted-foreground/80">: «{comment.quotedText}»</span> : null}
            </span>
          </button>
        )}
        {editing ? (
          // WYSIWYG-правка комментария. Enter — сохранить, Shift+Enter — перенос,
          // Esc — отмена (capture). blur-save с no-op-guard внутри save() (если не менялось).
          <div className="mbs-0.5" onKeyDownCapture={handleWrapperKeyDownCapture}>
            <Suspense fallback={<div className="text-sm leading-snug">{draft}</div>}>
              <RichTextEditor
                variant="comment"
                value={draft}
                onChange={setDraft}
                onSubmit={() => void save()}
                onBlur={() => void save()}
                members={mentionMembers}
                autoFocus
                disabled={saving}
                className="text-sm leading-snug"
              />
            </Suspense>
          </div>
        ) : (
          <>
            <div className="mbs-0.5" ref={bodyRef}>
              {translatedBody !== null ? (
                <div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
                  <div className="mbe-1 flex items-center gap-1 text-2xs text-muted-foreground">
                    <Languages className="size-3 shrink-0" />
                    <span>Переведено</span>
                  </div>
                  <CommentBody body={translatedBody} />
                </div>
              ) : (
                <CommentBody body={comment.body} />
              )}
            </div>
            {comment.body.trim().length > 0 && (
              <div className="mbs-0.5 flex items-center">
                <TranslateToggleButton
                  compact
                  sourceText={comment.body}
                  showingTranslated={translatedBody !== null}
                  onTranslatedChange={setTranslatedBody}
                  onTranslate={(targetLocale) =>
                    translationRepository.translateTaskContent({
                      projectId,
                      taskId,
                      targetLocale,
                      commentId: comment.id,
                    })
                  }
                  className="-ms-1.5"
                />
              </div>
            )}
          </>
        )}
        <CommentAcknowledgement projectId={projectId} comment={comment} />
        {comment.attachments.length > 0 && (
          <div className="mbs-1.5 flex flex-wrap gap-1.5">
            {comment.attachments.map((att) =>
              isImageFile(att.mimeType, att.filename) ? (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => setPreview(att)}
                  className="size-14 overflow-clip rounded-lg bg-muted"
                  aria-label={`Открыть ${att.filename}`}
                >
                  <img src={att.url} alt={att.filename} loading="lazy" className="size-full object-cover" />
                </button>
              ) : (
                <a
                  key={att.id}
                  href={att.url}
                  download={att.filename}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-muted/70 px-2 py-1 text-2xs hover:bg-muted"
                >
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="max-w-[140px] truncate">{att.filename}</span>
                  <span className="text-muted-foreground">{formatBytes(att.sizeBytes)}</span>
                  <Download className="size-3 shrink-0 text-muted-foreground" />
                </a>
              ),
            )}
          </div>
        )}
      </div>
      <AttachmentLightbox attachment={preview} attachments={comment.attachments} onClose={() => setPreview(null)} />
    </li>
  );
}

export const CommentItem = memo(CommentItemImpl);
