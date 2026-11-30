import * as React from 'react';
import { useEffect, useState } from 'react';
import { toast } from '@/components/ui/sonner';
import { type Task } from '@/domain/task/Task';
import { useContainer } from '@/infrastructure/di/container';
import { RalphModeSelect } from '../RalphMode';
import { RunModeSelect } from '../RunMode';
import type { RalphMode, RunMode } from '@/domain/task/Task';

// Chip-селектор режима Ralph в edit-mode шапки. Показывает текущий режим бейджем;
// клик раскрывает dropdown для смены — PATCH идёт сразу же (best-effort, error → toast).
export function TaskRalphModeChip({
  task,
  onChanged,
  className,
  disabled = false,
}: {
  task: Task;
  // updated — ответ PATCH: окно держит его, пока родитель не пришлёт свежую задачу.
  onChanged: (updated: Task) => void;
  className?: string;
  disabled?: boolean;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const [mode, setMode] = useState<RalphMode>(task.ralphMode);
  const [saving, setSaving] = useState(false);

  // Если родитель прислал обновлённую задачу — синкаем локальное состояние.
  useEffect(() => {
    setMode(task.ralphMode);
  }, [task.ralphMode]);

  const change = async (next: RalphMode): Promise<void> => {
    if (next === mode || saving) return;
    const prev = mode;
    setMode(next); // optimistic
    setSaving(true);
    try {
      const updated = await taskRepository.update(task.projectId, task.id, { ralphMode: next });
      onChanged(updated);
    } catch (err) {
      setMode(prev);
      toast.error(`Не удалось сменить режим: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  // Notion-style значение в ряду свойств: текстовая ghost-кнопка без иконок,
  // «Выбрать режим…» для дефолта / имя режима когда выбран (единый вид с дедлайном).
  return (
    <RalphModeSelect
      value={mode}
      onChange={(v) => void change(v)}
      disabled={saving || disabled}
      variant="ghost"
      className={className}
    />
  );
}

// Режим запуска воркера (spec §5) в ряду свойств: смена — сразу PATCH, ошибка → toast.
export function TaskRunModeChip({
  task,
  onChanged,
  className,
  disabled = false,
}: {
  task: Task;
  // updated — ответ PATCH: окно держит его, пока родитель не пришлёт свежую задачу.
  onChanged: (updated: Task) => void;
  className?: string;
  disabled?: boolean;
}): React.ReactElement {
  const { taskRepository } = useContainer();
  const [mode, setMode] = useState<RunMode>(task.runMode);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMode(task.runMode);
  }, [task.runMode]);

  const change = async (next: RunMode): Promise<void> => {
    if (next === mode || saving) return;
    const prev = mode;
    setMode(next);
    setSaving(true);
    try {
      const updated = await taskRepository.update(task.projectId, task.id, { runMode: next });
      onChanged(updated);
    } catch (err) {
      setMode(prev);
      toast.error(`Не удалось сменить режим запуска: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <RunModeSelect
      value={mode}
      onChange={(v) => void change(v)}
      disabled={saving || disabled}
      variant="ghost"
      className={className}
    />
  );
}
