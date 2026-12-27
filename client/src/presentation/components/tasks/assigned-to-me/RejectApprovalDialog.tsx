import { useEffect, useId, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useContainer } from '@/infrastructure/di/container';
import type { Task } from '@/domain/task/Task';
import type { TaskComment } from '@/domain/task/TaskComment';
import { CommentBody } from '../CommentBody';
import { isRalphConversationComment } from '../RalphQuestionControls';
import type { SharedMember } from '@/application/project/ProjectRepository';

// Диалог возврата работы из приёмки: причина обязательна. Кнопка неактивна, пока поле
// пустое, — правило видно сразу, а не после отказа сервера.
// Приложенный к возврату файл + его превью. blob-URL живёт ровно столько, сколько открыт
// диалог, и отзывается при снятии — иначе утечёт (и, как в BUG E, может утащить за собой
// мёртвую ссылку в чужую разметку).
type RejectFile = { id: string; file: File; previewUrl: string | null };

export function RejectApprovalDialog({
  task,
  members = [],
  onCancel,
  onSubmit,
}: {
  task: Pick<Task, 'id' | 'projectId' | 'assignee'> | null;
  members?: readonly SharedMember[];
  onCancel: () => void;
  onSubmit: (comment: string, files: readonly File[], replyToCommentId: string | null) => Promise<void>;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const [comment, setComment] = useState('');
  const [files, setFiles] = useState<RejectFile[]>([]);
  const [recent, setRecent] = useState<readonly TaskComment[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const saving = useRef(false);
  const previewUrls = useRef(new Set<string>());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const messageId = useId();
  const taskId = task?.id;
  const projectId = task?.projectId;

  useEffect(() => {
    if (!taskId || !projectId) return;
    let cancelled = false;
    void taskRepository.listComments(projectId, taskId).then((comments) => {
      if (!cancelled) setRecent(comments.filter((c) => !isRalphConversationComment(c)).slice(-3));
    }).catch(() => {
      if (!cancelled) setHistoryError(true);
    });
    return () => { cancelled = true; };
  }, [projectId, taskId, taskRepository]);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const addFiles = (list: FileList | readonly File[]): void => {
    const picked = [...list].map((file) => {
      const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
      if (previewUrl) previewUrls.current.add(previewUrl);
      return { id: crypto.randomUUID(), file, previewUrl };
    });
    setFiles((prev) => [...prev, ...picked]);
  };

  const removeFile = (id: string): void => {
    const url = files.find((file) => file.id === id)?.previewUrl;
    if (url) {
      URL.revokeObjectURL(url);
      previewUrls.current.delete(url);
    }
    setFiles((prev) => prev.filter((file) => file.id !== id));
  };

  // Ctrl+V со скриншотом: главный способ приложить картинку — прицельно берём только
  // файлы, чтобы обычная вставка текста работала как раньше.
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>): void => {
    const pasted = [...e.clipboardData.files];
    if (pasted.length === 0) return;
    e.preventDefault();
    addFiles(pasted);
  };

  const trimmed = comment.trim();
  const submit = async (): Promise<void> => {
    if (saving.current || !trimmed) return;
    saving.current = true;
    setSubmitting(true);
    try {
      await onSubmit(trimmed, files.map((file) => file.file), recent?.at(-1)?.id ?? null);
    } finally {
      saving.current = false;
      setSubmitting(false);
    }
  };
  return (
    <Dialog open={task !== null} onOpenChange={(open) => !open && !saving.current && onCancel()}>
      <DialogContent
        className="sm:max-w-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(titleId)?.focus();
        }}
      >
        <DialogHeader id={titleId} tabIndex={-1} className="outline-none">
          <DialogTitle>Вернуть в работу</DialogTitle>
          <DialogDescription>Ответственный получит комментарий и уведомление о возврате.</DialogDescription>
        </DialogHeader>
        <section aria-label="Последняя переписка" className="space-y-2">
          <h3 className="text-sm font-medium">Последняя переписка</h3>
          {recent?.length ? (
            <ol className="max-h-[24dvh] space-y-1.5 overflow-y-auto overscroll-contain">
              {[...recent].reverse().map((entry) => {
                const author = entry.actorKind === 'user'
                  ? members.find((member) => member.id === entry.ownerUserId)?.displayName
                    ?? (task?.assignee.userId === entry.ownerUserId ? task.assignee.displayName : 'Участник')
                  : entry.agentName ?? 'Система';
                return (
                  <li key={entry.id} className="min-w-0 rounded-lg bg-muted px-3 py-2">
                    <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                      <span className="font-medium">{author}</span>
                      <time dateTime={entry.createdAt.toISOString()} className="text-muted-foreground">
                        {entry.createdAt.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </time>
                    </div>
                    {entry.body && <CommentBody body={entry.body} className="text-sm [overflow-wrap:anywhere]" />}
                    {entry.attachments.map((file) => (
                      <a key={file.id} href={file.url} target="_blank" rel="noreferrer" className="block text-sm text-primary-ink underline [overflow-wrap:anywhere]">
                        {file.filename}
                      </a>
                    ))}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              {historyError ? 'Не удалось загрузить переписку' : recent ? 'Комментариев пока нет' : 'Загружаем переписку…'}
            </p>
          )}
        </section>
        <div className="space-y-1.5">
          <label htmlFor={messageId} className="block text-sm font-medium">Сообщение о возврате</label>
          <textarea
            id={messageId}
            value={comment}
            disabled={submitting}
            onChange={(e) => setComment(e.target.value)}
            onPaste={handlePaste}
            rows={3}
            maxLength={4000}
            placeholder="Что нужно доделать?"
            className="block w-full resize-none rounded-md border border-input bg-field px-3 py-2 text-base outline-none ring-primary/40 placeholder:text-muted-foreground/60 focus:ring-2 sm:text-sm"
          />
        </div>

        {files.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {files.map((f) => (
              <div key={f.id} className="group relative">
                {f.previewUrl ? (
                  <img
                    src={f.previewUrl}
                    alt={f.file.name}
                    className="size-16 rounded-md border object-cover"
                  />
                ) : (
                  <div className="grid size-16 place-items-center rounded-md border px-1 text-center text-2xs leading-tight text-muted-foreground">
                    <span className="line-clamp-3 break-all">{f.file.name}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removeFile(f.id)}
                  disabled={submitting}
                  aria-label={`Убрать ${f.file.name}`}
                  className="absolute -end-1.5 -inset-bs-1.5 grid size-5 place-items-center rounded-full border bg-card text-muted-foreground shadow-sm transition-opacity hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={submitting}
            className="gap-1.5"
          >
            <Paperclip className="size-4" />
            Файл
          </Button>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onCancel} disabled={submitting}>
              Отмена
            </Button>
            <Button
              disabled={trimmed.length === 0}
              loading={submitting}
              onClick={() => void submit()}
            >
              Вернуть в работу
            </Button>
          </div>
        </DialogFooter>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
