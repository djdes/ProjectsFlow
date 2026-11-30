import { ArrowDown, Merge, MessageSquare } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { mergeLabel } from '@/domain/task/mergeLabel';
import type { MergeTaskInfo } from '@/presentation/hooks/useTaskMerge';

// Подтверждение слияния задач-дублей: «A → B», что произойдёт, «Объединить» / «Отмена».
export function MergeConfirmDialog({
  open,
  source,
  target,
  onConfirm,
  onOpenChange,
}: {
  open: boolean;
  source: MergeTaskInfo | null;
  target: MergeTaskInfo | null;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}): React.ReactElement {
  const a = source ? mergeLabel(source.description) : '';
  const b = target ? mergeLabel(target.description) : '';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden p-0 sm:max-w-md">
        <div className="flex flex-col items-center gap-3 px-6 pbe-3 pbs-7 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-primary/10 text-primary ring-8 ring-primary/[0.06]">
            <Merge className="size-5" />
          </span>
          <DialogTitle className="text-base font-semibold">Объединить задачи?</DialogTitle>
          <div className="flex w-full flex-col items-stretch gap-1">
            {source && <MiniCard task={source} label={a} />}
            <ArrowDown aria-hidden className="mx-auto size-4 text-muted-foreground" />
            {target && <MiniCard task={target} label={b} />}
          </div>
          <DialogDescription className="text-sm leading-snug text-muted-foreground">
            Диспетчер соберёт одну задачу из двух. Комментарии и вложения перейдут в «{b}», задача «{a}»
            уйдёт в корзину.
          </DialogDescription>
        </div>
        <div className="flex gap-2 border-bs bg-muted/30 px-4 py-3 max-md:bg-transparent">
          <Button type="button" variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button type="button" className="flex-1 gap-1.5" onClick={onConfirm} autoFocus>
            <Merge className="size-4" />
            Объединить
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MiniCard({ task, label }: { task: MergeTaskInfo; label: string }): React.ReactElement {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2 text-start">
      <div className="line-clamp-2 text-sm font-medium text-foreground">{label}</div>
      {(task.projectName || (task.commentCount ?? 0) > 0) && (
        <div className="mbs-0.5 flex items-center gap-2 text-2xs text-muted-foreground">
          {task.projectName && <span className="truncate">{task.projectName}</span>}
          {(task.commentCount ?? 0) > 0 && (
            <span className="flex items-center gap-0.5">
              <MessageSquare className="size-3" />
              {task.commentCount}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
