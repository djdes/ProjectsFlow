import type { DispatcherHeartbeat } from '@/domain/live/QueueLiveness';
import type { Task } from '@/domain/task/Task';
import type { TaskCommit } from '@/domain/task/TaskCommit';
import type { TaskAttachment } from '@/domain/task/TaskAttachment';
import type {
  TaskSnapshot,
  TaskVersionActor,
  TaskVersionField,
  TaskVersionsResult,
} from '@/domain/task/TaskVersion';
import type { PlanId } from '@/domain/usage/Usage';
import type {
  CommentNotification,
  CommentNotifications,
  CommentNotifyCandidate,
  NotifyAudience,
  TaskComment,
  CommentAcknowledgement,
} from '@/domain/task/TaskComment';
import type {
  CreateTaskInput,
  MoveTaskInput,
  SyncCommitsResult,
  TaskDigestInput,
  TaskDigestResult,
  TaskRepository,
  UpdateTaskInput,
} from '@/application/task/TaskRepository';
import { memoByAnswer } from './answerMemo';
import { httpClient, type Answer } from './httpClient';

type TaskAssigneeDto = {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
};

export type TaskDto = Omit<
  Task,
  | 'createdAt'
  | 'updatedAt'
  | 'ralphMode'
  | 'runMode'
  | 'ralphCancelRequestedAt'
  | 'ralphCancelRequestedBy'
  | 'ralphCancelRequestedByDisplayName'
  | 'assignee'
  | 'deadline'
  | 'startDate'
  | 'parentTaskId'
  | 'milestoneId'
  | 'priority'
  | 'taskType'
  | 'recurrence'
  | 'statusBeforeDone'
  | 'icon'
  | 'cover'
  | 'coverPosition'
> & {
  createdAt: string;
  updatedAt: string;
  assignee: TaskAssigneeDto;
  // Optional — старый backend без db/093 не присылает.
  icon?: string | null;
  // Optional — старый backend без db/094 не присылает.
  cover?: string | null;
  coverPosition?: number;
  // Optional — старый backend без db/055 не присылает.
  statusBeforeDone?: import('@/domain/task/Task').TaskStatus | null;
  // Optional на проводе — старый backend без миграции 035 не присылает.
  ralphMode?: import('@/domain/task/Task').RalphMode;
  // Optional — старый backend без db/188 не присылает.
  runMode?: import('@/domain/task/Task').RunMode;
  // Optional — старый backend без 037 не отдаёт эти поля.
  ralphCancelRequestedAt?: string | null;
  ralphCancelRequestedBy?: string | null;
  ralphCancelRequestedByDisplayName?: string | null;
  // Optional — старый backend без db/041 не присылает.
  deadline?: string | null;
  // Optional — старый backend без db/106 не присылает.
  startDate?: string | null;
  // Optional — старый backend без db/107 не присылает.
  parentTaskId?: string | null;
  // Optional — старый backend без db/204 не присылает.
  milestoneId?: string | null;
  priority?: import('@/domain/task/Task').TaskPriority | null;
  // Optional — старый backend без db/153 не присылает.
  taskType?: import('@/domain/task/Task').TaskType | null;
  // Optional — старый backend без db/185 не присылает.
  recurrence?: import('@/domain/task/TaskRecurrence').TaskRecurrence | null;
  // Optional — старый backend без db/200 не присылает.
  autoStartOnUnblock?: boolean;
};

type CommitDto = Omit<TaskCommit, 'committedAt' | 'linkedAt'> & {
  committedAt: string;
  linkedAt: string;
};

type AttachmentDto = Omit<TaskAttachment, 'uploadedAt'> & {
  uploadedAt: string;
};

type AcknowledgementDto = Omit<CommentAcknowledgement, 'acknowledgedAt'> & { acknowledgedAt: string };
export type CommentDto = Omit<TaskComment, 'createdAt' | 'updatedAt' | 'attachments' | 'acknowledgements'> & {
  createdAt: string;
  updatedAt: string;
  attachments?: AttachmentDto[];
  acknowledgements?: AcknowledgementDto[];
};

export function fromDto(dto: TaskDto): Task {
  return {
    ...dto,
    creator: dto.creator
      ? {
          userId: dto.creator.userId,
          displayName: dto.creator.displayName,
          avatarUrl: dto.creator.avatarUrl ?? null,
        }
      : null,
    assignee: {
      userId: dto.assignee.userId,
      displayName: dto.assignee.displayName,
      avatarUrl: dto.assignee.avatarUrl ?? null,
    },
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
    icon: dto.icon ?? null,
    cover: dto.cover ?? null,
    coverPosition: dto.coverPosition ?? 50,
    statusBeforeDone: dto.statusBeforeDone ?? null,
    // Graceful default — backend без 035 продолжает работать (mode = текущее поведение).
    ralphMode: dto.ralphMode ?? 'normal',
    runMode: dto.runMode === 'full' ? 'full' : 'quick',
    ralphCancelRequestedAt: dto.ralphCancelRequestedAt
      ? new Date(dto.ralphCancelRequestedAt)
      : null,
    ralphCancelRequestedBy: dto.ralphCancelRequestedBy ?? null,
    ralphCancelRequestedByDisplayName: dto.ralphCancelRequestedByDisplayName ?? null,
    deadline: dto.deadline ?? null,
    startDate: dto.startDate ?? null,
    parentTaskId: dto.parentTaskId ?? null,
    milestoneId: dto.milestoneId ?? null,
    priority: dto.priority ?? null,
    taskType: dto.taskType ?? null,
    recurrence: dto.recurrence ?? null,
    groupOrigin: dto.groupOrigin ?? null,
    autoStartOnUnblock: Boolean(dto.autoStartOnUnblock),
  };
}

function commitFromDto(dto: CommitDto): TaskCommit {
  return { ...dto, committedAt: new Date(dto.committedAt), linkedAt: new Date(dto.linkedAt) };
}

function attachmentFromDto(dto: AttachmentDto): TaskAttachment {
  return { ...dto, uploadedAt: new Date(dto.uploadedAt) };
}

// multipart/form-data upload: httpClient рассчитан под JSON, поэтому XHR вручную.
// XHR (а не fetch) — чтобы получать события прогресса аплоада (upload.onprogress);
// fetch их не отдаёт. withCredentials для cookie-сессии. Content-Type браузер
// выставит сам с boundary.
function uploadFile(
  url: string,
  file: File,
  onProgress?: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<TaskAttachment> {
  return new Promise<TaskAttachment>((resolve, reject) => {
    // Уже отменили до старта (в очереди троттлинга дошла до отменённого файла) — не шлём запрос.
    if (signal?.aborted) {
      reject(new Error('Загрузка отменена'));
      return;
    }
    const form = new FormData();
    form.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    // Отмена: кнопка «×» у того, кто грузит, дёргает signal → прерываем XHR (xhr.onabort ниже).
    if (signal) signal.addEventListener('abort', () => xhr.abort(), { once: true });

    if (onProgress) {
      xhr.upload.onprogress = (e: ProgressEvent): void => {
        if (e.lengthComputable) onProgress(e.loaded, e.total);
      };
    }

    xhr.onload = (): void => {
      const text = xhr.responseText;
      type UploadResponse = { attachment?: AttachmentDto; error?: string; message?: string };
      let data: UploadResponse | null;
      try {
        data = text ? (JSON.parse(text) as UploadResponse) : null;
      } catch {
        data = null;
      }
      if (xhr.status < 200 || xhr.status >= 300 || !data?.attachment) {
        reject(new Error(data?.message ?? data?.error ?? `HTTP ${xhr.status}`));
        return;
      }
      resolve(attachmentFromDto(data.attachment));
    };
    xhr.onerror = (): void => reject(new Error('Сетевая ошибка при загрузке'));
    xhr.onabort = (): void => reject(new Error('Загрузка отменена'));

    xhr.send(form);
  });
}

export function commentFromDto(dto: CommentDto): TaskComment {
  return {
    ...dto,
    createdAt: new Date(dto.createdAt),
    updatedAt: new Date(dto.updatedAt),
    // Fallback 'user' — старый backend без миграции 034 не присылает поле.
    actorKind: dto.actorKind ?? 'user',
    agentName: dto.agentName ?? null,
    // Fallback 'all' — старый backend без db/047 не присылает поле.
    notifyMode: dto.notifyMode ?? 'all',
    // Ответ/цитата (db/080). Старый backend без миграции → null.
    replyToCommentId: dto.replyToCommentId ?? null,
    quotedText: dto.quotedText ?? null,
    mergedFromTaskId: dto.mergedFromTaskId ?? null,
    mergedFromLabel: dto.mergedFromLabel ?? null,
    attachments: (dto.attachments ?? []).map(attachmentFromDto),
    acknowledgements: (dto.acknowledgements ?? []).map(a => ({ ...a, acknowledgedAt: new Date(a.acknowledgedAt) })),
  };
}

type CommentNotificationDto = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  channel: CommentNotification['channel'];
  status: CommentNotification['status'];
  reason: string | null;
  createdAt: string;
};

type TaskVersionsDto = {
  plan: PlanId;
  cutoffAt: string | null;
  versions: Array<{
    id: string;
    taskId: string;
    actorUserId: string | null;
    actor: TaskVersionActor | null;
    changedFields: TaskVersionField[];
    createdAt: string;
    snapshot: TaskSnapshot;
  }>;
};

function taskVersionsFromDto(res: TaskVersionsDto): TaskVersionsResult {
  return {
    plan: res.plan,
    cutoffAt: res.cutoffAt ? new Date(res.cutoffAt) : null,
    versions: res.versions.map((version) => ({
      ...version,
      createdAt: new Date(version.createdAt),
    })),
  };
}

type TaskListDto = { tasks: TaskDto[] };

export class HttpTaskRepository implements TaskRepository {
  // Per project: an unchanged answer gives the same task objects (see memoByAnswer).
  private readonly screenLists = new Map<string, (answer: Answer<TaskListDto>) => readonly Task[]>();

  constructor(private readonly client: typeof httpClient = httpClient) {}

  private screenListOf(projectId: string): (answer: Answer<TaskListDto>) => readonly Task[] {
    let build = this.screenLists.get(projectId);
    if (!build) {
      build = memoByAnswer((dto: TaskListDto) => dto.tasks.map(fromDto));
      this.screenLists.set(projectId, build);
    }
    return build;
  }

  prefetchWindow(projectId: string, taskId: string): void {
    const base = `/projects/${projectId}/tasks/${taskId}`;
    for (const path of [base, `${base}/comments`, `${base}/attachments`, `${base}/comment-notify-candidates`]) {
      this.client.prefetch(path);
    }
  }

  async get(projectId: string, taskId: string): Promise<Task> {
    const { task } = await this.client.get<{ task: TaskDto }>(`/projects/${projectId}/tasks/${taskId}`);
    return { ...fromDto(task), canEdit: task.canEdit, canCancelWork: task.canCancelWork };
  }
  async getDispatcherHeartbeat(projectId: string, taskId: string): Promise<DispatcherHeartbeat> {
    const body = await this.client.get<{ dispatcherAssigned?: boolean; lastSeenAt?: string | null; trackedSince?: string; serverNow?: string }>(
      `/projects/${projectId}/tasks/${taskId}/dispatcher-heartbeat`,
    );
    // Часы браузера и сервера расходятся: переводим метки в локальное время по serverNow.
    const skew = body.serverNow ? Date.now() - new Date(body.serverNow).getTime() : 0;
    const local = (iso: string | null | undefined): Date | null => {
      if (!iso) return null;
      const at = new Date(iso).getTime();
      return Number.isFinite(at) ? new Date(at + (Number.isFinite(skew) ? skew : 0)) : null;
    };
    return {
      dispatcherAssigned: body.dispatcherAssigned !== false,
      lastSeenAt: local(body.lastSeenAt),
      trackedSince: local(body.trackedSince) ?? new Date(0),
    };
  }
  async list(projectId: string): Promise<Task[]> {
    const { tasks } = await this.client.get<TaskListDto>(`/projects/${projectId}/tasks`);
    return tasks.map(fromDto);
  }

  async listForScreen(projectId: string, options?: { readonly latest?: boolean }): Promise<readonly Task[]> {
    const answer = await this.client.read<TaskListDto>(`/projects/${projectId}/tasks`, { swr: !options?.latest });
    return this.screenListOf(projectId)(answer);
  }

  peekList(projectId: string): readonly Task[] | null {
    const answer = this.client.peekAnswer<TaskListDto>(`/projects/${projectId}/tasks`);
    return answer ? this.screenListOf(projectId)(answer) : null;
  }
  async create(projectId: string, input: CreateTaskInput): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(
      `/projects/${projectId}/tasks`,
      input,
    );
    return fromDto(task);
  }
  async update(projectId: string, taskId: string, input: UpdateTaskInput): Promise<Task> {
    const { task } = await this.client.patch<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}`,
      input,
    );
    return fromDto(task);
  }
  async move(projectId: string, taskId: string, input: MoveTaskInput): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/move`,
      input,
    );
    return fromDto(task);
  }
  async rejectApproval(
    projectId: string,
    taskId: string,
    comment: string,
    options?: { notify?: NotifyAudience; replyToCommentId?: string | null; quotedText?: string | null },
  ): Promise<{ task: Task; comment: TaskComment; returned: boolean }> {
    const result = await this.client.post<{ task: TaskDto; comment: CommentDto; returned: boolean }>(
      `/projects/${projectId}/tasks/${taskId}/approval/reject`,
      { comment, ...options },
    );
    return { task: fromDto(result.task), comment: commentFromDto(result.comment), returned: result.returned };
  }
  async withdrawApproval(projectId: string, taskId: string): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/approval/withdraw`,
      {},
    );
    return fromDto(task);
  }
  async delete(projectId: string, taskId: string): Promise<void> {
    await this.client.delete<void>(`/projects/${projectId}/tasks/${taskId}`);
  }
  async getVersions(projectId: string, taskId: string): Promise<TaskVersionsResult> {
    const res = await this.client.get<TaskVersionsDto>(
      `/projects/${projectId}/tasks/${taskId}/versions`,
    );
    return taskVersionsFromDto(res);
  }
  async getProjectVersions(projectId: string): Promise<TaskVersionsResult> {
    const res = await this.client.get<TaskVersionsDto>(`/projects/${projectId}/tasks/versions`);
    return taskVersionsFromDto(res);
  }
  async restoreVersion(projectId: string, taskId: string, versionId: string): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/versions/${versionId}/restore`,
      {},
    );
    return { ...fromDto(task), canEdit: task.canEdit, canCancelWork: task.canCancelWork };
  }
  async listCommits(projectId: string, taskId: string): Promise<TaskCommit[]> {
    const { commits } = await this.client.get<{ commits: CommitDto[] }>(
      `/projects/${projectId}/tasks/${taskId}/commits`,
    );
    return commits.map(commitFromDto);
  }
  async linkCommit(projectId: string, taskId: string, sha: string): Promise<TaskCommit> {
    const { commit } = await this.client.post<{ commit: CommitDto }>(
      `/projects/${projectId}/tasks/${taskId}/commits`,
      { sha },
    );
    return commitFromDto(commit);
  }
  async unlinkCommit(projectId: string, taskId: string, sha: string): Promise<void> {
    await this.client.delete<void>(`/projects/${projectId}/tasks/${taskId}/commits/${sha}`);
  }
  async syncCommits(projectId: string): Promise<SyncCommitsResult> {
    return this.client.post<SyncCommitsResult>(`/projects/${projectId}/tasks/sync-commits`);
  }
  async listAttachments(projectId: string, taskId: string): Promise<TaskAttachment[]> {
    const { attachments } = await this.client.get<{ attachments: AttachmentDto[] }>(
      `/projects/${projectId}/tasks/${taskId}/attachments`,
    );
    return attachments.map(attachmentFromDto);
  }
  async uploadAttachment(
    projectId: string,
    taskId: string,
    file: File,
    onProgress?: (loaded: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<TaskAttachment> {
    return uploadFile(
      `/api/projects/${projectId}/tasks/${taskId}/attachments`,
      file,
      onProgress,
      signal,
    );
  }
  async deleteAttachment(projectId: string, taskId: string, attachmentId: string): Promise<void> {
    await this.client.delete<void>(
      `/projects/${projectId}/tasks/${taskId}/attachments/${attachmentId}`,
    );
  }
  async uploadCommentAttachment(
    projectId: string,
    taskId: string,
    commentId: string,
    file: File,
  ): Promise<TaskAttachment> {
    return uploadFile(
      `/api/projects/${projectId}/tasks/${taskId}/comments/${commentId}/attachments`,
      file,
    );
  }
  async deleteCommentAttachment(
    projectId: string,
    taskId: string,
    commentId: string,
    attachmentId: string,
  ): Promise<void> {
    await this.client.delete<void>(
      `/projects/${projectId}/tasks/${taskId}/comments/${commentId}/attachments/${attachmentId}`,
    );
  }
  async setCommentAcknowledged(projectId: string, taskId: string, commentId: string, accepted: boolean): Promise<CommentAcknowledgement[]> {
    const path = `/projects/${projectId}/tasks/${taskId}/comments/${commentId}/acknowledgement`;
    const { acknowledgements } = accepted
      ? await this.client.put<{ acknowledgements: AcknowledgementDto[] }>(path)
      : await this.client.delete<{ acknowledgements: AcknowledgementDto[] }>(path);
    return acknowledgements.map(a => ({ ...a, acknowledgedAt: new Date(a.acknowledgedAt) }));
  }

  async listComments(projectId: string, taskId: string): Promise<TaskComment[]> {
    const { comments } = await this.client.get<{ comments: CommentDto[] }>(
      `/projects/${projectId}/tasks/${taskId}/comments`,
    );
    return comments.map(commentFromDto);
  }
  async createComment(
    projectId: string,
    taskId: string,
    body: string,
    notify?: NotifyAudience,
    options?: { replyToCommentId?: string | null; quotedText?: string | null; attachmentCount?: number },
  ): Promise<TaskComment> {
    const payload: Record<string, unknown> = { body };
    if (notify) payload['notify'] = notify;
    if (options?.replyToCommentId) payload['replyToCommentId'] = options.replyToCommentId;
    if (options?.quotedText) payload['quotedText'] = options.quotedText;
    if (options?.attachmentCount) payload['attachmentCount'] = options.attachmentCount;
    const { comment } = await this.client.post<{ comment: CommentDto }>(
      `/projects/${projectId}/tasks/${taskId}/comments`,
      payload,
    );
    return commentFromDto(comment);
  }
  async listCommentNotifyCandidates(projectId: string, taskId: string): Promise<CommentNotifyCandidate[]> {
    const { candidates } = await this.client.get<{ candidates: CommentNotifyCandidate[] }>(
      `/projects/${projectId}/tasks/${taskId}/comment-notify-candidates`,
    );
    return candidates;
  }
  async listCommentNotifications(
    projectId: string,
    taskId: string,
    commentId: string,
  ): Promise<CommentNotifications> {
    const res = await this.client.get<{
      notifyMode: CommentNotifications['notifyMode'];
      recipients: CommentNotificationDto[];
    }>(`/projects/${projectId}/tasks/${taskId}/comments/${commentId}/notifications`);
    return {
      notifyMode: res.notifyMode,
      recipients: res.recipients.map((r) => ({
        userId: r.userId,
        displayName: r.displayName,
        avatarUrl: r.avatarUrl,
        channel: r.channel,
        status: r.status,
        reason: r.reason,
        createdAt: new Date(r.createdAt),
      })),
    };
  }
  async updateComment(
    projectId: string,
    taskId: string,
    commentId: string,
    body: string,
  ): Promise<TaskComment> {
    const { comment } = await this.client.patch<{ comment: CommentDto }>(
      `/projects/${projectId}/tasks/${taskId}/comments/${commentId}`,
      { body },
    );
    return commentFromDto(comment);
  }
  async deleteComment(projectId: string, taskId: string, commentId: string): Promise<void> {
    await this.client.delete<void>(
      `/projects/${projectId}/tasks/${taskId}/comments/${commentId}`,
    );
  }

  async requestRalphCancel(projectId: string, taskId: string): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/ralph-cancel`,
      {},
    );
    return fromDto(task);
  }

  async revokeRalphCancel(projectId: string, taskId: string): Promise<Task> {
    const { task } = await this.client.delete<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/ralph-cancel`,
    );
    return fromDto(task);
  }

  async assignToProject(projectId: string, taskId: string, targetProjectId: string): Promise<Task> {
    const { task } = await this.client.post<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/assign-to-project`,
      { targetProjectId },
    );
    return fromDto(task);
  }

  async assign(projectId: string, taskId: string, assigneeUserId: string): Promise<Task> {
    const { task } = await this.client.put<{ task: TaskDto }>(
      `/projects/${projectId}/tasks/${taskId}/assignee`,
      { assigneeUserId },
    );
    return fromDto(task);
  }

  async digest(projectId: string, input: TaskDigestInput): Promise<TaskDigestResult> {
    return this.client.post<TaskDigestResult>(`/projects/${projectId}/tasks/digest`, input);
  }
}
