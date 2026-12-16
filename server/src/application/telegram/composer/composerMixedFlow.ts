import { pickGroupProjectWithAi } from './pickGroupProjectWithAi.js';
import { REPHRASE_HARD_LIMIT_MS, errorText, rephraseMixedTaskDetailed, rephrasedDescription } from './rephraseMixedTask.js';
import { PENDING_PROJECT_ID, incidentSigningKey, pickIncidentProject, readIncidentOrigin, resignIncidentForProject, signIncidentRequest, stripIntakeOrigin } from './incidentIntake.js';
import { type TelegramDraftAttachment } from '../TelegramTaskDraftRepository.js';
import { extractWorkerMention } from './workerMention.js';
import { type Project } from '../../../domain/project/Project.js';
import { DRAFT_TTL_SECONDS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { appendNewAttachments, groupRunMode, withDefaultAttachmentTargets } from './composerDraftHelpers.js';
import { finalize } from './composerFinalize.js';
import { edit, send, sendReturningId } from './composerIo.js';
import { MIXED_ASSIGNEE_CALLBACK_PREFIX, MIXED_CONFIRM_CALLBACK_PREFIX, MIXED_PROJECT_CALLBACK_PREFIX, mixedConfirmKeyboard, mixedProjectRows, mixedWorkerAcceptedText, mixedWorkerConfirmText } from './composerMixedText.js';
import { mixedWorkerOrigin } from './composerOrigins.js';
import { escapeHtml } from './composerText.js';
import { type Card, type TelegramCallbackQuery, type TelegramGroupContext, type TelegramMessageIngestOptions } from './composerTypes.js';

// Режим incident: та же модель, что у CSharpFixer, но проект и чат — из рабочей группы.
export async function startIncident(
  c: ComposerCtx,
  tgUserId: number,
  chatId: number,
  rawText: string,
  groupCtx: TelegramGroupContext,
  attachments: readonly TelegramDraftAttachment[],
  options: TelegramMessageIngestOptions,
): Promise<void> {
  const creatorUserId = groupCtx.incident?.addedByUserId ?? null;
  const signingKey = incidentSigningKey();
  if (!creatorUserId || !signingKey || !options.sourceKey || !options.sourceMessageId) {
    if (!signingKey) console.warn('[tg-incident] TELEGRAM_ORIGIN_SIGNING_KEY is not configured');
    await send(c, chatId, '⚠️ Запрос не принят: администратор должен проверить настройку этой группы.');
    return;
  }
  const existing = await c.deps.drafts.findBySourceKey(options.sourceKey);
  if (existing) {
    // Части альбома, пришедшие позже: файлы добавляем к тому же обращению.
    const merged = appendNewAttachments(existing.attachments, attachments);
    if (merged.added > 0) {
      if (existing.status === 'composing') {
        // Смешанная группа ждёт выбора проекта кнопкой — таймер не включаем, иначе задача
        // без проекта ушла бы во «Входящие».
        await c.deps.drafts.patchComposing(existing.id, {
          attachments: merged.attachments,
          // Задачу воркеру смешанной группы создаёт только автор кнопкой — без таймера.
          ...(existing.projectId && !mixedWorkerOrigin(c, existing) ? { autoCreateSeconds: 15 } : {}),
        });
      } else {
        await c.deps.drafts.patch(existing.id, { attachments: merged.attachments });
        console.warn('[tg-incident] late album attachments preserved for operator', existing.id);
        await send(c, chatId, '📎 Дополнительные файлы сохранены и будут учтены.');
      }
    }
    return;
  }
  const allowed = (await c.deps.groupProjects?.allowedProjectIds(chatId).catch((err) => {
    console.warn('[tg-incident] group projects lookup failed:', err);
    return [] as readonly string[];
  })) ?? [];
  const projects = (
    await Promise.all(allowed.map((id) => c.deps.projects.getById(id).catch(() => null)))
  ).filter((p): p is NonNullable<typeof p> => p !== null);
  if (projects.length === 0) {
    await send(c, chatId, '⚠️ Запрос не принят: для группы ещё не выбраны системы. Администратор настроит это в ProjectsFlow.');
    return;
  }
  if (groupCtx.incident?.mode === 'mixed') {
    return startMixedWorker(c, tgUserId, chatId, rawText, groupCtx, attachments, options, {
      creatorUserId, signingKey, sourceKey: options.sourceKey, sourceMessageId: options.sourceMessageId, projects,
    });
  }
  const projectId = pickIncidentProject(stripIntakeOrigin(rawText), projects);
  if (!projectId) {
    const names = projects.map((p) => `«${escapeHtml(p.name)}»`).join(', ');
    await send(c, chatId, `❓ Уточните, пожалуйста, где возникла проблема: ${names}. Напишите сообщение ещё раз и назовите систему.`);
    return;
  }
  const description = signIncidentRequest(rawText, {
    chatId, userId: tgUserId, messageId: options.sourceMessageId,
    messageThreadId: options.sourceThreadId ?? null, senderName: groupCtx.senderName,
    ...(options.replyToMessageId !== undefined ? { replyToMessageId: options.replyToMessageId } : {}),
  }, projectId, signingKey);
  const id = c.deps.shortIdGen();
  const draft = await c.deps.drafts.create({
    id, sourceKey: options.sourceKey, creatorUserId, tgChatId: chatId,
    taskText: description, projectId, assigneeUserId: creatorUserId,
    targetStatus: 'todo', attachments: withDefaultAttachmentTargets(attachments),
    ttlSeconds: DRAFT_TTL_SECONDS, autoCreateSeconds: options.sourceKey.startsWith('g:') ? 15 : 5,
  });
  if (draft.id !== id) return;
  const messageId = await sendReturningId(c, chatId, '🛠 Запрос принят. Разберёмся и ответим здесь.');
  if (messageId !== null) await c.deps.drafts.patch(draft.id, { tgMessageId: messageId });
  if (!options.sourceKey.startsWith('g:')) {
    await finalize(c, draft, creatorUserId, chatId, messageId ?? undefined, null);
  }
}

// Смешанная группа (db/193), сообщение без исполнителя → задача воркеру. Как инцидент (автору
// аккаунт не нужен, задача от подключившего группу, ответы — в группу простым языком), но
// проект выбирается как в обычной группе: название/привычное название/транслит → ИИ → кнопки,
// а режим прогона — по флагу проекта «Полный прогон по умолчанию для задач из групп».
export async function startMixedWorker(
  c: ComposerCtx,
  tgUserId: number,
  chatId: number,
  rawText: string,
  groupCtx: TelegramGroupContext,
  attachments: readonly TelegramDraftAttachment[],
  options: TelegramMessageIngestOptions,
  ctx: {
    readonly creatorUserId: string;
    readonly signingKey: string;
    readonly sourceKey: string;
    readonly sourceMessageId: number;
    readonly projects: readonly Project[];
  },
): Promise<void> {
  const plain = stripIntakeOrigin(rawText);
  const text = extractWorkerMention(plain).text || plain;
  const projects = ctx.projects.filter((p) => !p.isInbox);
  let projectId = pickIncidentProject(text, projects);
  if (!projectId) projectId = await pickGroupProjectWithAi(c.deps.llm, ctx.creatorUserId, text, projects);
  const project = projectId ? projects.find((p) => p.id === projectId) ?? null : null;
  const description = signIncidentRequest(rawText, {
    chatId, userId: tgUserId, messageId: ctx.sourceMessageId,
    messageThreadId: options.sourceThreadId ?? null, senderName: groupCtx.senderName,
    ...(options.replyToMessageId !== undefined ? { replyToMessageId: options.replyToMessageId } : {}),
  }, project?.id ?? PENDING_PROJECT_ID, ctx.signingKey, { mode: 'mixed', runMode: groupRunMode(project) });
  const id = c.deps.shortIdGen();
  const draft = await c.deps.drafts.create({
    id, sourceKey: ctx.sourceKey, creatorUserId: ctx.creatorUserId, tgChatId: chatId,
    taskText: description, projectId: project?.id ?? null, assigneeUserId: ctx.creatorUserId,
    targetStatus: 'todo', attachments: withDefaultAttachmentTargets(attachments),
    ttlSeconds: DRAFT_TTL_SECONDS,
    // Без таймера: задачу воркеру создаёт только автор — кнопкой «Подтвердить» или выбором проекта.
    autoCreateSeconds: null,
  });
  if (draft.id !== id) return;
  if (!project) {
    const rows = mixedProjectRows(draft.id, projects);
    rows.push([{ text: '✖️ Отменить', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draft.id}:n` }]);
    const messageId = await sendReturningId(c, chatId,
      '❓ Исполнитель не указан — задачу выполнит воркер. Для какого проекта эта задача? ' +
      'Выбрать проект или отменить может только автор задачи.',
      { inline_keyboard: rows });
    if (messageId !== null) await c.deps.drafts.patch(draft.id, { tgMessageId: messageId });
    return;
  }
  if (!project.dispatcherUserId) {
    const card = await mixedAssigneeCard(c, draft.id, project);
    const messageId = await sendReturningId(c, chatId, card.text, card.replyMarkup);
    if (messageId !== null) await c.deps.drafts.patch(draft.id, { tgMessageId: messageId });
    return;
  }
  const messageId = await sendReturningId(c, chatId, mixedWorkerConfirmText(project.name),
    mixedConfirmKeyboard(draft.id));
  if (messageId !== null) await c.deps.drafts.patch(draft.id, { tgMessageId: messageId });
}

// У проекта нет воркера (dispatcher не назначен): задачу ставим человеку — автор выбирает
// исполнителя из участников проекта (wm:<draftId>:<userId>).
export async function mixedAssigneeCard(c: ComposerCtx, draftId: string, project: Project): Promise<Card> {
  const members = (await c.deps.members.listByProject(project.id).catch(() => []))
    .filter((m) => !m.guest);
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < Math.min(members.length, 20); i += 2) {
    rows.push(members.slice(i, i + 2).map((m) => ({
      text: `👤 ${m.user.displayName.slice(0, 30)}`,
      callback_data: `${MIXED_ASSIGNEE_CALLBACK_PREFIX}${draftId}:${m.userId}`,
    })));
  }
  rows.push([
    { text: '🔀 Другой проект', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draftId}:p` },
    { text: '✖️ Отменить', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draftId}:n` },
  ]);
  return {
    text: `🙋 У проекта <b>${escapeHtml(project.name)}</b> нет воркера — задачу поставлю человеку. ` +
      'Кто исполнитель? Выбрать может только автор задачи.',
    replyMarkup: { inline_keyboard: rows },
  };
}

// wm:<draftId>:<userId> — автор выбрал исполнителя-человека для задачи из смешанной группы
// (у проекта нет воркера). Подписанный источник снимаем: это обычная задача человеку.
export async function onMixedAssignee(c: ComposerCtx, cq: TelegramCallbackQuery): Promise<void> {
  const [draftId, assigneeId] = (cq.data ?? '').slice(MIXED_ASSIGNEE_CALLBACK_PREFIX.length).split(':');
  const chatId = cq.message?.chat.id;
  const signingKey = incidentSigningKey();
  const draft = draftId ? await c.deps.drafts.getById(draftId).catch(() => null) : null;
  const origin = draft && signingKey ? readIncidentOrigin(draft.taskText ?? '', signingKey) : null;
  if (!draft || !assigneeId || chatId === undefined || draft.tgChatId !== chatId || draft.status !== 'composing' ||
      !draft.projectId || origin?.mode !== 'mixed' || origin.chatId !== chatId) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот запрос уже обработан.' });
    return;
  }
  if (cq.from.id !== origin.userId) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Выбрать исполнителя может только автор задачи.', showAlert: true });
    return;
  }
  const member = await c.deps.members.findForProject(draft.projectId, assigneeId).catch(() => null);
  if (!member) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этого человека больше нет в проекте.', showAlert: true });
    return;
  }
  const plain = stripIntakeOrigin(draft.taskText ?? '').trim();
  const signature = `

— от ${origin.senderName} из Telegram`;
  // Сначала фиксируем выбор исполнителя (повторное нажатие увидит уже не подписанный текст),
  // затем перефразируем: ИИ думает до ~25 с, а callback Telegram живёт меньше — отвечаем сразу.
  const claimed = await c.deps.drafts.patchComposing(draft.id, {
    taskText: `${plain}${signature}`, assigneeUserId: assigneeId, targetStatus: null,
  });
  if (!claimed) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот запрос уже обработан.' });
    return;
  }
  await c.deps.client.answerCallbackQuery(cq.id);
  const messageId = cq.message?.message_id ?? draft.tgMessageId ?? undefined;
  const project = await c.deps.projects.getById(draft.projectId).catch(() => null);
  // Каждый шаг виден в сообщении: раньше любой сбой после «⏳ Перефразирую задачу…» (ошибка
  // вне try у finalize, временный сбой создания с тихим авто-повтором) оставлял карточку висеть.
  // И каждый шаг пишется в лог [tg-mixed] с id черновика и временем — см. README «Логи».
  const started = Date.now();
  const log = mixedAssigneeLogger(draft.id, chatId, started);
  log.info('assignee-picked', { assignee: assigneeId, project: draft.projectId, message: messageId ?? null });
  try {
    if (messageId) {
      await edit(c, chatId, messageId,
        `⏳ Перефразирую задачу… (до ${Math.round(REPHRASE_HARD_LIMIT_MS / 1000)} с)`);
    }
    const rephraseStarted = Date.now();
    log.info('rephrase-start', { chars: plain.length });
    const outcome = await rephraseMixedTaskDetailed(c.deps.llm, draft.creatorUserId, plain, project?.name ?? '');
    const rephraseMs = Date.now() - rephraseStarted;
    if (outcome.failure !== null) {
      log.warn('rephrase-failed', { ms: rephraseMs, reason: outcome.failure });
      if (messageId) {
        await edit(c, chatId, messageId,
          `⚠️ Не удалось перефразировать: ${escapeHtml(outcome.failure)}.\n⏳ Создаю задачу из исходного текста…`);
      }
    } else {
      log.info('rephrase-ok', { ms: rephraseMs });
    }
    const updated = outcome.task
      ? (await c.deps.drafts.patchComposing(draft.id, { taskText: `${rephrasedDescription(outcome.task)}${signature}` })) ?? claimed
      : claimed;
    if (outcome.task && messageId) await edit(c, chatId, messageId, '⏳ Создаю задачу…');
    log.info('finalize-start');
    await finalize(c, updated, draft.creatorUserId, chatId, messageId, null, { originalText: plain });
    // finalize при временной ошибке молча ставит авто-повтор (cqId нет — некому показать alert).
    const after = await c.deps.drafts.getById(draft.id).catch(() => null);
    if (after?.status === 'composing' && after.autoCreateAt) {
      log.warn('finalize-retry-scheduled', { retryAt: after.autoCreateAt.toISOString() });
      if (messageId) {
        await edit(c, chatId, messageId,
          '⚠️ Не получилось создать задачу с первого раза (временный сбой). Повторю автоматически через минуту — результат появится здесь.');
      }
    } else {
      log.info('done', { status: after?.status ?? 'unknown' });
    }
  } catch (err) {
    log.error('failed', { error: errorText(err) }, err);
    if (messageId) {
      await edit(c, chatId, messageId,
        `⚠️ Не удалось создать задачу: ${escapeHtml(errorText(err))}.\nНапишите сообщение в группу ещё раз.`)
        .catch((editErr: unknown) => log.error('report-edit-failed', { error: errorText(editErr) }));
    }
  }
}

type LogFields = Record<string, string | number | null>;

// Одна строка на шаг: «[tg-mixed] <шаг> draft=… chat=… t=…ms ключ=значение». t — от нажатия
// кнопки исполнителя, по нему видно, на каком шаге карточка «зависла».
function mixedAssigneeLogger(draftId: string, chatId: number, started: number) {
  const line = (step: string, fields: LogFields = {}) => {
    const extra = Object.entries(fields)
      .map(([k, v]) => `${k}=${typeof v === 'string' && /\s/.test(v) ? JSON.stringify(v) : String(v)}`)
      .join(' ');
    return `[tg-mixed] ${step} draft=${draftId} chat=${chatId} t=${Date.now() - started}ms${extra ? ` ${extra}` : ''}`;
  };
  return {
    info: (step: string, fields?: LogFields) => console.log(line(step, fields)),
    warn: (step: string, fields?: LogFields) => console.warn(line(step, fields)),
    error: (step: string, fields?: LogFields, err?: unknown) =>
      err === undefined ? console.error(line(step, fields)) : console.error(line(step, fields), err),
  };
}

// wc:<draftId>:<y|n> — подтвердить/отменить задачу воркеру смешанной группы. Только автор
// сообщения (Telegram id из подписанного источника): аккаунта у него может не быть.
export async function onMixedConfirm(c: ComposerCtx, cq: TelegramCallbackQuery): Promise<void> {
  const [draftId, action] = (cq.data ?? '').slice(MIXED_CONFIRM_CALLBACK_PREFIX.length).split(':');
  const chatId = cq.message?.chat.id;
  const signingKey = incidentSigningKey();
  const draft = draftId ? await c.deps.drafts.getById(draftId).catch(() => null) : null;
  const origin = draft && signingKey ? readIncidentOrigin(draft.taskText ?? '', signingKey) : null;
  if (!draft || chatId === undefined || draft.tgChatId !== chatId || draft.status !== 'composing' ||
      origin?.mode !== 'mixed' || origin.chatId !== chatId) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот запрос уже обработан.' });
    return;
  }
  if (cq.from.id !== origin.userId) {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Подтвердить или отменить может только автор задачи.', showAlert: true,
    });
    return;
  }
  const messageId = cq.message?.message_id ?? draft.tgMessageId ?? undefined;
  if (action === 'p') {
    const allowed = (await c.deps.groupProjects?.allowedProjectIds(chatId).catch(() => [] as readonly string[])) ?? [];
    const projects = (await Promise.all(allowed.map((id) => c.deps.projects.getById(id).catch(() => null))))
      .filter((p): p is Project => !!p && !p.isInbox);
    const rows = mixedProjectRows(draft.id, projects);
    rows.push([{ text: '✖️ Отменить', callback_data: `${MIXED_CONFIRM_CALLBACK_PREFIX}${draft.id}:n` }]);
    if (messageId) {
      await edit(c, chatId, messageId,
        '❓ Для какого проекта эта задача? Выбор проекта — это и подтверждение. Нажать может только автор задачи.',
        { inline_keyboard: rows });
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  if (action === 'n') {
    const cancelled = await c.deps.drafts.cancelComposing(draft.id);
    if (cancelled && messageId) await edit(c, chatId, messageId, '✖️ Отменено автором.');
    await c.deps.client.answerCallbackQuery(cq.id, { text: cancelled ? 'Отменено' : 'Этот запрос уже обработан.' });
    return;
  }
  if (!draft.projectId) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Сначала выберите проект.' });
    return;
  }
  const project = await c.deps.projects.getById(draft.projectId).catch(() => null);
  if (project && !project.dispatcherUserId) {
    const card = await mixedAssigneeCard(c, draft.id, project);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  if (messageId) await edit(c, chatId, messageId, mixedWorkerAcceptedText(project?.name ?? 'проект'));
  await finalize(c, draft, draft.creatorUserId, chatId, messageId, cq.id);
}

// wp:<draftId>:<projectId> — выбор проекта для задачи воркеру в смешанной группе. Нажать может
// только автор сообщения (аккаунта у него может не быть); выбор проекта = подтверждение.
export async function onMixedProjectPick(c: ComposerCtx, cq: TelegramCallbackQuery): Promise<void> {
  const [draftId, projectId] = (cq.data ?? '').slice(MIXED_PROJECT_CALLBACK_PREFIX.length).split(':');
  const chatId = cq.message?.chat.id;
  const signingKey = incidentSigningKey();
  const draft = draftId ? await c.deps.drafts.getById(draftId).catch(() => null) : null;
  const origin = draft && signingKey ? readIncidentOrigin(draft.taskText ?? '', signingKey) : null;
  if (!draft || !projectId || chatId === undefined || !signingKey || draft.tgChatId !== chatId ||
      draft.status !== 'composing' || origin?.mode !== 'mixed' || origin.chatId !== chatId) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот запрос уже обработан.' });
    return;
  }
  if (cq.from.id !== origin.userId) {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Выбрать проект может только автор задачи.', showAlert: true,
    });
    return;
  }
  const allowed = (await c.deps.groupProjects?.allowedProjectIds(chatId).catch(() => [] as readonly string[])) ?? [];
  const project = allowed.includes(projectId) ? await c.deps.projects.getById(projectId).catch(() => null) : null;
  if (!project || project.isInbox) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот проект больше не подключён к группе.', showAlert: true });
    return;
  }
  const taskText = resignIncidentForProject(draft.taskText ?? '', project.id, signingKey, {
    mode: 'mixed', runMode: groupRunMode(project),
  });
  const updated = taskText
    ? await c.deps.drafts.patchComposing(draft.id, { taskText, projectId: project.id })
    : null;
  if (!updated) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот запрос уже обработан.' });
    return;
  }
  const messageId = cq.message?.message_id ?? draft.tgMessageId ?? undefined;
  if (!project.dispatcherUserId) {
    const card = await mixedAssigneeCard(c, draft.id, project);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  if (messageId) await edit(c, chatId, messageId, mixedWorkerAcceptedText(project.name));
  await finalize(c, updated, draft.creatorUserId, chatId, messageId, cq.id);
}
