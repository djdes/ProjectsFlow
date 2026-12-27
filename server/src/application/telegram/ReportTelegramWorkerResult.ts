import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import { requireDispatcherAccess } from '../project/projectAccess.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { TaskCommitRepository } from '../task/TaskCommitRepository.js';
import type { TaskCommentRepository } from '../task/TaskCommentRepository.js';
import type { TelegramClient } from './TelegramClient.js';
import type { TelegramTaskOriginRepository } from './TelegramTaskOriginRepository.js';
import type { Task } from '../../domain/task/Task.js';
import type { TelegramWorkerResultOutbox, WorkerResultDelivery, WorkerResultDestination } from './TelegramWorkerResultOutbox.js';
import { escapeTelegramHtml } from './telegramMarkdown.js';
import type { UserRepository } from '../user/UserRepository.js';
import { telegramPersonMention } from './telegramMention.js';
import { incidentSigningKey, readIncidentOrigin, stripIntakeOrigin } from './composer/incidentIntake.js';

type Deps = {
  readonly origins: Pick<TelegramTaskOriginRepository, 'getByTask'>;
  readonly outbox: TelegramWorkerResultOutbox;
  readonly destinations?: { resolve(task: Task): Promise<WorkerResultDestination | null> };
  readonly tasks: Pick<TaskRepository, 'getById'>;
  readonly commits: Pick<TaskCommitRepository, 'listByTask'>;
  // Комментарии воркера этого прогона: по ним видно, выкачено ли в прод (строка «Уже в проде»).
  readonly comments?: Pick<TaskCommentRepository, 'listByTask'>;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly client: Pick<TelegramClient, 'sendMessage'>;
  readonly users?: Pick<UserRepository, 'getTelegramLink'>;
  // Группа в режиме incident (spec 2026-11-17, раздел 3): ответ простым языком, без Git.
  // Смешанная группа (db/193): isMixed — простой язык только задачам воркеру (подписанный
  // источник из этой группы); задачам людей — обычный отчёт с коммитом.
  readonly incidentChats?: { isIncident(chatId: number): Promise<boolean>; isMixed?(chatId: number): Promise<boolean> };
  readonly now: () => Date;
  readonly idGen: () => string;
};

const RETRY_MS = 60_000;
const CLAIM_MS = 5 * 60_000;
const COMMIT_WAIT_MS = 5 * 60_000;
const RECONCILE_INTERVAL_MS = 5 * 60_000;
const compact = (text: string, max: number): string =>
  text.replace(/\s+/g, ' ').replace(/[*_`#]/g, '').trim().slice(0, max);

export class ReportTelegramWorkerResult {
  private running = false;
  private lastReconcileAt: number | null = null;

  constructor(private readonly deps: Deps) {}

  async request(taskId: string, actorUserId: string): Promise<void> {
    const task = await this.deps.tasks.getById(taskId);
    // Moving a task to another project must not expose its new contents to the old group.
    if (!task || task.deletedAt) return;
    const destination = await this.destination(task);
    if (!destination) return;
    await requireDispatcherAccess(this.deps, task.projectId, actorUserId);
    if (task.status !== 'done' && task.status !== 'pending_approval') return;
    await this.enqueue(task, destination);
    this.wakeDue();
  }

  private async destination(task: Task): Promise<WorkerResultDestination | null> {
    if (this.deps.destinations) return this.deps.destinations.resolve(task);
    const origin = await this.deps.origins.getByTask(task.id);
    return origin?.projectId === task.projectId ? { ...origin, source: 'origin' } : null;
  }

  private async enqueue(task: Task, destination: WorkerResultDestination): Promise<void> {
    const completion = await this.deps.outbox.findCompletion(task.id, task.projectId);
    if (!completion) return;
    const origin = await this.deps.origins.getByTask(task.id);
    if (origin?.reportedAt && completion.startedAt <= origin.reportedAt) return;
    await this.deps.outbox.enqueue({ ...destination, id: this.deps.idGen(), completionKey: completion.key, requestedAt: this.deps.now() });
  }

  // Deliver already-queued outbox rows without running the heavier recovery scan.
  readonly wakeDue = (): void => {
    void this.deliverPending({ reconcile: false }).catch((error: unknown) =>
      console.warn('[telegram-worker-result] delivery failed', error),
    );
  };

  // Recover queued/failed deliveries on startup and periodically between requests.
  readonly wake = (): void => {
    void this.deliverPending().catch((error: unknown) =>
      console.warn('[telegram-worker-result] delivery failed', error),
    );
  };

  async deliverPending(opts?: { readonly reconcile?: boolean }): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const now = this.deps.now();
      const shouldReconcile =
        opts?.reconcile ??
        (this.lastReconcileAt === null || now.getTime() - this.lastReconcileAt >= RECONCILE_INTERVAL_MS);
      if (shouldReconcile) {
        this.lastReconcileAt = now.getTime();
        for (const taskId of await this.deps.outbox.listRecoverable(now, 500)) {
          const task = await this.deps.tasks.getById(taskId);
          if (!task || task.deletedAt || !['done', 'pending_approval'].includes(task.status)) continue;
          const destination = await this.destination(task);
          if (destination) await this.enqueue(task, destination);
        }
      }
      const due = await this.deps.outbox.listDue(this.deps.now(), 20);
      for (const origin of due) await this.deliver(origin);
    } finally {
      this.running = false;
    }
  }

  private async deliver(origin: WorkerResultDelivery): Promise<void> {
    const now = this.deps.now();
    const token = this.deps.idGen();
    if (!(await this.deps.outbox.claim(origin.id, token, now, new Date(now.getTime() + CLAIM_MS)))) return;
    try {
      const task = await this.deps.tasks.getById(origin.taskId);
      if (!task || task.deletedAt || task.projectId !== origin.projectId) {
        await this.deps.outbox.finish(origin.id, token, now);
        return;
      }
      const destination = await this.destination(task);
      if (!destination || destination.source !== origin.source || destination.chatId !== origin.chatId) {
        await this.deps.outbox.finish(origin.id, token, now);
        return;
      }
      if (task.status !== 'done' && task.status !== 'pending_approval') {
        await this.deps.outbox.retry(origin.id, token, new Date(now.getTime() + RETRY_MS));
        return;
      }
      const completion = await this.deps.outbox.findCompletion(task.id, task.projectId);
      if (!completion || completion.key !== origin.completionKey) {
        await this.deps.outbox.finish(origin.id, token, now);
        return;
      }
      const description = stripIntakeOrigin(task.description ?? '') || 'Задача';
      const title = compact(description.split('\n')[0] ?? description, 140);
      if (await this.isIncident(origin.chatId) || (await this.isMixedWorkerTask(origin.chatId, task))) {
        // Автор обращения — не разработчик: без коммитов и технических слов. Отмечаем его самого
        // (не исполнителя), пишем простыми словами, что сделано и как проверить, и как попросить правку.
        const base = task.status === 'pending_approval'
          ? `✅ Исправление по вашему обращению готово и ждёт проверки ответственным: ${escapeTelegramHtml(title)}`
          : `✅ Готово — проблему исправили: ${escapeTelegramHtml(title)}`;
        const author = await this.authorMention(task);
        const summary = await this.resultSummary(task.id, completion.startedAt);
        const prod = await this.prodLine(task.id, completion.startedAt);
        const text = [
          author, base, summary, prod,
          'Если что-то не так, ответьте на это сообщение — опишите, что поправить.',
        ].filter(Boolean).join('\n');
        await this.send(origin, token, now, task.id, text);
        return;
      }
      const commits = await this.deps.commits.listByTask(task.id);
      const commit = [...commits].sort((a, b) => b.committedAt.getTime() - a.committedAt.getTime())[0];
      // Auto-linking can lag behind completion. Give it time before reporting no commit.
      if (!commit && now.getTime() - origin.requestedAt.getTime() < COMMIT_WAIT_MS) {
        await this.deps.outbox.retry(origin.id, token, new Date(now.getTime() + RETRY_MS));
        return;
      }
      const status = task.status === 'pending_approval' ? 'Воркер закончил — на утверждении' : 'Воркер выполнил';
      // The task title describes the result. Raw git subjects can contain terminal mojibake
      // and technical bookkeeping; the verified commit remains available through its link.
      // No supplied URLs or claims about production: only a commit snapshot verified by LinkCommit.
      const commitLink = commit && /^https:\/\/github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+\/commit\/[a-f0-9]{7,64}$/i.test(commit.htmlUrl)
        ? `🔗 <a href="${escapeTelegramHtml(commit.htmlUrl)}">Коммит ${escapeTelegramHtml(commit.sha.slice(0, 7))}</a>`
        : 'Коммит к задаче не привязан.';
      const assignee = task.assignee;
      const mention = assignee
        ? telegramPersonMention(assignee.displayName, await this.deps.users?.getTelegramLink(assignee.userId) ?? null)
        : '';
      await this.send(origin, token, now, task.id,
        [mention, `✅ <b>${status}:</b> ${escapeTelegramHtml(title)}`, commitLink].filter(Boolean).join('\n'));
    } catch (error) {
      await this.deps.outbox.retry(origin.id, token, new Date(now.getTime() + RETRY_MS));
      console.warn('[telegram-worker-result] retry', origin.taskId, error);
    }
  }

  // Воркер сообщает о выкате в своих комментариях прогона (worker-prompt шаг 6г/7в):
  // «⚠️🚀 ДЕПЛОЙ …» — прод не обновлён; «прод обновлён» / «деплой ОК» — уже в проде.
  // Нет ни того, ни другого (сборки без деплоя, snapshot) — про прод ничего не пишем.
  private async prodLine(taskId: string, since: Date): Promise<string | null> {
    if (!this.deps.comments) return null;
    const comments = await this.deps.comments.listByTask(taskId).catch(() => []);
    return prodStatusLine(comments
      .filter((c) => c.actorKind !== 'user' && c.createdAt.getTime() >= since.getTime())
      .map((c) => c.body));
  }

  // Кто поставил задачу: привязанный Telegram создателя, иначе отправитель из подписанного
  // источника обращения (id и «Имя (@username)» из группы).
  private async authorMention(task: Task): Promise<string> {
    if (task.createdBy && this.deps.users) {
      const link = await this.deps.users.getTelegramLink(task.createdBy).catch(() => null);
      if (link) return telegramPersonMention(task.creator?.displayName ?? link.telegramFirstName ?? 'Автор', link);
    }
    const signed = readIncidentOrigin(task.description ?? '', incidentSigningKey());
    if (!signed || !Number.isSafeInteger(signed.userId) || signed.userId <= 0) return '';
    const m = /^(.*?)\s*\(@([A-Za-z0-9_]{5,32})\)\s*$/.exec(signed.senderName ?? '');
    const name = (m ? m[1] : signed.senderName)?.trim() || 'Автор';
    return telegramPersonMention(name, {
      telegramUserId: signed.userId, telegramUsername: m ? m[2]! : null,
    });
  }

  // Итог простыми словами: воркер пишет его последним комментарием прогона с меткой
  // `<!-- pf-result-summary -->` («Что сделано» + «Как проверить»). Нет такого — без итога.
  private async resultSummary(taskId: string, since: Date): Promise<string | null> {
    if (!this.deps.comments) return null;
    const comments = await this.deps.comments.listByTask(taskId).catch(() => []);
    const last = comments
      .filter((c) => c.actorKind !== 'user' && c.createdAt.getTime() >= since.getTime() && c.body.includes(RESULT_SUMMARY_MARKER))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .at(-1);
    return last ? formatResultSummary(last.body) : null;
  }

  private async isMixedWorkerTask(chatId: number, task: Task): Promise<boolean> {
    if (!this.deps.incidentChats?.isMixed) return false;
    const signed = readIncidentOrigin(task.description ?? '', incidentSigningKey());
    if (!signed || signed.chatId !== chatId || signed.mode !== 'mixed') return false;
    return this.deps.incidentChats.isMixed(chatId).catch(() => false);
  }

  private async isIncident(chatId: number): Promise<boolean> {
    if (!this.deps.incidentChats) return false;
    return this.deps.incidentChats.isIncident(chatId).catch(() => false);
  }

  private async send(origin: WorkerResultDelivery, token: string, now: Date, taskId: string, text: string): Promise<void> {
    const result = await this.deps.client.sendMessage({
      chatId: origin.chatId,
      replyToMessageId: origin.messageId ?? undefined,
      text,
      parseMode: 'HTML',
      disableWebPagePreview: true,
    });
    if (result.kind === 'ok' || result.kind === 'forbidden') {
      await this.deps.outbox.finish(origin.id, token, now);
      if (result.kind === 'ok') console.info('[telegram-worker-result] sent', taskId, result.messageId);
      else console.warn('[telegram-worker-result] forbidden', taskId);
    } else {
      const delay = result.kind === 'rate_limited' ? Math.max(result.retryAfter * 1000, RETRY_MS) : RETRY_MS;
      await this.deps.outbox.retry(origin.id, token, new Date(now.getTime() + delay));
    }
  }
}

export const RESULT_SUMMARY_MARKER = '<!-- pf-result-summary -->';
const SUMMARY_MAX = 1500;

// Комментарий воркера → текст для Telegram (HTML): без HTML-комментариев и markdown-разметки,
// заголовки разделов жирным, не длиннее SUMMARY_MAX.
export function formatResultSummary(body: string): string | null {
  const plain = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!plain) return null;
  const cut = plain.length > SUMMARY_MAX ? plain.slice(0, SUMMARY_MAX).replace(/\s+\S*$/, '') + '…' : plain;
  return escapeTelegramHtml(cut).replace(/^(Что сделано|Как проверить):/gm, '<b>$1:</b>');
}

export function prodStatusLine(workerCommentBodies: readonly string[]): string | null {
  if (workerCommentBodies.some((b) => /ДЕПЛОЙ (?:В GITHUB ACTIONS )?(?:УПАЛ|НЕ ПРОШЁЛ)|ПРОД НЕ ОБНОВЛЁН|прод НЕ обновл/i.test(b))) {
    return '⚠️ В прод пока не выкачено — сообщим отдельно.';
  }
  if (workerCommentBodies.some((b) => /прод(?:е)? обновл[её]н|деплой ОК|выкачено в прод|установлено в прод/i.test(b))) {
    return '🚀 Уже в проде.';
  }
  return null;
}
