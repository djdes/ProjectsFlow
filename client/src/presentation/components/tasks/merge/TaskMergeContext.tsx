import { createContext, useContext } from 'react';
import type { MergeCardState, TaskMergeController } from '@/presentation/hooks/useTaskMerge';
import { MergeConfirmDialog } from './MergeConfirmDialog';

// Контроллер слияния доски — карточкам, без прокидывания пропсов через колонки.
const TaskMergeContext = createContext<TaskMergeController | null>(null);

// Обёртка доски: контекст для карточек + окно подтверждения.
export function TaskMergeLayer({
  controller,
  children,
}: {
  controller: TaskMergeController;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <TaskMergeContext.Provider value={controller}>
      {children}
      <MergeConfirmDialog
        open={controller.pending !== null}
        source={controller.pending?.source ?? null}
        target={controller.pending?.target ?? null}
        onConfirm={controller.confirm}
        onOpenChange={(open) => {
          if (!open) controller.cancel();
        }}
      />
    </TaskMergeContext.Provider>
  );
}

export type TaskMergeCardView = {
  readonly enabled: boolean;
  readonly armed: boolean;
  readonly state: MergeCardState;
  readonly clearFailed: () => void;
};

const OFF: TaskMergeCardView = { enabled: false, armed: false, state: null, clearFailed: () => {} };

export function useTaskMergeCard(taskId: string): TaskMergeCardView {
  const merge = useContext(TaskMergeContext);
  if (!merge) return OFF;
  return {
    enabled: true,
    armed: merge.armedId === taskId,
    state: merge.stateOf(taskId),
    clearFailed: () => merge.clearFailed(taskId),
  };
}

// Классы карточки по состоянию слияния (globals.css: .pf-merge-*).
export function mergeCardClass(view: TaskMergeCardView): string | false {
  if (view.state?.kind === 'failed') return 'pf-merge-failed';
  if (view.state?.kind === 'absorbing') return 'pf-merge-absorb';
  if (view.state?.kind === 'merging') return 'pf-merge-merging';
  return view.armed && 'pf-merge-armed';
}
