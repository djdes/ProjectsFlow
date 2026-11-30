import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { runModeKeyboard } from './composerCallbackData.js';
import { DEFAULT_COLUMN } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { edit } from './composerIo.js';
import { attachDraftAttachments, attachmentResultText, markFromGroup, originWorkspaceFor, postOriginalComment, rememberOrigin, resolveAppendTarget, standardGroup } from './composerOrigins.js';
import { retryOrClose } from './composerRetry.js';
import { createdTaskMetadata, destinationLabel, inboxFor, spaceNames, taskUrl } from './composerTaskInfo.js';
import { escapeHtml, excerpt, permanentFailureReason } from './composerText.js';
import { type AttachmentDownloadCache, type AttachmentResult } from './composerTypes.js';
import { workspaceForInbox } from './composerWorkspace.js';
import { holdForWorkspace } from './composerWorkspaceFlow.js';

// Создать все включённые сегменты. Ошибка одного не валит остальные.
export async function finalizeSegments(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  userId: string,
  chatId: number,
  messageId: number | undefined,
  cqId: string | null,
  opts: { readonly alreadyClaimed?: boolean; readonly automatic?: boolean } = {},
): Promise<void> {
  const claimed = opts.alreadyClaimed
    ? draft
    : await c.deps.drafts.claimForConfirmation(draft.id, false);
  if (!claimed) {
    if (cqId) {
      await c.deps.client.answerCallbackQuery(cqId, { text: 'Этот черновик уже обработан.' });
    }
    return;
  }
  draft = claimed;
  messageId ??= draft.tgMessageId ?? undefined;
  if (draft.segments?.some((segment) => segment.included && segment.projectChoices !== undefined)) {
    await holdForWorkspace(c, draft, chatId, messageId, cqId, opts.automatic === true,
      'Сначала выбери проект — его пространство подписано на кнопке.');
    return;
  }
  if (opts.automatic && draft.segments?.some((s) => s.included && s.isDuplicate && s.existingTaskId)) {
    await c.deps.drafts.parkConfirmation(draft.id);
    return;
  }
  const segmentEntries = (draft.segments ?? [])
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => segment.included);
  if (segmentEntries.length === 0) {
    await c.deps.drafts.patch(draft.id, { status: 'cancelled' });
    if (cqId) {
      await c.deps.client.answerCallbackQuery(cqId, {
        text: 'Нет задач для создания.',
        showAlert: true,
      });
    }
    return;
  }
  // Задачи без проекта лягут во «Входящие» решённого или выбранного пространства. Не решено и
  // положить некуда — не создаём ни одной: карточка ждёт выбора целиком.
  let inboxWorkspaceId: string | undefined;
  if (segmentEntries.some(({ segment }) => !segment.projectId)) {
    const workspace = await workspaceForInbox(c, draft, opts.automatic === true);
    if (workspace === 'blocked') {
      await holdForWorkspace(c, draft, chatId, messageId, cqId, opts.automatic === true);
      return;
    }
    inboxWorkspaceId = workspace;
  }
  const spaces = await spaceNames(c, userId);
  let created = 0;
  // Сегменты, ушедшие комментарием в существующую задачу (B3), считаем отдельно:
  // «создано» про них врало бы, но и провалом это не является.
  let appended = 0;
  let failed = 0;
  // Сбои, которые повтор может исправить (БД, сеть). Только из-за них черновик повторяем.
  let retryable = 0;
  let lastTaskId: string | null = null;
  let lastProjectId: string | null = null;
  let lastFromProject = false;
  let lastToWorker = false;
  const createdTargets: {
    readonly segmentIndex: number;
    readonly taskId: string;
    readonly projectId: string;
    readonly description: string;
    // Подпись задачи в блоке «Связанные задачи» соседних комментариев.
    readonly label: string;
    // Фрагмент исходного сообщения, относящийся именно к этой задаче (null = весь текст).
    readonly sourceExcerpt: string | null;
  }[] = [];
  const summary: string[] = [];
  const group = await standardGroup(c, chatId);
  for (const { segment: seg, index: segmentIndex } of segmentEntries) {
    try {
      const title = seg.title.trim();
      const body = seg.body.trim();
      const description = title ? `**${title}**\n\n${body}` : body;
      if (description.trim().length === 0) {
        failed += 1;
        continue;
      }
      // Preserve the current description verbatim; never replace it with model output.
      const appendTo = await resolveAppendTarget(c, seg);
      if (appendTo) {
        if (seg.isDuplicate) {
          if (!c.deps.updateTask) throw new Error('Обновление описания недоступно');
          const stamp = (c.deps.now?.() ?? new Date()).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
          const source = seg.sourceExcerpt?.trim() || draft.taskText || description;
          await c.deps.updateTask.execute({
            projectId: appendTo.projectId, taskId: appendTo.taskId, ownerUserId: userId,
            description: `${appendTo.description}\n\n**Дополнение от ${stamp} (МСК)**\n\n${source}`,
          });
        } else await c.deps.createTaskComment.execute({
          projectId: appendTo.projectId,
          taskId: appendTo.taskId,
          ownerUserId: userId,
          body: description,
          actorKind: 'agent',
          agentName: 'telegram-composer',
        });
        appended += 1;
        if (created + appended === 1) {
          await c.deps.drafts.patch(draft.id, { status: 'confirmed' });
        }
        summary.push(
          `➕ дополнил задачу: ${escapeHtml(excerpt(appendTo.excerpt, 40))}`,
        );
        continue;
      }
      const assigneeUserId =
        seg.assigneeUserId && seg.assigneeUserId !== userId ? seg.assigneeUserId : null;
      // No project resolved but somebody is responsible → the task belongs in the
      // ASSIGNEE's inbox, not the author's. Otherwise a delegated task silently rots in
      // the author's inbox and gets re-sent days later as a duplicate. Authorship
      // (ownerUserId → created_by) stays with the sender.
      const inboxOwnerId = assigneeUserId ?? userId;
      const delegatedInbox = !seg.projectId && inboxOwnerId !== userId;
      const targetId =
        seg.projectId ?? (await inboxFor(c, inboxOwnerId, userId, inboxWorkspaceId)).id;
      if (seg.targetStatus === 'todo') await c.deps.workerPolicy?.requireEnabledForProject(targetId);
      const task = await c.deps.createTask.execute({
        projectId: targetId,
        ownerUserId: userId,
        description,
        status: seg.targetStatus ?? DEFAULT_COLUMN,
        deadline: seg.deadline,
        assigneeUserId: assigneeUserId ?? userId,
        allowInboxDelegation: delegatedInbox,
        taskType: seg.taskType ?? null,
        // Общий проект (db/182): задача из чата пространства — задача этого пространства.
        // Из рабочей группы — в основное пространство проекта (db/190).
        originWorkspaceId: await originWorkspaceFor(c, draft, seg.projectId, group),
      });
      created += 1;
      if (created === 1) {
        // Защита от дублей при падении на последующих сегментах/уведомлениях.
        await c.deps.drafts.patch(draft.id, { status: 'confirmed' });
      }
      await rememberOrigin(c, chatId, draft.tgMessageId, task.id, targetId);
      await markFromGroup(c, group, chatId, task, targetId, userId, description);
      createdTargets.push({
        segmentIndex,
        taskId: task.id,
        projectId: targetId,
        description,
        label: title || excerpt(body, 60),
        sourceExcerpt: seg.sourceExcerpt?.trim() || null,
      });
      lastTaskId = task.id;
      lastProjectId = targetId;
      lastFromProject = Boolean(seg.projectId);
      lastToWorker = seg.targetStatus === 'todo';
      // У делегированных — чьи это «Входящие»: иначе «→ Входящие» читается как свои.
      const projName = await destinationLabel(c,
        seg.projectId,
        inboxWorkspaceId,
        spaces,
        delegatedInbox ? (task.assignee?.displayName ?? 'ответственного') : undefined,
      );
      const metadata = await createdTaskMetadata(c,
        task.assignee?.displayName, targetId, seg.targetStatus,
      );
      summary.push(
        `✅ <a href="${taskUrl(c, targetId, task.id)}">${escapeHtml(title || excerpt(body, 40))}</a> → <b>${escapeHtml(projName)}</b>\n${metadata}`,
      );
    } catch (err) {
      console.warn('[tg-composer] finalizeSegments: segment failed:', err);
      failed += 1;
      const reason = permanentFailureReason(err);
      if (reason === null) retryable += 1;
      summary.push(
        `⚠️ ${escapeHtml(seg.title.trim() || excerpt(seg.body, 40))} — ${reason ?? 'не удалось'}`,
      );
    }
  }
  // Оригинал исходного сообщения — в каждую созданную задачу. Из одного сообщения на N
  // задач в каждую уходит ТОЛЬКО её фрагмент (sourceExcerpt), а не всё письмо целиком;
  // фрагмента нет (старый промпт/черновик) — падаем на полный текст, как раньше.
  // Плюс перекрёстные ссылки на остальные задачи, созданные из этого же сообщения.
  for (const target of createdTargets) {
    const siblings = createdTargets.filter((t) => t.taskId !== target.taskId);
    await postOriginalComment(c,
      target.taskId,
      target.projectId,
      userId,
      target.sourceExcerpt ?? draft.taskText ?? '',
      siblings,
      draft.replyContext,
    );
  }
  const downloadCache: AttachmentDownloadCache = new Map();
  let attachmentResult: AttachmentResult = { attached: 0, failed: 0 };
  for (const target of createdTargets) {
    const selected = draft.attachments.filter((attachment) =>
      attachment.targetSegmentIndexes.includes(target.segmentIndex),
    );
    const result = await attachDraftAttachments(c,
      selected,
      target.taskId,
      target.projectId,
      userId,
      target.description,
      downloadCache,
    );
    attachmentResult = {
      attached: attachmentResult.attached + result.attached,
      failed: attachmentResult.failed + result.failed,
    };
  }
  // Дополнение существующей задачи — такой же успешный исход, как создание: черновик
  // отработан, повторять его через минуту не нужно.
  const nothingDone = created + appended === 0;
  const closed = nothingDone && (await retryOrClose(c, draft, retryable > 0));
  // reply→комментарий: маппим сообщение только когда создана РОВНО одна задача (для N задач
  // одно сообщение к нескольким задачам однозначно не привязать).
  if (created === 1 && lastTaskId && lastProjectId && messageId) {
    await c.deps.taskMessages.upsert({
      tgChatId: chatId,
      tgMessageId: messageId,
      recipientUserId: userId,
      taskId: lastTaskId,
      projectId: lastProjectId,
    });
  }
  const autoSuffix =
    opts.automatic && created + appended > 0 ? ' · автоматически через 10 минут' : '';
  const appendedSuffix = appended > 0 ? `, дополнено: ${appended}` : '';
  const header =
    (failed === 0
      ? `✅ Создано задач: ${created}${appendedSuffix}`
      : `Создано: ${created}${appendedSuffix}, ошибок: ${failed}`) + autoSuffix;
  const attachmentSummary = attachmentResultText(c, attachmentResult).trim();
  const outcome = !nothingDone
    ? ''
    : closed
      ? '⛔ Черновик закрыт — поправьте и отправьте сообщение заново.'
      : '🔁 Повторю через минуту.';
  if (messageId) {
    await edit(c,
      chatId,
      messageId,
      [header, attachmentSummary, '', ...summary, outcome].filter(Boolean).join('\n'),
      // Одна задача в распознанном проекте — предлагаем режим запуска воркера (spec §5).
      created === 1 && lastFromProject && lastToWorker && lastTaskId && c.deps.updateTask
        ? runModeKeyboard(lastTaskId)
        : undefined,
    );
  }
  if (cqId) {
    await c.deps.client.answerCallbackQuery(cqId, {
      text: !nothingDone
        ? 'Готово'
        : closed
          ? 'Не удалось — черновик закрыт'
          : 'Не удалось — повторю через минуту',
    });
  }
}
