import { csharpFixerConfig, signCsharpFixerRequest } from './csharpFixerIntake.js';
import { type TelegramTaskDraft, type TelegramDraftAttachment, type TelegramDraftSegment, type TelegramReplyContext } from '../TelegramTaskDraftRepository.js';
import { extractWorkerMention } from './workerMention.js';
import { parseComposerMessage } from './parseComposerMessage.js';
import { parseDonePrefix } from './parseDonePrefix.js';
import { coAssigneeAiText, coAssigneesOf, extractAssigneeQueries, type CoAssignee } from './coAssignees.js';
import { type VisibleKanbanStatus } from '../../../domain/kanban/KanbanSettings.js';
import { AUTO_CREATE_SECONDS, AUTO_RETRY_SECONDS, DEFAULT_COLUMN, DRAFT_TTL_SECONDS, WAIT_TEXT } from './composerConstants.js';
import { type ComposerCtx, composerNow } from './composerContext.js';
import { appendNewAttachments, isSelfAssigneeQuery, withDefaultAttachmentTargets } from './composerDraftHelpers.js';
import { finalize } from './composerFinalize.js';
import { notLinkedText, respond, send, sendReturningId, startSpinner } from './composerIo.js';
import { manualFlow } from './composerManualFlow.js';
import { startIncident } from './composerMixedFlow.js';
import { attachDraftAttachments, attachmentResultText, postOriginalComment, rememberOrigin, replyDefaults, standardGroup } from './composerOrigins.js';
import { assigneeCandidates, assigneeHelpText, assigneeOverImplicitProject, buildAiText, chatProjects, chatProjectScope, fanOutForCoAssignees, groupProjectsText, matchAssignee, pollCompose, rawCoAssigneeSegments, resolveCoAssignees, resolveProjectHint, resolveUniqueAssignee, toDraftSegments } from './composerResolution.js';
import { tryApplyPendingText } from './composerSegmentCallbacks.js';
import { mainCard } from './composerSegmentCards.js';
import { aiFailureNotice, escapeHtml, excerpt } from './composerText.js';
import { type TelegramGroupContext, type TelegramMessageIngestOptions } from './composerTypes.js';
import { decideWorkspace, inboxTargets, ownerInboxWorkspace } from './composerWorkspace.js';

export async function startFromMessage(
  c: ComposerCtx,
  tgUserId: number,
  chatId: number,
  rawText: string,
  groupCtx?: TelegramGroupContext,
  attachments: readonly TelegramDraftAttachment[] = [],
  options: TelegramMessageIngestOptions = {},
): Promise<void> {
  const fixerConfig = groupCtx && process.env.CSHARP_FIXER_CHAT_ID === String(chatId) ? csharpFixerConfig() : null;
  if (groupCtx && fixerConfig?.chatId === chatId) {
    if (!groupCtx.ownerUserId || !options.sourceKey || !options.sourceMessageId) {
      await send(c, chatId, '⚠️ Запрос не принят: администратор должен проверить подключение CSharpFixer.');
      return;
    }
    const description = signCsharpFixerRequest(rawText, {
      chatId, userId: tgUserId, messageId: options.sourceMessageId,
      messageThreadId: options.sourceThreadId ?? null, senderName: groupCtx.senderName,
      ...(options.replyToMessageId !== undefined ? { replyToMessageId: options.replyToMessageId } : {}),
    }, fixerConfig);
    const existing = await c.deps.drafts.findBySourceKey(options.sourceKey);
    if (existing) {
      const merged = appendNewAttachments(existing.attachments, attachments);
      if (merged.added > 0) {
        if (existing.status === 'composing') {
          await c.deps.drafts.patchComposing(existing.id, {
            attachments: merged.attachments, autoCreateSeconds: 15,
          });
        } else {
          // Preserve late evidence even when the quiet window has already closed.
          await c.deps.drafts.patch(existing.id, { attachments: merged.attachments });
          console.warn('[csharp-fixer] late album attachments preserved for operator', existing.id);
          await send(c, chatId, '📎 Дополнительные файлы сохранены. Они пришли после начала обработки и доступны для проверки оператором.');
        }
      }
      return;
    }
    const id = c.deps.shortIdGen();
    const draft = await c.deps.drafts.create({
      id, sourceKey: options.sourceKey, creatorUserId: groupCtx.ownerUserId, tgChatId: chatId,
      taskText: description, projectId: fixerConfig.projectId, assigneeUserId: groupCtx.ownerUserId,
      targetStatus: 'todo', attachments: withDefaultAttachmentTargets(attachments),
      ttlSeconds: DRAFT_TTL_SECONDS, autoCreateSeconds: options.sourceKey.startsWith('g:') ? 15 : 5,
    });
    if (draft.id !== id) return;
    const messageId = await sendReturningId(c, chatId, '🛠 Запрос сохранён. CSharpFixer проверит скрипт и сообщит результат здесь.');
    if (messageId !== null) await c.deps.drafts.patch(draft.id, { tgMessageId: messageId });
    if (!options.sourceKey.startsWith('g:')) {
      await finalize(c, draft, groupCtx.ownerUserId, chatId, messageId ?? undefined, null);
    }
    return;
  }
  if (groupCtx?.incident) {
    return startIncident(c, tgUserId, chatId, rawText, groupCtx, attachments, options);
  }
  // Групповое сообщение: каждый привязанный участник работает «как отправитель» (в своё) —
  // продолжаем обычным флоу ниже. Непривязанный → в «Входящие» владельца (или просьба привязать).
  if (groupCtx?.actAsUserId && options.sourceKey) c.actAsAuthors.set(options.sourceKey, tgUserId);
  if (groupCtx && !groupCtx.actAsUserId) {
    const route = await resolveGroupRouting(c, tgUserId, groupCtx.ownerUserId);
    if (route === 'owner-inbox') {
      // ownerUserId гарантированно задан, когда route === 'owner-inbox'.
      return createInOwnerInbox(c,
        groupCtx.ownerUserId as string,
        chatId,
        rawText,
        groupCtx,
        attachments,
        options.sourceKey ?? null,
        options.replyContext ?? null,
      );
    }
    if (route === 'nudge') return send(c, chatId, bindHintText(c));
    // route === 'self' → обычный флоу ниже (отправитель точно привязан).
  }

  const userId = groupCtx?.actAsUserId ?? await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (!userId) {
    await send(c, chatId, notLinkedText(c));
    return;
  }

  // Пользователь нажал «📝 Текст» и прислал новую формулировку — это правка карточки, а не
  // новая задача. Проверяем ДО идемпотентности и разбора: иначе ответ уехал бы в отдельную
  // задачу, и в доске появился бы дубль с исправленным текстом.
  if (await tryApplyPendingText(c, userId, chatId, rawText)) return;

  if (options.sourceKey) {
    const existing = await c.deps.drafts.findBySourceKey(options.sourceKey);
    if (existing) {
      // A media group can straddle two getUpdates batches (or Telegram's batch limit). The
      // source key still identifies one task, but later album parts must be merged rather than
      // discarded as duplicate delivery. Replayed parts are deduplicated by stable file key.
      const merged = appendNewAttachments(existing.attachments, attachments);
      if (merged.added > 0 && existing.status === 'composing') {
        await c.deps.drafts.patchComposing(existing.id, { attachments: merged.attachments });
      }
      return;
    }
  }

  const worker = extractWorkerMention(rawText);
  const parsed = parseComposerMessage(worker.text);
  // «Готово …» / «Сделано …» → ТА ЖЕ обработка, что и обычное создание (AI-перефраз +
  // разбиение на задачи по проектам/ответственным), только все задачи попадают сразу в
  // колонку «Готово»: фиксируем УЖЕ ВЫПОЛНЕННУЮ работу в трекере, а не оставляем в переписке.
  // Ключевое слово вырезаем из текста (пересобираем сообщение без него) и гоним обычный
  // конвейер, помечая колонку forceStatus='done' у черновика и у каждого AI-сегмента.
  const donePrefix = parseDonePrefix(parsed.taskText);
  const forceStatus: VisibleKanbanStatus | null = donePrefix.isDone ? 'done' : worker.requested ? 'todo' : null;
  const effectiveRaw = donePrefix.isDone
    ? [
        parsed.projectQuery !== null ? `+${parsed.projectQuery}` : null,
        donePrefix.rest,
        parsed.assigneeQuery !== null ? `@${parsed.assigneeQuery}` : null,
      ]
        .filter((s): s is string => !!s && s.trim().length > 0)
        .join(' ')
    : worker.text;
  let parsedEff = donePrefix.isDone ? parseComposerMessage(effectiveRaw) : parsed;
  // Ответ на сообщение, из которого уже сделали задачу: новая — в тот же контекст (проект,
  // ответственный, колонка), если сам текст их не называет.
  const inherited = options.replyToMessageId
    ? await replyDefaults(c, chatId, options.replyToMessageId)
    : null;
  const column = forceStatus ?? inherited?.status ?? null;

  // Нет текста задачи (например, один '+Проект' или голое «готово») → ручной флоу с подсказкой.
  if (parsedEff.taskText.trim().length === 0) {
    await manualFlow(c,
      userId,
      chatId,
      effectiveRaw,
      undefined,
      attachments,
      undefined,
      options.sourceKey ?? null,
      column,
      { replyContext: options.replyContext ?? null, defaults: inherited },
    );
    return;
  }

  let hint: { projectId: string | null; taskText: string; ambiguous?: boolean; pinned: boolean };
  try {
    hint = await resolveProjectHint(c, userId, parsedEff, chatId);
  } catch (err) {
    console.warn('[tg-composer] project hint failed → manual flow:', err);
    await manualFlow(c,
      userId,
      chatId,
      effectiveRaw,
      undefined,
      attachments,
      undefined,
      options.sourceKey ?? null,
      column,
      { replyContext: options.replyContext ?? null, defaults: inherited },
    );
    return;
  }
  // Проект из ответа на задачу — явный: пинит сегменты как +Проект.
  if (parsedEff.projectQuery === null && inherited?.projectId) hint = { ...hint, projectId: inherited.projectId, pinned: true };
  // Рабочая группа с выбранными проектами (db/189): проект вне списка не берём, единственный
  // доступный — выбираем без вопросов.
  const groupScope = await chatProjectScope(c, chatId);
  if (groupScope) {
    if (hint.projectId && !groupScope.has(hint.projectId)) hint = { ...hint, projectId: null };
    if (!hint.projectId && !hint.ambiguous && parsedEff.projectQuery !== null) {
      const outside = await resolveProjectHint(c, userId, parsedEff).catch(() => null);
      if (outside?.projectId && !groupScope.has(outside.projectId)) {
        await send(c, chatId, await groupProjectsText(c, groupScope));
        return;
      }
    }
    if (!hint.projectId && !hint.ambiguous) {
      const available = (await chatProjects(c, userId, chatId)).filter((p) => !p.isInbox);
      if (available.length === 1) hint = { ...hint, projectId: available[0]!.id, pinned: true };
    }
  }
  if (hint.ambiguous) {
    await manualFlow(c, userId, chatId, effectiveRaw, undefined, attachments, undefined,
      options.sourceKey ?? null, column, { replyContext: options.replyContext ?? null, defaults: inherited });
    return;
  }
  // Совместная задача (2026-11-18): «@Бот … @Вася @Петя» — двум и больше названным людям
  // ставится по копии одной задачи, в описании каждой перечислены все исполнители.
  let coAssignees: CoAssignee[] = [];
  const coQueries = extractAssigneeQueries(worker.text);
  if (coQueries.length >= 2) {
    // Угаданный по тексту проект не должен отвергать названных исполнителей (help-ответ).
    const co = await resolveCoAssignees(c, userId, chatId, hint.pinned ? hint.projectId : null, parsedEff.projectQuery !== null, coQueries);
    if (co.kind === 'help') {
      await send(c, chatId, co.text);
      return;
    }
    if (co.assignees.length >= 2) {
      coAssignees = co.assignees;
      if (co.dropProject) hint = { ...hint, projectId: null };
    }
  }
  let aiText: string;
  let fallbackAssigneeUserId: string | null = null;
  if (coAssignees.length >= 2) {
    aiText = coAssigneeAiText(hint.taskText, coAssignees);
    fallbackAssigneeUserId = coAssignees[0]!.userId;
  } else {
    // «@мне» — ответственный сам автор (то же, что без @, но явно).
    let selfAssigned = false;
    if (parsedEff.assigneeQuery !== null && isSelfAssigneeQuery(parsedEff.assigneeQuery)) {
      parsedEff = { ...parsedEff, assigneeQuery: null };
      selfAssigned = true;
    }
    // Рабочая группа (db/190): названный ответственный должен быть участником проекта
    // (или его основного пространства). Не нашли — отвечаем в группе, кого можно назначить.
    // Для угаданного проекта проверку участника пропускаем: ответственного уточнит ИИ/ручной путь.
    if (hint.pinned && hint.projectId && parsedEff.assigneeQuery?.trim() && (await standardGroup(c, chatId))) {
      const candidates = await assigneeCandidates(c, userId, hint.projectId);
      const match = await matchAssignee(c, parsedEff.assigneeQuery, candidates);
      if (!match.unique) {
        await send(c, chatId, await assigneeHelpText(c, hint.projectId, parsedEff.assigneeQuery, match.matches, candidates));
        return;
      }
    }
    aiText = buildAiText(c, hint.taskText, parsedEff.assigneeQuery);
    fallbackAssigneeUserId = selfAssigned ? userId : null;
    try {
      fallbackAssigneeUserId ??= await resolveUniqueAssignee(c,
        userId,
        hint.projectId,
        parsedEff.assigneeQuery,
      );
      if (!fallbackAssigneeUserId && parsedEff.projectQuery === null) {
        const yielded = await assigneeOverImplicitProject(c, userId, hint.projectId, parsedEff.assigneeQuery);
        if (yielded) {
          fallbackAssigneeUserId = yielded;
          hint = { ...hint, projectId: null };
        }
      }
    } catch (err) {
      // The durable raw fallback still works with the creator as assignee. AI/manual enrichment
      // will retry the richer resolution without making intake depend on this optional lookup.
      console.warn('[tg-composer] fallback assignee hint failed:', err);
    }
    if (parsedEff.assigneeQuery === null && !fallbackAssigneeUserId) {
      fallbackAssigneeUserId = worker.requested ? userId : inherited?.assigneeUserId ?? null;
    }
  }
  // Совместная задача сразу хранится копиями: если авто-создание опередит долгий ИИ-разбор
  // (или он упадёт), каждый исполнитель всё равно получит свою задачу.
  const rawCoSegments = coAssignees.length >= 2
    ? rawCoAssigneeSegments(c, hint.taskText, hint.projectId, column, coAssignees)
    : null;
  const draftId = c.deps.shortIdGen();
  const draft = await c.deps.drafts.create({
    id: draftId,
    sourceKey: options.sourceKey ?? null,
    creatorUserId: userId,
    tgChatId: chatId,
    // Auto-create can win while a long AI job is still running. Keep the human task text in
    // the raw fallback (without the model-only "Ответственный:" instruction) and persist the
    // uniquely resolved explicit @assignee separately.
    taskText: hint.taskText,
    projectId: hint.projectId,
    assigneeUserId: fallbackAssigneeUserId,
    // «Готово»-режим или колонка задачи, на которую ответили; иначе null (ЧЕРНОВИКИ).
    targetStatus: column,
    ...(rawCoSegments ? { segments: rawCoSegments } : {}),
    attachments: rawCoSegments
      ? attachments.map((attachment) => ({ ...attachment, targetSegmentIndexes: rawCoSegments.map((_s, i) => i) }))
      : withDefaultAttachmentTargets(attachments),
    replyContext: options.replyContext ?? null,
    ttlSeconds: DRAFT_TTL_SECONDS,
    autoCreateSeconds: AUTO_CREATE_SECONDS,
  });
  // A concurrent retry with the same sourceKey returns the already persisted draft. Only the
  // creator of that row starts AI/card work; the retry is now safely acknowledged as duplicate.
  if (draft.id !== draftId) return;

  // Пространство решаем сразу, по сырому черновику: если долгий AI проиграет авто-созданию,
  // задача без проекта всё равно ляжет в решённое пространство, а не в «активное» браузера.
  // После разбора на задачи решение уточняется (см. enrichDraft).
  const decided = await decideWorkspace(c, draft);
  const enrichment = enrichDraft(c, decided, userId, chatId, effectiveRaw, parsedEff, hint, aiText, column, options.reply === true);
  if (options.background) {
    void enrichment.catch((err) => console.warn('[tg-composer] background enrichment failed:', err));
    return;
  }
  await enrichment;
}

export async function enrichDraft(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  userId: string,
  chatId: number,
  rawText: string,
  parsed: ReturnType<typeof parseComposerMessage>,
  hint: { projectId: string | null; taskText: string; pinned: boolean },
  aiText: string,
  // «Готово»-режим: все AI-сегменты создаём сразу в этой колонке (см. startFromMessage).
  forceStatus: VisibleKanbanStatus | null = null,
  // Сообщение — ответ: можно дописать в существующую задачу (см. toDraftSegments).
  allowAppend = false,
  // Повтор оборванного разбора: карточка «Разбираю…» уже есть — крутим её, а не шлём новую.
  resumeWaitMsgId: number | null = null,
): Promise<void> {
  let waitMsgId: number | null = null;
  let stopSpinner: (() => Promise<void>) | null = null;
  try {
    waitMsgId = resumeWaitMsgId ?? (await sendReturningId(c, chatId, WAIT_TEXT));
    // Отметка «разбор идёт» — до постановки задания: если процесс умрёт на любом шаге
    // дальше, новый процесс найдёт черновик и повторит разбор (resumeOrphanedCompose).
    await c.deps.drafts.patch(draft.id, {
      ...(waitMsgId !== null && waitMsgId !== resumeWaitMsgId ? { tgMessageId: waitMsgId } : {}),
      aiStartedAt: composerNow(c),
    });
    const scope = await chatProjectScope(c, chatId);
    const job = await c.deps.enqueueAiPromptJob.execute({
      userId,
      text: aiText,
      // Угаданный по тексту проект не смещает модель: ей передаём только явный (см. toDraftSegments).
      projectId: hint.pinned ? hint.projectId : null,
      mode: 'compose',
      // Сообщение может быть про любой проект пользователя, а не только про пространство,
      // открытое в браузере. В рабочей группе с выбранными проектами — только про них.
      projectScope: scope ? { projectIds: [...scope] } : 'all',
    });
    const beforeWait = await c.deps.drafts.getById(draft.id);
    if (!beforeWait || beforeWait.status !== 'composing') return;
    if (waitMsgId !== null) {
      stopSpinner = startSpinner(c, chatId, waitMsgId, draft.id);
      c.activeSpinners.set(draft.id, stopSpinner);
    }
    const parsedSegs = await pollCompose(c, userId, job.id);
    if (stopSpinner) {
      await stopSpinner();
      if (c.activeSpinners.get(draft.id) === stopSpinner) {
        c.activeSpinners.delete(draft.id);
      }
      stopSpinner = null;
    }
    const coAssignees = coAssigneesOf(draft.segments);
    // Явный проект пинит все сегменты; угаданный — только запасной для пустых (см. toDraftSegments).
    const pinnedProjectId = hint.pinned ? hint.projectId : null;
    const guessedProjectId = hint.pinned ? null : hint.projectId;
    let segments: TelegramDraftSegment[];
    let attachments: TelegramDraftAttachment[] | undefined;
    if (coAssignees.length >= 2) {
      // Совместная задача: разбор как обычно, затем каждая задача — копией каждому исполнителю.
      const base = await toDraftSegments(c, parsedSegs, pinnedProjectId, userId, forceStatus, null, allowAppend, null, chatId, guessedProjectId);
      const fanned = await fanOutForCoAssignees(c, base, coAssignees, pinnedProjectId, userId);
      segments = fanned.segments;
      // Файлы — во все копии первой задачи (обычный черновик кладёт их в первую задачу).
      const firstCopies = fanned.origin.flatMap((origin, index) => (origin === 0 ? [index] : []));
      attachments = draft.attachments.map((attachment) => ({ ...attachment, targetSegmentIndexes: firstCopies }));
    } else {
      segments = await toDraftSegments(c, parsedSegs, pinnedProjectId, userId, forceStatus,
        forceStatus === 'todo' ? draft.assigneeUserId ?? userId : parsed.assigneeQuery?.trim() ? draft.assigneeUserId : null, allowAppend,
        // Без явного @ответственного — тот, что в черновике (из задачи, на которую ответили).
        parsed.assigneeQuery?.trim() ? null : draft.assigneeUserId, chatId, guessedProjectId);
    }
    const patched = await c.deps.drafts.patchComposing(draft.id, {
      taskText: aiText,
      segments,
      ...(attachments ? { attachments } : {}),
      aiStartedAt: null,
    });
    if (!patched) return;
    // Задачи разобраны — теперь известно, есть ли среди них задачи без проекта и кому они:
    // решаем, в какое пространство их положить (или спросим кнопками).
    const unchangedDelegates = inboxTargets(c, draft).delegates.join(',') === inboxTargets(c, patched).delegates.join(',');
    // An explicit choice made while AI was running still belongs to this assignment.
    // A newly recognized delegate must trigger a fresh decision instead.
    const updated = unchangedDelegates && patched.workspaceId && !patched.workspacePending
      ? patched : await decideWorkspace(c, patched);
    const card = await mainCard(c, updated);
    const tgMessageId = await respond(c, chatId, waitMsgId, card.text, card.replyMarkup);
    if (tgMessageId !== null) await c.deps.drafts.patch(updated.id, { tgMessageId });
  } catch (err) {
    if (stopSpinner) await stopSpinner();
    console.warn('[tg-composer] AI compose failed → ручной флоу:', err);
    await c.deps.drafts.patchComposing(draft.id, { aiStartedAt: null }).catch(() => null);
    const current = await c.deps.drafts.getById(draft.id);
    if (!current || current.status !== 'composing') return;
    // Совместная задача: копии исполнителям уже лежат в черновике — показываем их без
    // перефразирования. Ручной флоу умеет только одного ответственного и потерял бы остальных.
    if (coAssigneesOf(current.segments).length >= 2) {
      const card = await mainCard(c, await decideWorkspace(c, current));
      const tgMessageId = await respond(c, chatId, waitMsgId, `${aiFailureNotice(err)}\n\n${card.text}`, card.replyMarkup);
      if (tgMessageId !== null) await c.deps.drafts.patch(current.id, { tgMessageId });
      return;
    }
    await manualFlow(c,
      userId,
      chatId,
      rawText,
      waitMsgId ?? undefined,
      current.attachments,
      current,
      null,
      forceStatus,
      { notice: aiFailureNotice(err) },
    );
  } finally {
    if (stopSpinner) await stopSpinner();
    if (!stopSpinner || c.activeSpinners.get(draft.id) === stopSpinner) {
      c.activeSpinners.delete(draft.id);
    }
  }
}

// Развилка для группового сообщения. Каждый привязанный участник работает «как отправитель»
// (в свои проекты/«Входящие», со своим ответственным) — как в личке. Возвращает:
//   'self'        — обычный флоу от лица отправителя (он привязан);
//   'owner-inbox' — отправитель НЕ привязан, но группа привязана к владельцу → в его «Входящие»
//                   (чтобы запрос не потерялся) + предложение привязать аккаунт;
//   'nudge'       — отправитель не привязан и владельца нет → попросить привязать.
export async function resolveGroupRouting(
  c: ComposerCtx,
  tgUserId: number,
  ownerUserId: string | null,
): Promise<'self' | 'owner-inbox' | 'nudge'> {
  const senderUserId = await c.deps.users.findUserIdByTelegramUserId(tgUserId);
  if (senderUserId) return 'self'; // привязан → всегда в своё
  return ownerUserId ? 'owner-inbox' : 'nudge'; // непривязанный → к владельцу (или просьба привязать)
}

// Фолбэк для НЕпривязанного участника: кладём задачу в «Входящие» владельца группы (от его
// лица) с атрибуцией автора — чтобы запрос не потерялся. Плюс кнопка «Привязать аккаунт»:
// привязавшись, участник в следующий раз получит задачу в СВОИ проекты. Без карточки/кнопок
// создания — их в группе жал бы не владелец-создатель.
export async function createInOwnerInbox(
  c: ComposerCtx,
  ownerUserId: string,
  chatId: number,
  rawText: string,
  groupCtx: TelegramGroupContext,
  attachments: readonly TelegramDraftAttachment[],
  sourceKey: string | null = null,
  replyContext: TelegramReplyContext | null = null,
): Promise<void> {
  const body = rawText.trim();
  if (body.length === 0) return;
  let receipt: TelegramTaskDraft | null = null;
  try {
    // Пространство — по привязке группы или прошлому выбору владельца в этой группе; иначе
    // как раньше (активное пространство владельца).
    const workspaceId = await ownerInboxWorkspace(c, ownerUserId, chatId);
    const inbox = await c.deps.getOrCreateInbox.execute(ownerUserId, ownerUserId, workspaceId);
    if (sourceKey) {
      receipt = await c.deps.drafts.findBySourceKey(sourceKey);
      if (receipt) {
        const merged = appendNewAttachments(receipt.attachments, attachments);
        if (merged.added > 0 && receipt.status === 'composing') {
          receipt =
            (await c.deps.drafts.patchComposing(receipt.id, {
              attachments: merged.attachments,
            })) ?? receipt;
        }
        if (
          receipt.status === 'confirmed' ||
          receipt.status === 'cancelled' ||
          receipt.status === 'expired'
        ) {
          return;
        }
      } else {
        receipt = await c.deps.drafts.create({
          id: c.deps.shortIdGen(),
          sourceKey,
          creatorUserId: ownerUserId,
          tgChatId: chatId,
          taskText: buildOwnerInboxDescription(c, body, groupCtx),
          projectId: inbox.id,
          attachments: withDefaultAttachmentTargets(attachments),
          ttlSeconds: DRAFT_TTL_SECONDS,
          autoCreateSeconds: null,
        });
      }
      receipt = await c.deps.drafts.claimForConfirmation(receipt.id, false);
      if (!receipt) return;
    }
    const task = await c.deps.createTask.execute({
      projectId: inbox.id,
      ownerUserId,
      description: buildOwnerInboxDescription(c, body, groupCtx),
      status: DEFAULT_COLUMN,
    });
    // Close the idempotency receipt immediately after task creation. Everything below is
    // best-effort decoration; a Telegram retry must never create a duplicate task.
    if (receipt) await c.deps.drafts.patch(receipt.id, { status: 'confirmed' });
    await rememberOrigin(c, chatId, receipt?.tgMessageId ?? null, task.id, inbox.id);
    // Текст сообщения уже в описании задачи — в комментарий только то, на что ответили.
    await postOriginalComment(c, task.id, inbox.id, ownerUserId, '', [], replyContext);
    const attachmentResult = await attachDraftAttachments(c,
      receipt?.attachments ?? attachments,
      task.id,
      inbox.id,
      ownerUserId,
      buildOwnerInboxDescription(c, body, groupCtx),
    );
    const profileUrl = `${c.deps.appUrl.replace(/\/$/, '')}/profile`;
    await send(c,
      chatId,
      `📥 Добавил в «Входящие»: <i>${escapeHtml(excerpt(body))}</i>\n<i>Поставил: ${escapeHtml(groupCtx.senderName)}</i>\n\n` +
        `🔗 Привяжи аккаунт — и задачи будут падать в твои проекты, а не сюда.${attachmentResultText(c, attachmentResult)}`,
      { inline_keyboard: [[{ text: '🔗 Привязать аккаунт', url: profileUrl }]] },
    );
  } catch (err) {
    console.warn('[tg-composer] owner-inbox create failed:', err);
    if (receipt?.status === 'confirming') {
      await c.deps.drafts.releaseConfirmation(receipt.id, AUTO_RETRY_SECONDS).catch(() => {});
    }
    await send(c, chatId, '❌ Не удалось создать задачу. Попробуйте позже.');
    // Retry transient persistence failures. sourceKey + atomic claim keep retries safe; a
    // swallowed exception would acknowledge Telegram and permanently lose the task.
    throw err;
  }
}

// Текст задачи-фолбэка + футер-атрибуция (кто и из какой группы поставил).
export function buildOwnerInboxDescription(c: ComposerCtx, body: string, groupCtx: TelegramGroupContext): string {
  const grp = groupCtx.groupTitle ? ` · «${groupCtx.groupTitle}»` : '';
  return `${body}\n\n— 📨 из Telegram${grp}: ${groupCtx.senderName}`;
}

export function bindHintText(c: ComposerCtx): string {
  return '👋 Чтобы задачи от участников попадали в нужный аккаунт, владелец должен один раз отправить здесь /start.';
}
