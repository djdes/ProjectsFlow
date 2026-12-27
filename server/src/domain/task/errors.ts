export class TaskNotFoundError extends Error {
  constructor(public readonly taskId: string) {
    super(`Task not found: ${taskId}`);
    this.name = 'TaskNotFoundError';
  }
}

export class TaskDescriptionEmptyError extends Error {
  constructor() {
    super('Task description must be non-empty');
    this.name = 'TaskDescriptionEmptyError';
  }
}

export class AssigneeNotProjectMemberError extends Error {
  readonly status = 403;
  constructor() {
    super('Ответственным можно назначить только участника проекта');
    this.name = 'AssigneeNotProjectMemberError';
  }
}

export class AssigneeNotSharedMemberError extends Error {
  readonly status = 403;
  constructor() {
    super('Ответственным личной задачи можно назначить только общего участника');
    this.name = 'AssigneeNotSharedMemberError';
  }
}

export class TaskVersionNotFoundError extends Error {
  readonly status = 404;
  constructor(public readonly versionId: string) {
    super(`Task version not found: ${versionId}`);
    this.name = 'TaskVersionNotFoundError';
  }
}

// Версия старше лимита бесплатного тарифа (7 дней) — нужен Прайм/ВИП.
export class TaskVersionLockedError extends Error {
  readonly status = 402;
  constructor() {
    super('Эта версия старше 7 дней — доступна на тарифе Прайм или ВИП');
    this.name = 'TaskVersionLockedError';
  }
}

export class TaskCommitNotFoundError extends Error {
  constructor(public readonly sha: string) {
    super(`Commit not linked to task: ${sha}`);
    this.name = 'TaskCommitNotFoundError';
  }
}

export class TaskAttachmentNotFoundError extends Error {
  constructor(public readonly attachmentId: string) {
    super(`Task attachment not found: ${attachmentId}`);
    this.name = 'TaskAttachmentNotFoundError';
  }
}

export class TaskAttachmentTooLargeError extends Error {
  constructor(public readonly sizeBytes: number, public readonly maxBytes: number) {
    super(`Attachment too large: ${sizeBytes} > ${maxBytes}`);
    this.name = 'TaskAttachmentTooLargeError';
  }
}

export class TaskAttachmentTypeNotAllowedError extends Error {
  constructor(public readonly mimeType: string) {
    super(`Attachment MIME type not allowed: ${mimeType}`);
    this.name = 'TaskAttachmentTypeNotAllowedError';
  }
}

export class TaskCommentNotFoundError extends Error {
  constructor(public readonly commentId: string) {
    super(`Task comment not found: ${commentId}`);
    this.name = 'TaskCommentNotFoundError';
  }
}

export class TaskCommentBodyEmptyError extends Error {
  constructor() {
    super('Comment body must be non-empty');
    this.name = 'TaskCommentBodyEmptyError';
  }
}

export class InboxOwnerRequiredError extends Error {
  readonly status = 403;
  constructor() {
    super('Перенести личную задачу в проект может только владелец личной доски');
    this.name = 'InboxOwnerRequiredError';
  }
}

export class TargetProjectNotFoundError extends Error {
  readonly status = 404;
  constructor(public readonly projectId: string) {
    super(`Project not found: ${projectId}`);
    this.name = 'TargetProjectNotFoundError';
  }
}

export class TargetProjectIsInboxError extends Error {
  readonly status = 400;
  constructor() {
    super('Целевой проект — это inbox; такого переноса не делаем');
    this.name = 'TargetProjectIsInboxError';
  }
}

// Приёмка задач (db/150): возврат работы исполнителю без объяснения запрещён — иначе он
// не знает, что доделать.
export class ApprovalCommentRequiredError extends Error {
  constructor() {
    super('Нужен комментарий: объясните, что доделать');
    this.name = 'ApprovalCommentRequiredError';
  }
}

// Принимать и возвращать работу вправе только руководитель или владелец пространства.
export class NotTaskApproverError extends Error {
  constructor() {
    super('Принимать работу может только руководитель или владелец пространства');
    this.name = 'NotTaskApproverError';
  }
}

export class TaskNotPendingApprovalError extends Error {
  constructor() {
    super('Задача уже снята с утверждения');
    this.name = 'TaskNotPendingApprovalError';
  }
}

// Отозвать задачу из очереди приёмки может только тот, кто её туда отправил — текущий
// ответственный. Остальным доступен возврат с комментарием (RejectTaskApproval).
export class NotTaskAssigneeError extends Error {
  constructor() {
    super('Забрать задачу с утверждения может только её ответственный');
    this.name = 'NotTaskAssigneeError';
  }
}

// Приёмка задач (db/150): пока задача ждёт утверждения, исполнитель её не правит —
// иначе руководитель принимал бы уже не то, что видел. Комментарии при этом разрешены:
// отвечать на замечания нужно.
export class TaskAwaitingApprovalError extends Error {
  constructor() {
    super('Задача на утверждении — изменить её может только руководитель');
    this.name = 'TaskAwaitingApprovalError';
  }
}

// Шаблон задачи пространства (db/187) не найден — или лежит в другом пространстве.
export class TaskTemplateNotFoundError extends Error {
  constructor() {
    super('Шаблон не найден');
    this.name = 'TaskTemplateNotFoundError';
  }
}

// Слияние задач-дублей (spec 2026-11-30-task-merge-design.md). Общая база: errorHandler
// отвечает status + { error: code, message } — message показывается в toast как есть.
export class TaskMergeError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'TaskMergeError';
  }
}

export class TaskMergeSameTaskError extends TaskMergeError {
  constructor() {
    super(400, 'merge_same_task', 'Нельзя объединить задачу саму с собой');
    this.name = 'TaskMergeSameTaskError';
  }
}

export class TaskMergeWorkerBusyError extends TaskMergeError {
  constructor() {
    super(409, 'task_busy_worker', 'Задача сейчас в работе у воркера');
    this.name = 'TaskMergeWorkerBusyError';
  }
}

export class TaskMergeDispatcherUnavailableError extends TaskMergeError {
  constructor() {
    super(503, 'merge_dispatcher_unavailable', 'Диспетчер не настроен');
    this.name = 'TaskMergeDispatcherUnavailableError';
  }
}

export class TaskMergeJobMismatchError extends TaskMergeError {
  constructor() {
    super(409, 'merge_job_mismatch', 'Результат диспетчера относится к другим задачам');
    this.name = 'TaskMergeJobMismatchError';
  }
}

export class TaskMergeNotReadyError extends TaskMergeError {
  constructor() {
    super(409, 'merge_not_ready', 'Диспетчер ещё не закончил');
    this.name = 'TaskMergeNotReadyError';
  }
}

export class TaskMergeBadOutputError extends TaskMergeError {
  constructor(reason: string) {
    super(422, 'merge_bad_output', `Диспетчер не справился: ${reason}`);
    this.name = 'TaskMergeBadOutputError';
  }
}

// Зависимости задач (db/200). Единая база для errorHandler (status + code + message).
export class TaskDependencyError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'TaskDependencyError';
  }
}

export class TaskDependencySelfError extends TaskDependencyError {
  constructor() {
    super(400, 'dependency_self', 'Задача не может зависеть сама от себя');
    this.name = 'TaskDependencySelfError';
  }
}

export class TaskDependencyCycleError extends TaskDependencyError {
  constructor() {
    super(409, 'dependency_cycle', 'Нельзя добавить зависимость: возникнет цикл между задачами');
    this.name = 'TaskDependencyCycleError';
  }
}

export class TaskDependencyCrossProjectError extends TaskDependencyError {
  constructor() {
    super(400, 'dependency_cross_project', 'Зависимости можно задавать только между задачами одного проекта');
    this.name = 'TaskDependencyCrossProjectError';
  }
}

export class TaskDependencyTargetNotFoundError extends TaskDependencyError {
  constructor(public readonly targetTaskId: string) {
    super(404, 'dependency_target_not_found', 'Связанная задача не найдена');
    this.name = 'TaskDependencyTargetNotFoundError';
  }
}
