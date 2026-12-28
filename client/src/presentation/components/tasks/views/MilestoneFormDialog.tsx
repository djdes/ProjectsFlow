import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  MILESTONE_KINDS,
  MILESTONE_KIND_LABELS,
  MILESTONE_STATUSES,
  MILESTONE_STATUS_LABELS,
  type MilestoneKind,
  type MilestoneStatus,
  type MilestoneWithProgress,
} from '@/domain/milestone/Milestone';
import type {
  CreateMilestoneInput,
  UpdateMilestoneInput,
} from '@/application/milestone/MilestoneRepository';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  milestone: MilestoneWithProgress | null;
  onSave: (
    data: CreateMilestoneInput & UpdateMilestoneInput,
    milestoneId: string | null,
  ) => Promise<void>;
  onDelete?: (milestoneId: string) => Promise<void>;
};

export function MilestoneFormDialog({
  open,
  onOpenChange,
  milestone,
  onSave,
  onDelete,
}: Props): React.ReactElement {
  const isEdit = milestone !== null;
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<MilestoneKind>('milestone');
  const [status, setStatus] = useState<MilestoneStatus>('active');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(milestone?.title ?? '');
    setDescription(milestone?.description ?? '');
    setKind(milestone?.kind ?? 'milestone');
    setStatus(milestone?.status ?? 'active');
    setStartDate(milestone?.startDate ?? '');
    setDueDate(milestone?.dueDate ?? '');
    setIsPublic(milestone?.isPublic ?? false);
    setError(null);
    setConfirmDelete(false);
  }, [open, milestone]);

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Введите название');
      return;
    }
    if (startDate && dueDate && startDate > dueDate) {
      setError('Дата начала не может быть позже даты завершения');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          title: trimmed,
          description: description.trim() || null,
          kind,
          status,
          startDate: startDate || null,
          dueDate: dueDate || null,
          isPublic,
        },
        milestone?.id ?? null,
      );
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message || 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!milestone || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await onDelete(milestone.id);
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message || 'Не удалось удалить');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? 'Редактировать релиз' : 'Новый релиз или спринт'}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="pf-milestone-title" className="text-xs font-medium text-muted-foreground">
              Название
            </label>
            <Input
              id="pf-milestone-title"
              autoFocus
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например, Релиз 2.0 или Спринт 14"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Тип</span>
              <div className="grid grid-cols-2 overflow-clip rounded-md border border-border">
                {MILESTONE_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={cn(
                      'h-8 px-2 text-xs transition-colors',
                      kind === k
                        ? 'bg-active font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-hover hover:text-foreground',
                    )}
                  >
                    {MILESTONE_KIND_LABELS[k]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="pf-milestone-status" className="text-xs font-medium text-muted-foreground">
                Статус
              </label>
              <select
                id="pf-milestone-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as MilestoneStatus)}
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                {MILESTONE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {MILESTONE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="pf-milestone-start" className="text-xs font-medium text-muted-foreground">
                Дата начала
              </label>
              <Input
                id="pf-milestone-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="pf-milestone-due" className="text-xs font-medium text-muted-foreground">
                Дата завершения
              </label>
              <Input
                id="pf-milestone-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="h-8 text-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pf-milestone-desc" className="text-xs font-medium text-muted-foreground">
              Описание
            </label>
            <textarea
              id="pf-milestone-desc"
              rows={3}
              maxLength={4000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Цели релиза и ключевые результаты…"
              className="flex min-h-[72px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-panel px-3 py-2.5">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">
                Публичная дорожная карта
              </span>
              <span className="block text-xs text-muted-foreground">
                Показывать этот релиз на опубликованной доске проекта
              </span>
            </span>
            <Switch checked={isPublic} onCheckedChange={setIsPublic} />
          </label>

          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pbs-1">
            {isEdit && onDelete ? (
              <Button
                type="button"
                variant={confirmDelete ? 'destructive' : 'ghost'}
                size="sm"
                loading={deleting}
                onClick={() => void handleDelete()}
                className={cn(!confirmDelete && 'text-destructive hover:text-destructive')}
              >
                <Trash2 className="size-3.5" />
                {confirmDelete ? 'Подтвердить удаление' : 'Удалить'}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                Отмена
              </Button>
              <Button type="submit" loading={saving}>
                {isEdit ? 'Сохранить' : 'Создать'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
