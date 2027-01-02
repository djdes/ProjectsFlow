import type { TelegramWorkerResultOutbox } from './TelegramWorkerResultOutbox.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import { taskTitleExcerpt } from '../../domain/task/taskExcerpt.js';
import { createHash, randomUUID } from 'node:crypto';
import type { TaskChange } from '../../domain/notifications/TaskChange.js';
import type { Task } from '../../domain/task/Task.js';
import type { TaskComment } from '../../domain/task/TaskComment.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import { listTaskAudienceMembers, type TaskAudienceDeps } from '../task/taskAudience.js';
import { buildTaskUrl } from '../notifications/taskUrl.js';
import type { SendAgentTelegramNotification } from './SendAgentTelegramNotification.js';

export type Milestone = {
  eventKey: string; userId: string; taskId: string; projectId: string;
  kind: 'worker_started' | 'worker_finished' | 'worker_question';
  label: string; questionId?: string; commentId?: string; attempts: number;
};
export interface WorkerMilestoneOutbox {
  enqueue(event: Milestone): Promise<void>;
  due(): Promise<Milestone[]>;
  claim(event: Milestone, lease: string): Promise<boolean>;
  markSending(event: Milestone, lease: string): Promise<boolean>;
  finish(event: Milestone, lease: string, outcome?: 'sent' | 'skipped' | 'unknown' | 'rejected'): Promise<void>;
  retry(event: Milestone, lease: string, seconds: number): Promise<void>;
}
export class WorkerTaskNotifications {
  private running = false;
  constructor(private readonly deps: TaskAudienceDeps & {
    tasks: Pick<TaskRepository, 'getById'>;
    projects: Pick<ProjectRepository, 'getById'>;
    send: Pick<SendAgentTelegramNotification, 'execute'>;
    outbox: WorkerMilestoneOutbox;
    completions: Pick<TelegramWorkerResultOutbox, 'findCompletion'>;
    comments: Pick<TaskCommentRepository, 'listByTaskFiltered'>;
    appUrl: string;
  }) {}

  async onTaskChanged(change: TaskChange): Promise<void> {
    const { task, previous, workerOrigin, workerEventId } = change;
    if (!workerOrigin || !workerEventId || !previous || previous.status === task.status) return;
    if (previous.status === 'todo' && task.status === 'in_progress') {
      await this.enqueue(task, workerEventId, 'worker_started', '▶️ Воркер начал работу');
    } else if (['in_progress', 'awaiting_clarification'].includes(previous.status)) {
      const label = task.status === 'pending_approval' ? '🛡 Воркер передал результат — на утверждении'
        : task.status === 'done' ? '✅ Воркер завершил работу'
          : task.status === 'manual' ? '⚠️ Воркер завершил без результата — требуется проверка' : null;
      // CSharpFixer records its marked final result before moving. Ralph moves may
      // happen before a worker exits: do not publish their success until task_done.
      if (label && await this.isFixerResult(task, previous.updatedAt)) await this.enqueue(task, workerEventId, 'worker_finished', label);
    }
  }

  private async isFixerResult(task: Task, since?: Date): Promise<boolean> {
    const key = createHash('sha256').update(task.projectId + '\0' + task.id).digest('hex');
    const marker = new RegExp('^<!-- csharp-fixer:' + key + ':result(?:-\\d+)? -->');
    const comments = await this.deps.comments.listByTaskFiltered(task.id, { markerSubstring: 'csharp-fixer:' + key + ':result', since, limit: 50 });
    return comments.some(c => c.actorKind === 'agent' && c.agentName === 'csharp-fixer' && marker.test(c.body));
  }

  async onFinished(task: Task): Promise<void> {
    if (task.status !== 'pending_approval' && task.status !== 'done') return;
    if (task.updatedAt && await this.isFixerResult(task, new Date(task.updatedAt.getTime() - 300_000))) return; // already represented by its accepted transition
    const completion = await this.deps.completions.findCompletion(task.id, task.projectId);
    if (!completion) return;
    await this.enqueue(task, completion.key, 'worker_finished', task.status === 'pending_approval'
      ? '🛡 Воркер закончил — результат на утверждении' : '✅ Воркер завершил работу');
  }

  async onQuestion(task: Task, questionId: string): Promise<void> {
    if (task.status !== 'awaiting_clarification' || !questionId || questionId.length > 255) return;
    await this.enqueue(task, 'ralph:' + questionId, 'worker_question', '❓ Воркер задал вопрос', questionId);
  }

  async onComment(comment: TaskComment, projectId: string): Promise<void> {
    if (comment.actorKind !== 'agent' || comment.agentName !== 'csharp-fixer') return;
    const key = createHash('sha256').update(projectId + '\0' + comment.taskId).digest('hex');
    const marker = new RegExp('^<!-- csharp-fixer:' + key + ':clarify-(\\d+) -->\\s*Запрошено уточнение');
    const round = marker.exec(comment.body)?.[1];
    if (!round) return;
    const task = await this.deps.tasks.getById(comment.taskId);
    if (!task || task.projectId !== projectId || task.status !== 'in_progress' && task.status !== 'awaiting_clarification') return;
    await this.enqueue(task, 'fixer:' + round, 'worker_question', '❓ Воркер задал вопрос', undefined, comment.id);
  }

  private async audience(task: Task): Promise<string[]> {
    if (task.deletedAt) return [];
    const project = await this.deps.projects.getById(task.projectId);
    if (!project) return [];
    const allowed = await listTaskAudienceMembers(this.deps, project, task, []);
    return [...new Set([project.ownerId, task.assignee.userId])].filter(id => allowed.some(m => m.userId === id));
  }

  private async enqueue(task: Task, ref: string, kind: Milestone['kind'], label: string, questionId?: string, commentId?: string): Promise<void> {
    const eventKey = createHash('sha256').update(JSON.stringify([task.projectId, task.id, kind, ref])).digest('hex');
    for (const userId of await this.audience(task)) {
      await this.deps.outbox.enqueue({ eventKey, userId, taskId: task.id, projectId: task.projectId, kind, label, questionId, commentId, attempts: 0 });
    }
  }

  async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const event of await this.deps.outbox.due()) {
        const lease = randomUUID();
        if (!await this.deps.outbox.claim(event, lease)) continue;
        let sending = false;
        try {
          const task = await this.deps.tasks.getById(event.taskId);
          if (!task || task.projectId !== event.projectId || !(await this.audience(task)).includes(event.userId)) {
            await this.deps.outbox.finish(event, lease); continue;
          }
          const raw = task.description ?? '';
          // Group intake may contain raw diagnostic logs or credentials. Never copy its body to TG.
          const title = raw.includes('<!-- csharp-fixer-origin:') ? 'Задача из рабочего чата'
            : taskTitleExcerpt(raw.replace(/<!--.*?-->/gs, '').replace(/```[\s\S]*?```/g, '').replace(/https?:\/\/[^\s]+/g, '[ссылка]'), 180) || 'Задача';
          const project = await this.deps.projects.getById(task.projectId);
          const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          if (!await this.deps.outbox.markSending(event, lease)) continue;
          sending = true;
          const result = await this.deps.send.execute({
            userId: event.userId, taskId: task.id, projectId: task.projectId, kind: event.kind,
            parseMode: 'HTML', skipDedupCheck: true, ralphQuestionId: event.questionId,
            text: `${event.label}\n<b>${escape(project?.name ?? '')}</b> · ${escape(title)}`,
            replyMarkup: { inline_keyboard: [[{ text: '👁 Открыть задачу', url: buildTaskUrl(this.deps.appUrl, task.projectId, task.id, event.commentId) }]] },
          });
          if (result.status === 'rate_limited' && event.attempts < 9) await this.deps.outbox.retry(event, lease, Math.max(1, result.retryAfter));
          // sendMessage has no idempotency key and an error may mean an accepted
          // send whose response was lost. Retry only proven pre-send failures/429.
          else await this.deps.outbox.finish(event, lease, result.status === 'ok' ? 'sent'
            : result.status === 'error' ? 'unknown' : 'skipped');
        } catch {
          if (sending) await this.deps.outbox.finish(event, lease, 'unknown');
          else if (event.attempts < 5) await this.deps.outbox.retry(event, lease, 30 * (event.attempts + 1));
          else await this.deps.outbox.finish(event, lease, 'rejected');
        }
      }
    } finally { this.running = false; }
  }
}
