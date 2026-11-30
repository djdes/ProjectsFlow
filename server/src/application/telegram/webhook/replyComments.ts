import { splitDescription } from '../../../domain/task/digestFormat.js';
import { incidentSigningKey, readIncidentOrigin } from '../composer/incidentIntake.js';
import type { TelegramCallbackQuery } from '../composer/TelegramComposerService.js';
import { type ReplyCommentCandidate, resolveReplyCommentTarget } from '../replyCommentTarget.js';
import { REPLY_COMMENT_PICKER_LIMIT } from './constants.js';
import type { Ctx } from './context.js';
import { escapeHtml, excerptShort } from './format.js';
import { sendReply, sendReplyTo, workGroupFor } from './shared.js';

// Reply на наше сообщение → ralph-answer комментарий в задаче. Шаги:
//   1. Найти маппинг (chat, message) → (task, question, recipient).
//   2. Проверить что отправитель == адресат (нельзя отвечать за другого).
//   3. Создать коммент с маркером <!-- ralph-answer {...} --> от лица юзера.
//   4. Триггернуть MaybeReopenForClarification (auto-return awaiting → in_progress).
//   5. SSE comment_added + (если был возврат) task_status_changed.
//   6. TG-подтверждение юзеру.
// На любой неуспех — отвечаем понятным текстом, не падаем (TG retry'ит 5xx лавиной).
export async function handleReply(
  c: Ctx,
  tgUserId: number,
  chatId: number,
  replyToMessageId: number,
  text: string,
  reply: { readonly quote: string | null; readonly messageId: number; readonly senderName?: string } = { quote: null, messageId: 0 },
): Promise<void> {
  const mapping = await c.deps.ralphQuestionMessages.findByMessage(chatId, replyToMessageId);
  if (!mapping) {
    // Не ralph-question → пробуем как обычный комментарий к задаче (reply на карточку
    // конструктора / назначения ответственного / /tasks / сводку). См. handleTaskReplyComment.
    return handleTaskReplyComment(c, tgUserId, chatId, replyToMessageId, text, reply);
  }

  const linkedUserId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  // Группа «Инциденты»: у автора жалобы аккаунта может не быть — ответ reply'ем на вопрос
  // принимаем от участника группы и пишем от того, на кого заведена задача (как CSharpFixer).
  // Смешанная группа (db/193): так же — но только для задачи воркеру (с подписанным источником
  // из этой группы); уточнения по задачам людей отвечает их адресат, как обычно.
  const groupMode = chatId < 0 ? (await workGroupFor(c, chatId))?.mode : undefined;
  let incidentGroup = groupMode === 'incident';
  const groupTask = incidentGroup || groupMode === 'mixed'
    ? await c.deps.tasks.getById(mapping.taskId).catch(() => null)
    : null;
  const groupOrigin = groupTask ? readIncidentOrigin(groupTask.description ?? '', incidentSigningKey()) : null;
  if (groupMode === 'mixed') incidentGroup = groupOrigin?.chatId === chatId;
  // Задача воркеру из группы: отвечать на уточнения может только автор исходного сообщения.
  if (incidentGroup && groupOrigin?.chatId === chatId && groupOrigin.userId !== tgUserId) {
    await sendReply(c, chatId, '🚫 Ответить на вопрос бота может только автор задачи.');
    return;
  }
  const senderUserId = incidentGroup ? mapping.recipientUserId : linkedUserId;
  if (!senderUserId || senderUserId !== mapping.recipientUserId) {
    // Защита от того что чужой TG-аккаунт отвечает на чужое уточнение (после share
    // chat'а, например). По spec'е — отвечает только адресат.
    await sendReply(c, chatId, '🚫 Ответить на это уточнение может только адресат.');
    return;
  }

  // Грузим задачу — нужен projectId для CreateTaskComment.
  const task = await c.deps.tasks.getById(mapping.taskId);
  if (!task) {
    await sendReply(c, chatId, '⚠️ Задача удалена. Уточнение больше неактуально.');
    return;
  }

  // Body коммента: видимая шапка + markdown с ответом + machine-readable маркер.
  // Маркер парсится Ralph-диспетчером через Scan-PfAnswers и сервером через
  // MaybeReopenForClarification (substring '<!-- ralph-answer '). Поэтому формат и
  // пробелы важны.
  const answerPayload = {
    v: 1,
    q: mapping.ralphQuestionId,
    value: text,
    source: 'tg-reply-projectsflow-bot',
    answeredAt: new Date().toISOString(),
  };
  const via = incidentGroup ? `через группу Telegram${reply.senderName ? `, ${reply.senderName}` : ''}` : 'через Telegram reply';
  const body =
    `**✅ Ответ на уточнение** (${via})\n\n${text}\n\n` +
    `<!-- ralph-answer ${JSON.stringify(answerPayload)} -->`;

  let comment;
  try {
    comment = await c.deps.createComment.execute({
      projectId: task.projectId,
      ownerUserId: senderUserId,
      taskId: task.id,
      body,
      // ВАЖНО: это ответ ЧЕЛОВЕКА. Без явного 'user' default бы тоже сработал, но
      // фиксируем явно — чтобы случайно не отрисовать Claude-стиль на этом комменте.
      actorKind: 'user',
    });
  } catch (err) {
    console.warn('[tg-webhook] createComment failed for reply:', err);
    await sendReply(c, 
      chatId,
      '❌ Не удалось сохранить ответ (внутренняя ошибка). Попробуйте через интерфейс ProjectsFlow.',
    );
    return;
  }

  // SSE: новый коммент видят все участники проекта мгновенно.
  c.deps.notifyCommentAdded(
    task.projectId,
    task.id,
    comment.id,
    senderUserId,
    'user',
    null,
  );

  // Auto-return awaiting_clarification → in_progress. Best-effort.
  try {
    const reopened = await c.deps.maybeReopenForClarification.execute(
      task.id,
      body,
      senderUserId,
    );
    if (reopened) {
      c.deps.notifyStatusChanged(
        task.projectId,
        task.id,
        reopened.oldStatus,
        reopened.newStatus,
        senderUserId,
      );
    }
  } catch (err) {
    console.warn('[tg-webhook] auto-reopen failed:', err);
  }
  c.deps.notifyTaskChanged(task.projectId);

  // Подтверждение юзеру. Урезаем текст до 80 символов чтоб не повторять простыню.
  const preview = text.length > 80 ? text.slice(0, 79).trimEnd() + '…' : text;
  await sendReply(c, 
    chatId,
    incidentGroup
      ? '✅ Спасибо, ответ получен. Продолжаем работу и напишем здесь, когда будет результат.'
      : `✅ Принято: <i>${escapeHtml(preview)}</i>\n\nЗадача возвращена в работу.`,
  );
}

// --- Reply на task-сообщение бота → обычный комментарий к задаче (db/049). ---
export async function handleTaskReplyComment(
  c: Ctx,
  tgUserId: number,
  chatId: number,
  replyToMessageId: number,
  text: string,
  reply: { readonly quote: string | null; readonly messageId: number },
): Promise<void> {
  const map = await c.deps.taskMessages.findByMessage(chatId, replyToMessageId);
  const listed = map
    ? []
    : ((await c.deps.messageTasks?.listByMessage(chatId, replyToMessageId).catch(() => [])) ?? []);
  if (!map && listed.length === 0) {
    await sendReply(c, 
      chatId,
      '↩️ Это сообщение не привязано к задаче. Ответом можно прокомментировать карточку задачи, сводку, назначение ответственного и уточнение бота.',
    );
    return;
  }
  // Задача воркеру из группы (incident/mixed): комментировать может только автор исходного
  // сообщения; аккаунта у него может не быть — тогда пишем от того, на кого заведена задача.
  let workerAuthorUserId: string | null = null;
  if (map && chatId < 0) {
    const mapped = await c.deps.tasks.getById(map.taskId).catch(() => null);
    const origin = mapped ? readIncidentOrigin(mapped.description ?? '', incidentSigningKey()) : null;
    if (origin && origin.chatId === chatId) {
      if (origin.userId !== tgUserId) {
        await sendReply(c, chatId, '🚫 Комментировать эту задачу может только её автор.');
        return;
      }
      workerAuthorUserId = map.recipientUserId;
    }
  }
  const senderUserId = (await c.deps.users.findUserIdByTelegramUserId(tgUserId)) ?? workerAuthorUserId;
  if (!senderUserId) {
    await sendReply(c, chatId, '⚠️ Сначала привяжи Telegram через /profile.');
    return;
  }
  if (text.trim().length === 0) {
    await sendReply(c, chatId, '✍️ Пустой комментарий.');
    return;
  }

  if (map) {
    const added = await addTelegramComment(c, {
      senderUserId,
      projectId: map.projectId,
      taskId: map.taskId,
      text,
    });
    await sendReply(c, chatId, added.ok ? '💬 Комментарий добавлен.' : added.message);
    return;
  }

  // Сообщение со списком задач (сводка, «На утверждении», напоминание): цитата названия →
  // эта задача; одна задача в сообщении → она; иначе автор выбирает кнопкой.
  const candidates = await loadReplyCandidates(c, listed);
  if (candidates.length === 0) {
    await sendReply(c, chatId, '⚠️ Задач из этого сообщения больше нет.');
    return;
  }
  const target = resolveReplyCommentTarget(candidates, reply.quote);
  if (target.kind === 'one') {
    const added = await addTelegramComment(c, {
      senderUserId,
      projectId: target.task.projectId,
      taskId: target.task.taskId,
      text,
    });
    await sendReplyTo(c, 
      chatId,
      reply.messageId,
      added.ok
        ? `💬 Комментарий добавлен к «${escapeHtml(excerptShort(target.task.title, 80))}».`
        : added.message,
    );
    return;
  }

  const options = target.options.slice(0, REPLY_COMMENT_PICKER_LIMIT);
  const pendingId = c.pendingReplyComments.add({
    tgUserId,
    senderUserId,
    chatId,
    text,
    options,
  });
  const rows = options.map((option, index) => [
    { text: excerptShort(option.title, 48), callback_data: `rc:${pendingId}:${index}` },
  ]);
  rows.push([{ text: 'Не добавлять', callback_data: `rc:${pendingId}:x` }]);
  const lines = ['💬 К какой задаче добавить комментарий?'];
  if (target.options.length > options.length) {
    lines.push('Нужной нет среди кнопок — ответьте на сводку ещё раз, выделив её название.');
  } else if (!reply.quote) {
    lines.push('<i>В следующий раз выделите название задачи в сводке и ответьте — комментарий сразу попадёт к ней.</i>');
  }
  await sendReplyTo(c, chatId, reply.messageId, lines.join('\n'), { inline_keyboard: rows });
}

// Выбор задачи кнопкой под вопросом «К какой задаче…» (rc:<id>:<n> / rc:<id>:x).
export async function handleReplyCommentChoice(c: Ctx, cq: TelegramCallbackQuery, payload: string): Promise<void> {
  const [pendingId = '', choice = ''] = payload.split(':');
  const pending = c.pendingReplyComments.get(pendingId);
  const chatId = cq.message?.chat.id;
  const promptId = cq.message?.message_id;
  const closePrompt = async (text: string): Promise<void> => {
    if (chatId === undefined || promptId === undefined) return;
    await c.deps.client
      .editMessageText({ chatId, messageId: promptId, text, parseMode: 'HTML', disableWebPagePreview: true })
      .catch(() => undefined);
  };
  if (!pending) {
    await c.deps.client
      .answerCallbackQuery(cq.id, { text: 'Время на выбор вышло — ответьте на сводку ещё раз.' })
      .catch(() => undefined);
    await closePrompt('⏳ Время на выбор вышло — ответьте на сводку ещё раз.');
    return;
  }
  if (cq.from.id !== pending.tgUserId) {
    await c.deps.client
      .answerCallbackQuery(cq.id, { text: 'Задачу выбирает автор комментария.' })
      .catch(() => undefined);
    return;
  }
  // Снимаем ожидание до записи: повторное нажатие не создаст второй комментарий.
  c.pendingReplyComments.delete(pendingId);
  await c.deps.client.answerCallbackQuery(cq.id).catch(() => undefined);
  const option = choice === 'x' ? undefined : pending.options[Number(choice)];
  if (!option) {
    await closePrompt('✖️ Комментарий не добавлен.');
    return;
  }
  const added = await addTelegramComment(c, {
    senderUserId: pending.senderUserId,
    projectId: option.projectId,
    taskId: option.taskId,
    text: pending.text,
  });
  await closePrompt(
    added.ok
      ? `💬 Комментарий добавлен к «${escapeHtml(excerptShort(option.title, 80))}».`
      : added.message,
  );
}

// Задачи сообщения-списка с актуальными заголовками; удалённые отбрасываем.
export async function loadReplyCandidates(
  c: Ctx,
  listed: ReadonlyArray<{ readonly taskId: string }>,
): Promise<ReplyCommentCandidate[]> {
  const tasks = await Promise.all(
    listed.map((item) => c.deps.tasks.getById(item.taskId).catch(() => null)),
  );
  return tasks.flatMap((task) =>
    task
      ? [{ taskId: task.id, projectId: task.projectId, title: splitDescription(task.description).name }]
      : [],
  );
}

// Комментарий из Telegram — тем же путём, что HTTP-роут: права проверяет CreateTaskComment,
// затем SSE всем открытым вкладкам и рассылка участникам (best-effort).
export async function addTelegramComment(c: Ctx, input: {
  readonly senderUserId: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly text: string;
}): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
  let comment;
  try {
    comment = await c.deps.createComment.execute({
      projectId: input.projectId,
      ownerUserId: input.senderUserId,
      taskId: input.taskId,
      body: input.text,
      actorKind: 'user',
      notifyMode: 'all',
    });
  } catch (err) {
    const name = err instanceof Error ? err.constructor.name : '';
    if (name === 'ProjectNotFoundError') return { ok: false, message: '🚫 Нет доступа к этой задаче.' };
    if (name === 'TaskNotFoundError') return { ok: false, message: '⚠️ Задача удалена.' };
    if (name === 'TaskCommentBodyEmptyError') return { ok: false, message: '✍️ Пустой комментарий.' };
    console.warn('[tg-webhook] createComment (reply) failed:', err);
    return { ok: false, message: '❌ Не удалось сохранить комментарий.' };
  }

  // SSE: коммент мгновенно у всех участников.
  c.deps.notifyCommentAdded(input.projectId, input.taskId, comment.id, input.senderUserId, 'user', null);
  // Email + Telegram участникам — как HTTP-роут (tasks/routes.ts). Best-effort.
  return { ok: true };
}
