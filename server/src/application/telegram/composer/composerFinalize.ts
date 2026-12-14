import { stripIntakeOrigin } from './incidentIntake.js';
import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { endOfWeekDeadline } from './defaultDeadline.js';
import { markdownToTelegramHtml } from '../telegramMarkdown.js';
import { runModeKeyboard } from './composerCallbackData.js';
import { DEFAULT_COLUMN } from './composerConstants.js';
import { type ComposerCtx, composerNow } from './composerContext.js';
import { edit } from './composerIo.js';
import { mixedWorkerAcceptedText } from './composerMixedText.js';
import { attachDraftAttachments, attachmentResultText, isCSharpFixerDraft, isIncidentGroupDraft, markFromGroup, markMixedWorkerFromGroup, mixedWorkerOrigin, originWorkspaceFor, postOriginalComment, rememberOrigin, standardGroup } from './composerOrigins.js';
import { retryOrClose } from './composerRetry.js';
import { createdTaskMetadata, destinationLabel, inboxFor, spaceNames, taskUrl } from './composerTaskInfo.js';
import { escapeHtml, excerpt, permanentFailureReason } from './composerText.js';
import { workspaceForInbox } from './composerWorkspace.js';
import { holdForWorkspace } from './composerWorkspaceFlow.js';

export async function finalize(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  userId: string,
  chatId: number,
  messageId: number | undefined,
  cqId: string | null,
  opts: {
    readonly alreadyClaimed?: boolean;
    readonly automatic?: boolean;
    // Текст задачи перефразирован — в комментарий «Оригинал сообщения» кладём исходный.
    readonly originalText?: string;
  } = {},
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
  if (draft.offered?.projects?.length) {
    await holdForWorkspace(c, draft, chatId, messageId, cqId, opts.automatic === true,
      'Сначала выбери проект — его пространство подписано на кнопке.');
    return;
  }
  const text = (draft.taskText ?? '').trim();
  if (text.length === 0) {
    await c.deps.drafts.patch(draft.id, { status: 'cancelled' });
    if (cqId) {
      await c.deps.client.answerCallbackQuery(cqId, {
        text: 'Пустой текст задачи.',
        showAlert: true,
      });
    }
    return;
  }

  // Без проекта задача ляжет во «Входящие» — в пространство, которое решил бот или выбрал
  // человек. Не решено и положить некуда — ждём выбора, ничего не создаём.
  let inboxWorkspaceId: string | undefined;
  if (!draft.projectId) {
    const workspace = await workspaceForInbox(c, draft, opts.automatic === true);
    if (workspace === 'blocked') {
      await holdForWorkspace(c, draft, chatId, messageId, cqId, opts.automatic === true);
      return;
    }
    inboxWorkspaceId = workspace;
  }

  try {
    // Same rule as finalizeSegments: no project + a delegate → the assignee's inbox.
    const delegateUserId =
      draft.assigneeUserId && draft.assigneeUserId !== userId ? draft.assigneeUserId : null;
    const inboxOwnerId = delegateUserId ?? userId;
    const delegatedInbox = !draft.projectId && inboxOwnerId !== userId;
    const targetId =
      draft.projectId ?? (await inboxFor(c, inboxOwnerId, userId, inboxWorkspaceId)).id;
    if (draft.targetStatus === 'todo') await c.deps.workerPolicy?.requireEnabledForProject(targetId);
    const mixedOrigin = mixedWorkerOrigin(c, draft);
    const group = isCSharpFixerDraft(c, draft) && !mixedOrigin ? null : await standardGroup(c, chatId);
    const task = await c.deps.createTask.execute({
      projectId: targetId,
      ownerUserId: userId,
      description: text,
      status: isCSharpFixerDraft(c, draft) ? 'backlog' : draft.targetStatus ?? DEFAULT_COLUMN,
      ralphMode: isCSharpFixerDraft(c, draft) ? 'silent' : undefined,
      // Инцидент группы — полный конвейер (spec 2026-11-17, раздел 3); CSharpFixer — как раньше.
      // Смешанная группа (db/193) — по флагу проекта, зафиксированному в подписанном источнике.
      runMode: mixedOrigin ? mixedOrigin.runMode ?? 'quick' : isIncidentGroupDraft(c, draft) ? 'full' : undefined,
      assigneeUserId: draft.assigneeUserId ?? userId,
      // Ручной путь (без AI-сегментов) срока не собирает вовсе — без явного значения
      // CreateTask поставил бы «сегодня». Держим то же правило, что и для сегментов.
      deadline: endOfWeekDeadline(composerNow(c)),
      allowInboxDelegation: delegatedInbox,
      // Общий проект (db/182): задача из чата пространства — задача этого пространства.
      // Из рабочей группы — в основное пространство проекта (db/190).
      originWorkspaceId: await originWorkspaceFor(c, draft, draft.projectId, group),
    });
    // Сразу закрываем claim после успешного createTask. Всё ниже — best-effort оформление;
    // его сбой не должен вернуть уже созданную задачу в очередь и породить дубль.
    await c.deps.drafts.patch(draft.id, { status: 'confirmed' });
    await rememberOrigin(c, chatId, draft.tgMessageId, task.id, targetId, text);
    if (mixedOrigin) await markMixedWorkerFromGroup(c, group, chatId, task.id, mixedOrigin.senderName);
    else await markFromGroup(c, group, chatId, task, targetId, userId, text);
    await postOriginalComment(c, task.id, targetId, userId, opts.originalText ?? text, [], draft.replyContext);
    const attachmentResult = await attachDraftAttachments(c,
      draft.attachments,
      task.id,
      targetId,
      userId,
      text,
    );
    if (isCSharpFixerDraft(c, draft)) {
      if (attachmentResult.failed > 0 || !c.deps.moveTask) {
        if (messageId) await edit(c, chatId, messageId,
          '⚠️ Запрос сохранён, но загрузка вложений не завершена. Администратор проверит журнал; повторять сообщение не нужно.');
        return;
      }
      await c.deps.moveTask.execute({
        projectId: targetId, ownerUserId: userId, taskId: task.id,
        targetStatus: 'todo', beforeTaskId: null, afterTaskId: null,
      });
    }
    if (messageId) {
      await c.deps.taskMessages.upsert({
        tgChatId: chatId,
        tgMessageId: messageId,
        recipientUserId: userId,
        taskId: task.id,
        projectId: targetId,
      });
    }

    const projName = await destinationLabel(c,
      draft.projectId,
      inboxWorkspaceId,
      await spaceNames(c, userId),
    );
    const metadata = await createdTaskMetadata(c,
      task.assignee?.displayName, targetId, draft.targetStatus,
    );
    const automatic = opts.automatic && !isCSharpFixerDraft(c, draft) ? '\n\n⏱ Создано автоматически через 10 минут.' : '';
    const attachmentSuffix = attachmentResultText(c, attachmentResult);
    if (messageId) {
      await edit(c,
        chatId,
        messageId,
        isCSharpFixerDraft(c, draft)
          ? mixedOrigin
            ? `${mixedWorkerAcceptedText(projName)}${attachmentSuffix}`
            : isIncidentGroupDraft(c, draft)
            ? `🛠 Запрос принят в работу. Ответим здесь, когда будет результат.${attachmentSuffix}`
            : `🛠 Запрос передан CSharpFixer. Проверю скрипт и сообщу результат здесь.${attachmentSuffix}`
          : `✅ Задача создана в <b>${escapeHtml(projName)}</b>.\n${metadata}\n📝 ${markdownToTelegramHtml(excerpt(stripIntakeOrigin(text)))}\n🔗 <a href="${taskUrl(c, targetId, task.id)}">Открыть задачу</a>${attachmentSuffix}${automatic}\n\n↩️ Ответь на это сообщение, чтобы добавить комментарий.`,
        // Проект распознан — предлагаем режим запуска воркера (по умолчанию «обычное»).
        // Только задаче воркеру (колонка todo): у задачи человеку режим воркера ни к чему.
        draft.projectId && draft.targetStatus === 'todo' && !isCSharpFixerDraft(c, draft) && c.deps.updateTask
          ? runModeKeyboard(task.id)
          : undefined,
      );
    }
    if (cqId) {
      await c.deps.client.answerCallbackQuery(cqId, {
        text: draft.assigneeUserId ? 'Создано и назначено' : 'Создано',
      });
    }
  } catch (err) {
    console.warn('[tg-composer] finalize failed:', err);
    const permanent = permanentFailureReason(err);
    const closed = await retryOrClose(c, draft, permanent === null);
    const why = permanent ? `: ${permanent}` : '';
    if (closed && messageId) {
      await edit(c,
        chatId,
        messageId,
        isCSharpFixerDraft(c, draft)
          ? '⚠️ Запрос сохранён, но не принят в работу. Администратор проверит подключение; повторять сообщение не требуется.'
          : `⚠️ Не удалось создать задачу${why}.\n📝 ${markdownToTelegramHtml(excerpt(stripIntakeOrigin(text)))}\n\n⛔ Черновик закрыт — поправьте и отправьте сообщение заново.`,
      );
    }
    if (cqId) {
      await c.deps.client.answerCallbackQuery(cqId, {
        text: closed
          ? `Не удалось создать задачу${why}.`
          : 'Не удалось создать задачу. Повторю автоматически через минуту.',
        showAlert: true,
      });
    }
  }
}
