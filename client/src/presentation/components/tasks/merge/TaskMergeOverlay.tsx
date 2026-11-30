import { Loader2 } from 'lucide-react';
import type { MergeStage } from '@/application/task/MergeTasks';

const STAGE_LABEL: Record<MergeStage, string> = {
  queued: 'В очереди',
  running: 'Диспетчер пишет текст',
  saving: 'Сохраняем',
};

// Живая обработка слияния поверх карточки-цели.
export function TaskMergeOverlay({ stage }: { stage: MergeStage }): React.ReactElement {
  return (
    <div
      role="status"
      aria-live="polite"
      className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-1 rounded-[inherit] bg-card/90 text-center"
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
        <Loader2 className="size-3.5 text-primary motion-safe:animate-spin" />
        Диспетчер объединяет…
      </span>
      <span className="text-2xs text-muted-foreground">{STAGE_LABEL[stage]}</span>
    </div>
  );
}
