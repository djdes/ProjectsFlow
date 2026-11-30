import type { Task } from '@/domain/task/Task';
import { type ViewColumn } from '../viewShared';

// Есть ли значение свойства у задачи (для подсчётов «Заполнено/Пусто»).
export function hasValue(task: Task, col: ViewColumn): boolean {
  switch (col) {
    case 'status':
      return true;
    case 'priority':
      return task.priority !== null && task.priority !== undefined;
    case 'deadline':
      return Boolean(task.deadline);
    case 'assignee':
      return true;
    case 'created':
      return true;
  }
}
