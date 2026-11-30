import * as React from 'react';
import { type Task } from '@/domain/task/Task';
import type { TaskStatus } from '@/domain/task/Task';
import type { TaskPriority } from '@/domain/task/Task';

// Контекст ответа/цитаты, выбранный в треде (для плашки в композере).
export type ReplyDraft = { commentId: string; authorName: string; quotedText: string | null };
export type PendingFile = {
  readonly id: string;
  readonly file: File;
  readonly previewUrl: string;
};

// In-flight аплоад файла (create И edit): имя + прогресс + оценка оставшегося времени.
// Прогресс-бар рисуется ИНЛАЙН в строке «Файлы» (TaskDrawerAttachmentRow), а не плавающим.
export type UploadItem = {
  readonly id: string;
  readonly name: string;
  readonly progress: number;
  // Момент старта (Date.now()) — для оценки оставшегося времени по скорости.
  readonly startedAt: number;
  // Оценка секунд до конца (null — ещё считаем, 0 — почти готово).
  readonly etaSec: number | null;
};
export type TaskDrawerState =
  | { mode: 'create'; status: Task['status'] }
  // scrollToCommentId — deep-link из письма/TG (?task=X#comment-Y): после загрузки
  // комментариев секция скроллит к нему и подсвечивает.
  | { mode: 'edit'; task: Task; scrollToCommentId?: string; commentNavigationKey?: string };

export type Props = {
  state: TaskDrawerState | null;
  onClose: () => void;
  // Возвращает созданный/обновлённый task — нужен в create-режиме, чтобы зааплоадить
  // pending-аттачи после получения task.id.
  // ralphMode — режим работы Ralph, который пользователь выбрал в форме (см. RalphModeSelect).
  // Передаётся только в create-mode; в edit-mode смена режима идёт через отдельный PATCH.
  // assigneeUserId обязателен при создании; в edit-mode меняется отдельным endpoint.
  onSubmit: (input: {
    description: string;
    ralphMode?: import('@/domain/task/Task').RalphMode;
    assigneeUserId?: string;
    deadline?: string | null;
    priority?: TaskPriority | null;
  }) => Promise<Task>;
  // Колбэк когда коммиты или аттачи у задачи поменялись — board перефетчит badge'и.
  onCommitsChange?: () => void;
  // Имя проекта — рисуем в шапке диалога как контекстный заголовок. В inbox не передаём.
  projectName?: string;
  // Последние задачи в backlog/todo — нужны для расчёта beforeTaskId при move'е
  // через TaskDrawerComposer и CancelWorkButton. KanbanBoard вычисляет.
  backlogTail?: { readonly id: string } | null;
  todoTail?: { readonly id: string } | null;
  // True когда drawer открыт в контексте inbox-проекта. Включает:
  //  - AssigneeSelect в create-mode форме
  //  - AssignToProjectSelect в шапке edit-mode
  isInbox?: boolean;
  // True когда проект совместный (memberCount > 1, но НЕ inbox). Включает
  // выбор ответственного с участниками проекта.
  isShared?: boolean;
  // projectId для AI-кнопки. null = inbox/дефолтный диспетчер; UUID = диспетчер проекта.
  aiProjectId?: string | null;
  // Колбэк для смены статуса с обновлением родительского списка. Без него поле вызывает API.
  onMove?: (taskId: string, targetStatus: TaskStatus) => Promise<Task | void>;
  // Гейт редактирования содержимого (title/body/свойства/чекбоксы). false — read-only
  // просмотр (например, viewer открыл чужую пару из вкладки «Другим»); комментарии
  // этим НЕ гейтятся. Дефолт true — прежнее поведение всех существующих вызовов.
  canEdit?: boolean;
  // asPage — рендерить как отдельную страницу (не Sheet-оверлей): без модалки,
  // во всю высоту, с хлебными крошками сверху. Используется на /projects/:id/tasks/:taskId.
  asPage?: boolean;
  // Хлебные крошки для asPage-режима (строит вызывающая страница: проект → задача).
  breadcrumbs?: React.ReactNode;
  // Навигация пред/след по колонке (открыть задачу выше/ниже). undefined = кнопка неактивна.
  onPrev?: () => void;
  onNext?: () => void;
  // Подсветить тело задачи при открытии (переход из ленты активности по блоку изменения,
  // ?hl=<поле>). Значение — имя изменённого поля; на короткое время «мигаем» телом.
  highlightField?: string | null;
};
