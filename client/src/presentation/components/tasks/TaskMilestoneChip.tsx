import { useEffect, useState } from 'react';
import { Check, ChevronDown, Flag, Milestone as MilestoneIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/sonner';
import { cn } from '@/lib/utils';
import { useContainer } from '@/infrastructure/di/container';
import type { Task } from '@/domain/task/Task';
import {
  MILESTONE_KIND_LABELS,
  type MilestoneWithProgress,
} from '@/domain/milestone/Milestone';
import { META_CHIP_CLASS } from './MetaChip';
import { PROPERTY_CARET_CLASS } from './PropertyRow';

type Props = {
  task: Task;
  onChanged?: () => void;
  className?: string;
  disabled?: boolean;
};

// Пикер релиза/спринта в ряду свойств TaskDrawer.
// При выборе сразу отправляет PATCH на задачу с откатом при ошибке.
export function TaskMilestoneChip({
  task,
  onChanged,
  className = META_CHIP_CLASS,
  disabled = false,
}: Props): React.ReactElement {
  const { milestoneRepository, taskRepository } = useContainer();
  const [milestones, setMilestones] = useState<MilestoneWithProgress[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [value, setValue] = useState<string | null>(task.milestoneId ?? null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue(task.milestoneId ?? null);
  }, [task.id, task.milestoneId]);

  useEffect(() => {
    let cancelled = false;
    milestoneRepository
      .list(task.projectId)
      .then((list) => {
        if (!cancelled) {
          setMilestones(list);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [milestoneRepository, task.projectId]);

  const current = milestones.find((m) => m.id === value) ?? null;
  const inPropertyRow = (className ?? '').includes('justify-start');

  const change = async (next: string | null): Promise<void> => {
    if (next === value) return;
    const prev = value;
    setValue(next);
    setSaving(true);
    try {
      await taskRepository.update(task.projectId, task.id, { milestoneId: next });
      onChanged?.();
    } catch (e) {
      setValue(prev);
      toast.error(`Не удалось: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={saving || disabled}
          className={cn(
            inPropertyRow ? '' : 'h-7 gap-1.5 px-2 text-xs',
            className,
            !current && 'text-muted-foreground hover:text-foreground',
          )}
          title="Релиз или спринт"
          aria-label="Релиз или спринт"
        >
          {!inPropertyRow && <MilestoneIcon className="size-3.5 shrink-0" />}
          <span className="min-w-0 truncate">
            {current
              ? current.title
              : inPropertyRow
                ? 'Выбрать…'
                : 'Без релиза'}
          </span>
          {!disabled && <ChevronDown className={inPropertyRow ? PROPERTY_CARET_CLASS : 'size-3'} />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[220px] max-w-[300px]">
        <DropdownMenuItem onClick={() => void change(null)} className="gap-2">
          <MilestoneIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">Без релиза</span>
          {value === null && <Check className="size-3.5 shrink-0 text-primary" />}
        </DropdownMenuItem>
        {milestones.length > 0 && <DropdownMenuSeparator />}
        {loaded && milestones.length === 0 ? (
          <div className="px-2 py-2 text-xs text-muted-foreground">
            В проекте пока нет релизов. Создайте их во вкладке «Таймлайн».
          </div>
        ) : (
          milestones.map((m) => (
            <DropdownMenuItem
              key={m.id}
              onClick={() => void change(m.id)}
              className={cn('gap-2', value === m.id && 'font-medium')}
            >
              <Flag className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{m.title}</span>
              <span className="shrink-0 text-2xs text-muted-foreground">
                {MILESTONE_KIND_LABELS[m.kind]}
              </span>
              {value === m.id && <Check className="size-3.5 shrink-0 text-primary" />}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
