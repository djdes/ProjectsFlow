import { csharpFixerConfig } from './csharpFixerIntake.js';
import { incidentSigningKey, readIncidentOrigin, type IncidentOrigin, stripIntakeOrigin } from './incidentIntake.js';
import { type TelegramTaskDraft, type TelegramDraftAttachment, type TelegramDraftSegment, type TelegramReplyContext } from '../TelegramTaskDraftRepository.js';
import { type Task } from '../../../domain/task/Task.js';
import { markdownToTelegramHtml } from '../telegramMarkdown.js';
import { type ComposerCtx } from './composerContext.js';
import { activeColumn, same } from './composerDraftHelpers.js';
import { projNameOf, taskUrl } from './composerTaskInfo.js';
import { escapeHtml, excerpt, mdLinkLabel, replyContextBlock } from './composerText.js';
import { type AttachmentDownloadCache, type AttachmentResult, type RelatedTaskLink, type ReplyDefaults } from './composerTypes.js';

// Черновик «тихого» обращения: старый CSharpFixer-чат (env) или группа в режиме incident.
export function isCSharpFixerDraft(c: ComposerCtx, draft: TelegramTaskDraft): boolean {
  return isLegacyCSharpFixerDraft(c, draft) || isIncidentGroupDraft(c, draft);
}

export function isLegacyCSharpFixerDraft(c: ComposerCtx, draft: TelegramTaskDraft): boolean {
  const config = process.env.CSHARP_FIXER_CHAT_ID === String(draft.tgChatId) ? csharpFixerConfig() : null;
  return config !== null && draft.projectId === config.projectId && draft.tgChatId === config.chatId;
}

// Подпись проверяется: обычный участник не сделает «инцидент», вставив маркер в текст.
export function isIncidentGroupDraft(c: ComposerCtx, draft: TelegramTaskDraft): boolean {
  const origin = readIncidentOrigin(draft.taskText ?? '', incidentSigningKey());
  return origin !== null && origin.chatId === draft.tgChatId && origin.projectId === draft.projectId;
}

// Подписанный источник задачи воркеру смешанной группы (db/193). null — не она.
export function mixedWorkerOrigin(c: ComposerCtx, draft: TelegramTaskDraft): IncidentOrigin | null {
  if (!isIncidentGroupDraft(c, draft)) return null;
  const origin = readIncidentOrigin(draft.taskText ?? '', incidentSigningKey());
  return origin?.mode === 'mixed' ? origin : null;
}

// Пометка «из группы «…»» на задаче воркеру смешанной группы: автор — человек из Telegram
// (аккаунта может не быть), уведомлять некого — задачу ведёт воркер. Best-effort.
export async function markMixedWorkerFromGroup(
  c: ComposerCtx,
  group: { readonly title: string | null } | null,
  chatId: number,
  taskId: string,
  senderName: string,
): Promise<void> {
  try {
    await c.deps.groupOrigins?.setGroupOrigin(taskId, {
      chatId, title: group?.title ?? null, authorUserId: null, authorName: senderName.trim() || null,
    });
  } catch (err) {
    console.warn('[tg-mixed] group origin failed:', err);
  }
}

// Рабочая группа обычного режима (db/190), из которой ставят задачу. null — личка или не она.
export async function standardGroup(c: ComposerCtx, chatId: number): Promise<{ readonly title: string | null } | null> {
  if (chatId >= 0 || !c.deps.groupProjects?.standardGroupInfo) return null;
  return c.deps.groupProjects.standardGroupInfo(chatId).catch((err) => {
    console.warn('[tg-composer] group info lookup failed:', err);
    return null;
  });
}

// Пространство создания задачи. Из рабочей группы — основное пространство проекта, даже
// если группа принадлежит пространству, которому проект только расшарен (db/190):
// CreateTask всё равно сверит, что автор там состоит, иначе возьмёт доступное ему.
export async function originWorkspaceFor(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  projectId: string | null,
  group: { readonly title: string | null } | null,
): Promise<string | null> {
  if (group && projectId) {
    const project = await c.deps.projects.getById(projectId).catch(() => null);
    if (project && !project.isInbox && project.workspaceId) return project.workspaceId;
  }
  return draft.workspaceId ?? null;
}

// Пометка «из группы» + уведомление ответственному. Best-effort: задача уже создана.
export async function markFromGroup(
  c: ComposerCtx,
  group: { readonly title: string | null } | null,
  chatId: number,
  task: Task,
  projectId: string,
  authorUserId: string,
  text: string,
): Promise<void> {
  if (!group) return;
  try {
    const author = await c.deps.users.getById(authorUserId).catch(() => null);
    const authorName = author?.displayName ?? null;
    await c.deps.groupOrigins?.setGroupOrigin(task.id, {
      chatId, title: group.title, authorUserId, authorName,
    });
    const assigneeId = task.assignee?.userId;
    if (!assigneeId || assigneeId === authorUserId) return;
    const projName = await projNameOf(c, projectId);
    const from = group.title ? ` из группы «${escapeHtml(group.title)}»` : ' из рабочей группы';
    const by = authorName ? ` от ${escapeHtml(authorName)}` : '';
    await c.deps.sendNotification.execute({
      userId: assigneeId,
      kind: 'task_changed',
      taskId: task.id,
      projectId,
      text:
        `📌 Новая задача${from}${by}\n` +
        `📁 <b>${escapeHtml(projName)}</b>\n` +
        `📝 ${markdownToTelegramHtml(excerpt(stripIntakeOrigin(text)))}\n` +
        `🔗 <a href="${taskUrl(c, projectId, task.id)}">Открыть задачу</a>`,
    });
  } catch (err) {
    console.warn('[tg-composer] group origin/notify failed:', err);
  }
}

export async function rememberOrigin(
  c: ComposerCtx,
  chatId: number,
  messageId: number | null,
  taskId: string,
  projectId: string,
  text?: string,
): Promise<void> {
  // CSharpFixer preserves the real reporter and owns its durable result delivery.
  const config = process.env.CSHARP_FIXER_CHAT_ID === String(chatId) ? csharpFixerConfig() : null;
  if (config !== null && projectId === config.projectId) return;
  // Инцидент группы: результат — reply на исходное сообщение автора (оно в том же топике).
  const incident = text ? readIncidentOrigin(text, incidentSigningKey()) : null;
  const replyTo = incident && incident.chatId === chatId && incident.projectId === projectId
    ? incident.messageId : messageId;
  await c.deps.taskOrigins?.attach({ chatId, messageId: replyTo, taskId, projectId });
}

/**
 * Проверяет предложенное моделью «дополню существующую задачу» (B3).
 *
 * Возвращает цель дополнения только если задача реально существует, жива и лежит в том
 * же проекте, который сегмент выбрал (то есть в проекте, доступном пользователю — список
 * кандидатов собирается по его правам). Иначе — null, и сегмент создаётся обычной новой
 * задачей: галлюцинация id не должна ни ронять создание, ни утаскивать текст в чужую задачу.
 */
export async function resolveAppendTarget(
  c: ComposerCtx,
  seg: TelegramDraftSegment,
): Promise<{ taskId: string; projectId: string; excerpt: string; description: string } | null> {
  const taskId = seg.existingTaskId?.trim();
  if (!taskId || !c.deps.tasks) return null;
  try {
    const task = await c.deps.tasks.getById(taskId);
    if (!task || task.deletedAt) return null;
    // Проект сегмента — единственный, про который мы знаем, что он доступен автору.
    // Без совпадения дополнение ушло бы в задачу, которую пользователь мог и не видеть.
    if (!seg.projectId || task.projectId !== seg.projectId) return null;
    return {
      taskId: task.id,
      description: task.description ?? '',
      projectId: task.projectId,
      excerpt: (task.description ?? '').split('\n')[0]?.trim() ?? '',
    };
  } catch (err) {
    console.warn('[tg-composer] resolveAppendTarget failed:', err);
    return null;
  }
}

// Задача ответом на сообщение, из которого уже сделали задачу («ещё …» в продолжение): берём
// контекст той задачи — проект, ответственного и колонку. Одна задача — какая она сейчас (её
// могли перенести, например, в «В работе»); несколько — то, что у них было общим в черновике.
// null — то сообщение задачей не становилось.
export async function replyDefaults(c: ComposerCtx, chatId: number, replyToMessageId: number): Promise<ReplyDefaults | null> {
  try {
    const source = await c.deps.drafts.findBySourceKey(`m:${chatId}:${replyToMessageId}`);
    if (!source || source.status !== 'confirmed') return null;
    const link =
      source.tgMessageId !== null
        ? await c.deps.taskMessages.findByMessage(chatId, source.tgMessageId)
        : null;
    const task = link && c.deps.tasks ? await c.deps.tasks.getById(link.taskId) : null;
    if (task && !task.deletedAt) {
      const project = await c.deps.projects.getById(task.projectId);
      return {
        // «Входящие» как проект не наследуем: их выбирают по ответственному (см. inboxFor).
        projectId: project && !project.isInbox ? project.id : null,
        assigneeUserId: task.assignee.userId,
        status: activeColumn(task.status),
      };
    }
    const segments = (source.segments ?? []).filter((seg) => seg.included);
    if (segments.length > 0) {
      return {
        projectId: same(segments.map((seg) => seg.projectId)),
        assigneeUserId: same(segments.map((seg) => seg.assigneeUserId)),
        status: activeColumn(same(segments.map((seg) => seg.targetStatus ?? null))),
      };
    }
    return {
      projectId: source.projectId,
      assigneeUserId: source.assigneeUserId,
      status: activeColumn(source.targetStatus),
    };
  } catch (err) {
    console.warn('[tg-composer] reply defaults failed:', err);
    return null;
  }
}

// Оригинал исходного TG-сообщения — первым комментарием созданной задачи: пользователь
// видит, что именно он писал, до AI-перефраза. Best-effort: CreateTaskComment гоняет
// requireTaskModifyAccess и может отказать (например, делегированная inbox-задача) —
// сбой комментария не должен валить уже созданную задачу.
export async function postOriginalComment(
  c: ComposerCtx,
  taskId: string,
  projectId: string,
  userId: string,
  original: string,
  siblings: readonly RelatedTaskLink[] = [],
  // Сообщение, ответом на которое поставили задачу, — цитатой после оригинала.
  reply: TelegramReplyContext | null = null,
): Promise<void> {
  const text = original.trim();
  const replyBlock = replyContextBlock(reply);
  if (text.length === 0 && replyBlock.length === 0) return;
  const body = [
    text ? `**Оригинал сообщения:**\n\n${text}` : '',
    replyBlock,
    relatedTasksBlock(c, siblings),
  ]
    .filter((part) => part.length > 0)
    .join('\n\n');
  try {
    await c.deps.createTaskComment.execute({
      projectId,
      taskId,
      ownerUserId: userId,
      body,
      actorKind: 'agent',
      agentName: 'telegram-composer',
    });
  } catch (err) {
    console.warn('[tg-composer] postOriginalComment failed:', err);
  }
}

// Перекрёстные ссылки на остальные задачи, созданные из ТОГО ЖЕ сообщения. Одно письмо
// часто распадается на несколько задач, и из карточки должно быть видно её «родню» —
// иначе контекст соседних пунктов теряется. Пустой список → блока нет.
export function relatedTasksBlock(c: ComposerCtx, siblings: readonly RelatedTaskLink[]): string {
  if (siblings.length === 0) return '';
  const base = c.deps.appUrl.replace(/\/$/, '');
  const lines = siblings.map(
    (s) => `- [${mdLinkLabel(s.label)}](${base}/projects/${s.projectId}?task=${s.taskId})`,
  );
  return `**Связанные задачи из этого же сообщения:**\n\n${lines.join('\n')}`;
}

// Telegram files become ordinary task attachments. Native photos also remain figure blocks in
// the description; documents (including an image explicitly sent "as file") stay files.
// One failed download/upload never rolls back already created tasks.
export async function attachDraftAttachments(
  c: ComposerCtx,
  attachments: readonly TelegramDraftAttachment[],
  taskId: string,
  projectId: string,
  actorUserId: string,
  description: string,
  downloadCache: AttachmentDownloadCache = new Map(),
): Promise<AttachmentResult> {
  const download = c.deps.client.downloadFile?.bind(c.deps.client);
  const upload = c.deps.uploadAttachment;
  const update = c.deps.updateTask;
  if (attachments.length === 0) return { attached: 0, failed: 0 };
  if (!download || !upload) return { attached: 0, failed: attachments.length };

  const figures: string[] = [];
  let attached = 0;
  let failed = 0;
  for (const source of attachments) {
    try {
      let pending = downloadCache.get(source.key);
      if (!pending) {
        pending = download(source.fileId);
        downloadCache.set(source.key, pending);
      }
      const file = await pending;
      if (!file) {
        failed += 1;
        continue;
      }
      const attachment = await upload.execute({
        projectId,
        ownerUserId: actorUserId,
        taskId,
        filename: source.filename || file.filename,
        mimeType: source.mimeType || file.mimeType,
        data: file.data,
      });
      attached += 1;
      if (source.kind === 'photo') {
        figures.push(
          `<figure data-figure-image><img src="/api/attachments/${attachment.id}" alt="" /></figure>`,
        );
      }
    } catch (err) {
      failed += 1;
      console.warn('[tg-composer] Telegram attachment failed:', err);
    }
  }
  if (figures.length > 0 && update) {
    try {
      await update.execute({
        projectId,
        ownerUserId: actorUserId,
        taskId,
        description: `${description.trim()}\n\n${figures.join('\n\n')}`,
      });
    } catch (err) {
      console.warn('[tg-composer] Telegram photo description update failed:', err);
    }
  }
  return { attached, failed };
}

export function attachmentResultText(c: ComposerCtx, result: AttachmentResult): string {
  if (result.attached === 0 && result.failed === 0) return '';
  const ok = result.attached > 0 ? `\n📎 Вложений прикреплено: ${result.attached}` : '';
  const failed = result.failed > 0 ? `\n⚠️ Не удалось прикрепить: ${result.failed}` : '';
  return `${ok}${failed}`;
}
