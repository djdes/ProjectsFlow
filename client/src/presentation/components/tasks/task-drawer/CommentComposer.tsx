import * as React from 'react';
import { Suspense, useRef, useState } from 'react';
import { FileText, Loader2, Paperclip, Send, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import type { TaskAttachment } from '@/domain/task/TaskAttachment';
import type { NotifyAudience, TaskComment } from '@/domain/task/TaskComment';
import type { ProjectMember } from '@/domain/project/ProjectMembership';
import { useContainer } from '@/infrastructure/di/container';
import { useCurrentUser } from '@/presentation/hooks/useCurrentUser';
import { useAwaitingReply } from '@/presentation/hooks/AwaitingReplyProvider';
import { NotifyAudienceControl } from '@/presentation/components/tasks/NotifyAudienceControl';
import { useCommentNotifyCandidates } from '@/presentation/hooks/useCommentNotifyCandidates';
import { defaultCommentAudience } from '@/domain/task/defaultCommentAudience';
import { CommentBody } from '../CommentBody';
import { isImageFile } from '@/presentation/components/attachments/files';
import { paceAppend } from '@/presentation/components/attachments/pace';
import type { PendingFile } from './types';
import { toMentionMembers } from './commentFormat';
import { RichTextEditor } from './lazyRichTextEditor';

// New-comment composer. WYSIWYG-редактор (RichTextEditor) с встроенными @-упоминаниями
// (mention сериализуется в literal `@DisplayName` — server потом распарсит и зарегает
// notification'ы). Enter — отправка, Shift+Enter — перенос строки. Превью использует
// CommentBody (read-view идентичен сохранённому markdown).
// =========================================================

export function CommentComposer({
  projectId,
  taskId,
  members,
  onCreated,
}: {
  projectId: string;
  taskId: string;
  members: readonly ProjectMember[];
  onCreated: (created: TaskComment) => void;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const { markAnswered } = useAwaitingReply();
  const { user: currentUser } = useCurrentUser();
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState(false);
  // Адресация уведомления: пока автор не выбрал сам — дефолт сервера (руководитель).
  const notifyCandidates = useCommentNotifyCandidates(projectId, taskId);
  const defaultAudience = defaultCommentAudience(notifyCandidates.candidates, null, currentUser?.id ?? null);
  const [chosenNotify, setNotify] = useState<NotifyAudience | null>(null);
  const notify = chosenNotify ?? defaultAudience;
  const [pending, setPending] = useState<PendingFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Кандидаты в @-упоминания — все участники кроме автора.
  const mentionMembers = toMentionMembers(members.filter((m) => m.userId !== currentUser?.id));

  const addFiles = (raw: FileList | File[]): void => {
    const list = Array.from(raw);
    if (list.length === 0) return;
    // Мало файлов — разом; от порога — порциями, чтобы декод превью не фризил UI (pace.ts).
    paceAppend(list, (chunk) => {
      setPending((prev) => [
        ...prev,
        ...chunk.map((file) => ({
          id: crypto.randomUUID(),
          file,
          previewUrl: isImageFile(file.type, file.name) ? URL.createObjectURL(file) : '',
        })),
      ]);
    });
  };
  const removeFile = (id: string): void => {
    setPending((prev) => {
      prev.filter((p) => p.id === id).forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
      return prev.filter((p) => p.id !== id);
    });
  };

  const submit = async (): Promise<void> => {
    const trimmed = body.trim();
    // Разрешаем отправку, если есть текст ИЛИ вложения.
    if ((trimmed.length === 0 && pending.length === 0) || submitting) return;
    setSubmitting(true);
    try {
      const created = await taskRepository.createComment(projectId, taskId, trimmed, notify, {
        attachmentCount: pending.length,
      });
      markAnswered(taskId);
      const uploaded: TaskAttachment[] = [];
      for (const pf of pending) {
        try {
          uploaded.push(
            await taskRepository.uploadCommentAttachment(projectId, taskId, created.id, pf.file),
          );
        } catch (err) {
          toast.error(`Не удалось загрузить ${pf.file.name}: ${(err as Error).message}`);
        }
      }
      onCreated({ ...created, attachments: uploaded });
      setBody('');
      pending.forEach((p) => p.previewUrl && URL.revokeObjectURL(p.previewUrl));
      setPending([]);
    } catch (e) {
      toast.error(`Не удалось отправить: ${(e as Error).message}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pf-field-capsule relative rounded-2xl bg-muted transition-shadow focus-within:ring-2 focus-within:ring-ring/25">
      {preview ? (
        <div className="min-h-[2.75rem] px-3 py-2">
          {body.trim().length > 0 ? (
            <CommentBody body={body} />
          ) : (
            <p className="text-sm text-muted-foreground/70">Нечего показывать</p>
          )}
        </div>
      ) : (
        <Suspense fallback={<div className="min-h-[2.75rem] px-3 py-2 text-sm">{body}</div>}>
          <RichTextEditor
            variant="comment"
            value={body}
            onChange={setBody}
            onSubmit={() => void submit()}
            members={mentionMembers}
            onPasteFiles={addFiles}
            disabled={submitting}
            placeholder="Комментарий…"
            className="min-h-[2.75rem] px-3 py-2 text-sm"
          />
        </Suspense>
      )}
      <div className="absolute end-1.5 inset-bs-1.5 flex gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="group/at size-8"
          onClick={() => fileInputRef.current?.click()}
          disabled={submitting}
          aria-label="Прикрепить файл"
        >
          <Paperclip className="size-4 motion-safe:transition-transform duration-150 group-hover/at:-rotate-12 group-hover/at:scale-110" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="group/send size-8 text-primary hover:text-primary disabled:text-muted-foreground"
          onClick={() => void submit()}
          disabled={submitting || (body.trim().length === 0 && pending.length === 0)}
          aria-label="Отправить"
        >
          {submitting ? (
            <Loader2 className="size-4 motion-safe:animate-spin" />
          ) : (
            <Send className="size-4 motion-safe:transition-transform duration-150 group-hover/send:-translate-y-0.5 group-hover/send:translate-x-0.5 group-active/send:scale-90" />
          )}
        </Button>
      </div>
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
      {pending.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pbe-1.5">
          {pending.map((pf) => (
            <span
              key={pf.id}
              className="inline-flex items-center gap-1 rounded-md bg-background/70 py-0.5 ps-1.5 pe-1 text-2xs"
            >
              {pf.previewUrl ? (
                <img src={pf.previewUrl} alt="" decoding="async" loading="lazy" className="size-4 rounded object-cover" />
              ) : (
                <FileText className="size-3.5 text-muted-foreground" />
              )}
              <span className="max-w-[120px] truncate">{pf.file.name}</span>
              <button
                type="button"
                onClick={() => removeFile(pf.id)}
                className="grid size-4 place-items-center rounded-full text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
                aria-label="Убрать"
              >
                <Trash2 className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-3 px-3 pbe-1.5 text-2xs">
        <button
          type="button"
          onClick={() => setPreview(false)}
          className={cn('transition-colors', preview ? 'text-muted-foreground hover:text-foreground' : 'font-medium text-foreground')}
        >
          Написать
        </button>
        <button
          type="button"
          onClick={() => setPreview(true)}
          className={cn('transition-colors', preview ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
        >
          Превью
        </button>
        <div className="ms-auto">
          <NotifyAudienceControl
            candidates={notifyCandidates.candidates}
            failed={notifyCandidates.failed}
            defaultAudience={defaultAudience}
            value={notify}
            onChange={setNotify}
            disabled={submitting}
          />
        </div>
      </div>
    </div>
  );
}
