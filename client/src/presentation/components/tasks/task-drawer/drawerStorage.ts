import type { RalphMode } from '@/domain/task/Task';
import type { TaskPriority } from '@/domain/task/Task';

// localStorage-ключ режима ширины страницы задачи (asPage): '1' = во всю ширину.
export const TASK_PAGE_WIDE_KEY = 'pf-task-page-wide';

// Режим «подглядывания» окна задачи (peek), как в Notion. Запоминается в localStorage —
// следующая открытая задача стартует в том же режиме. 'page'/'newtab' — одноразовые
// действия (навигация), в localStorage хранятся только layout-режимы 'right' | 'center'.
export type PeekMode = 'right' | 'center';
export const TASK_PEEK_MODE_KEY = 'pf-task-peek-mode';
export function readPeekMode(): PeekMode {
  try {
    return localStorage.getItem(TASK_PEEK_MODE_KEY) === 'center' ? 'center' : 'right';
  } catch {
    return 'right';
  }
}

// Черновик формы создания задачи — переживает перезагрузку страницы (sessionStorage,
// пер-проект). Файлы (File-объекты) не сериализуются и в черновик не попадают.
export type CreateDraft = {
  description: string;
  ralphMode: RalphMode;
  assigneeUserId: string | null;
  deadline: string | null;
  priority: TaskPriority | null;
};
export function readCreateDraft(key: string): CreateDraft | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<CreateDraft> & { delegateUserId?: string | null };
    if (typeof d?.description !== 'string') return null;
    return {
      description: d.description,
      ralphMode: (d.ralphMode as RalphMode) ?? 'normal',
      assigneeUserId: d.assigneeUserId ?? d.delegateUserId ?? null,
      deadline: d.deadline ?? null,
      priority: (d.priority as TaskPriority) ?? null,
    };
  } catch {
    return null;
  }
}
export function writeCreateDraft(key: string, draft: CreateDraft, defaultDeadline: string): void {
  try {
    // Пустой черновик не храним — чтобы свежее «+ создать» открывалось чистым.
    const empty =
      draft.description.trim() === '' &&
      draft.deadline === defaultDeadline &&
      draft.priority === null &&
      draft.ralphMode === 'normal';
    if (empty) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    /* sessionStorage недоступен — черновик действует только на эту сессию */
  }
}
export function clearCreateDraft(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
