import { type TelegramTaskDraft, type TelegramDraftOffered } from '../TelegramTaskDraftRepository.js';
import { type RunMode } from '../../../domain/task/Task.js';
import { type AssigneeSel, clearMembers, clearProjects, parseCallback, parseRunModeCallback, type ProjectSel } from './composerCallbackData.js';
import { nextCard, renderMemberPicker, renderProjectPicker } from './composerCards.js';
import { AUTO_CREATE_SECONDS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { finalize } from './composerFinalize.js';
import { finalizeSegments } from './composerFinalizeSegments.js';
import { edit } from './composerIo.js';
import { onMixedAssignee, onMixedConfirm, onMixedProjectPick } from './composerMixedFlow.js';
import { MIXED_ASSIGNEE_CALLBACK_PREFIX, MIXED_CONFIRM_CALLBACK_PREFIX, MIXED_PROJECT_CALLBACK_PREFIX } from './composerMixedText.js';
import { chatProjects, listOfferedProjects } from './composerResolution.js';
import { onFileDone, onFileGroup, onFileOpen, onFileToggle, onManStatus, onSegAssignee, onSegBack, onSegDeadline, onSegEdit, onSegProject, onSegStatus, onSegTextRequest, onSegToggle } from './composerSegmentCallbacks.js';
import { type TelegramCallbackQuery } from './composerTypes.js';
import { blockedByWorkspace, onWorkspaceSel } from './composerWorkspaceFlow.js';

// Точка входа из HandleTelegramWebhook для callback_query (нажатия кнопок).
export async function handleCallback(c: ComposerCtx, cq: TelegramCallbackQuery): Promise<void> {
  const runMode = parseRunModeCallback(cq.data);
  if (runMode) return onRunModeSel(c, cq, runMode.taskId, runMode.runMode);
  if (cq.data?.startsWith(MIXED_PROJECT_CALLBACK_PREFIX)) return onMixedProjectPick(c, cq);
  if (cq.data?.startsWith(MIXED_CONFIRM_CALLBACK_PREFIX)) return onMixedConfirm(c, cq);
  if (cq.data?.startsWith(MIXED_ASSIGNEE_CALLBACK_PREFIX)) return onMixedAssignee(c, cq);
  const cb = parseCallback(cq.data);
  if (!cb) {
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }

  return withCallbackLock(c, cb.draftId, async () => {
  const draft = await c.deps.drafts.getById(cb.draftId);
  if (!draft) {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Черновик истёк — начни заново.',
      showAlert: true,
    });
    return;
  }
  if (draft.status !== 'composing') {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Этот черновик уже обработан.' });
    return;
  }
  const actAsAuthor = draft.sourceKey ? c.actAsAuthors.get(draft.sourceKey) : undefined;
  const userId = actAsAuthor === cq.from.id
    ? draft.creatorUserId
    : await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!userId || userId !== draft.creatorUserId) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Это не твой черновик.' });
    return;
  }

  const chatId = cq.message?.chat.id ?? draft.tgChatId;
  const messageId = cq.message?.message_id;

  switch (cb.kind) {
    case 'cancel': {
      const cancelled = await c.deps.drafts.cancelComposing(draft.id);
      if (cancelled && messageId) await edit(c, chatId, messageId, '✖️ Отменено.');
      await c.deps.client.answerCallbackQuery(cq.id, {
        text: cancelled ? 'Отменено' : 'Этот черновик уже обрабатывается.',
      });
      return;
    }
    case 'project':
      return onProjectSel(c, cq, draft, userId, cb.sel, chatId, messageId);
    case 'assignee':
      return onAssigneeSel(c, cq, draft, cb.sel, chatId, messageId);
    case 'workspace':
      return onWorkspaceSel(c, cq, draft, userId, cb.sel, chatId, messageId);
    case 'confirm':
      if (await blockedByWorkspace(c, cq, draft, chatId, messageId)) return;
      return finalize(c, draft, userId, chatId, messageId, cq.id);
    // --- AI-сегменты (compose) ---
    case 'seg-create':
      if (await blockedByWorkspace(c, cq, draft, chatId, messageId)) return;
      return finalizeSegments(c, draft, userId, chatId, messageId, cq.id);
    case 'seg-edit':
      return onSegEdit(c, cq, draft, cb.seg, chatId, messageId);
    case 'seg-text':
      return onSegTextRequest(c, cq, draft, cb.seg, chatId);
    case 'seg-back':
      return onSegBack(c, cq, draft, chatId, messageId);
    case 'seg-toggle':
      return onSegToggle(c, cq, draft, cb.seg, chatId, messageId);
    case 'seg-deadline':
      return onSegDeadline(c, cq, draft, cb.seg, cb.preset, chatId, messageId);
    case 'seg-project':
      return onSegProject(c, cq, draft, userId, cb.seg, cb.sel, chatId, messageId);
    case 'seg-assignee':
      return onSegAssignee(c, cq, draft, userId, cb.seg, cb.sel, chatId, messageId);
    case 'seg-status':
      return onSegStatus(c, cq, draft, cb.seg, cb.sel, chatId, messageId);
    case 'man-status':
      return onManStatus(c, cq, draft, cb.sel, chatId, messageId);
    case 'file-open':
      return onFileOpen(c, cq, draft, cb.file, cb.page, chatId, messageId);
    case 'file-toggle':
      return onFileToggle(c, cq, draft, cb.file, cb.seg, cb.page, chatId, messageId);
    case 'file-group':
      return onFileGroup(c,
        cq,
        draft,
        cb.file,
        cb.selectAll,
        cb.page,
        chatId,
        messageId,
      );
    case 'file-done':
      return onFileDone(c, cq, draft, chatId, messageId);
  }
  });
}

export async function withCallbackLock<T>(c: ComposerCtx, draftId: string, action: () => Promise<T>): Promise<T> {
  const previous = c.callbackLocks.get(draftId) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(action);
  const tracked = run.then(
    () => undefined,
    () => undefined,
  );
  c.callbackLocks.set(draftId, tracked);
  try {
    return await run;
  } finally {
    if (c.callbackLocks.get(draftId) === tracked) c.callbackLocks.delete(draftId);
  }
}

export async function onProjectSel(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  userId: string,
  sel: ProjectSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'page') {
    if (messageId) {
      const card = renderProjectPicker(c, draft, sel.page);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  if (sel.type === 'choose') {
    // «Сменить проект» из карточки-подтверждения: предлагаем все проекты (в группе — её).
    const all = (await chatProjects(c, userId, chatId)).filter((p) => !p.isInbox);
    const offered: TelegramDraftOffered = {
      ...(draft.offered?.members ? { members: draft.offered.members } : {}),
      projects: await listOfferedProjects(c, userId, all),
    };
    const updated = await c.deps.drafts.patch(draft.id, { offered });
    if (updated && messageId) {
      const card = renderProjectPicker(c, updated, 0);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  let projectId: string | null;
  if (sel.type === 'inbox') {
    projectId = null;
  } else {
    const picked = draft.offered?.projects?.[sel.idx];
    if (!picked) {
      await c.deps.client.answerCallbackQuery(cq.id, { text: 'Выбор проекта устарел. Открой список снова.', showAlert: true });
      return;
    }
    projectId = picked.id;
  }
  const updated = await c.deps.drafts.patch(draft.id, {
    projectId,
    offered: clearProjects(draft.offered),
    ...(draft.autoCreateAt === null ? { autoCreateSeconds: AUTO_CREATE_SECONDS } : {}),
  });
  await advance(c, cq, updated ?? draft, chatId, messageId);
}

export async function onAssigneeSel(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  sel: AssigneeSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'page') {
    if (messageId) {
      const card = renderMemberPicker(c, draft, sel.page);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const assigneeUserId =
    sel.type === 'none' ? null : (draft.offered?.members?.[sel.idx]?.id ?? null);
  const updated = await c.deps.drafts.patch(draft.id, {
    assigneeUserId,
    offered: clearMembers(draft.offered),
    ...(c.deps.workspaces && !draft.projectId && assigneeUserId !== draft.assigneeUserId
      ? {
          workspaceId: null,
          workspacePending: true,
          ...(draft.autoCreateAt === null ? { autoCreateSeconds: AUTO_CREATE_SECONDS } : {}),
        }
      : {}),
  });
  await advance(c, cq, updated ?? draft, chatId, messageId);
}

// После выбора проекта/ответственного — показать следующий шаг (пикер или подтверждение).
export async function advance(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const card = await nextCard(c, draft);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}

// rm:<taskId>:<q|f> — выбор режима запуска воркера после создания задачи (spec §5).
// Черновик к этому моменту уже confirmed, поэтому проверяем по привязке сообщения к задаче:
// менять режим может только адресат карточки. Без нажатия остаётся дефолт 'quick'.
export async function onRunModeSel(c: ComposerCtx, cq: TelegramCallbackQuery, taskId: string, runMode: RunMode): Promise<void> {
  const chatId = cq.message?.chat.id;
  const messageId = cq.message?.message_id;
  const link = chatId !== undefined && messageId !== undefined
    ? await c.deps.taskMessages.findByMessage(chatId, messageId)
    : null;
  const userId = await c.deps.users.findUserIdByTelegramUserId(cq.from.id);
  if (!link || link.taskId !== taskId || !userId || link.recipientUserId !== userId || !c.deps.updateTask) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Режим здесь поменять нельзя.' });
    return;
  }
  try {
    await c.deps.updateTask.execute({ projectId: link.projectId, ownerUserId: userId, taskId, description: undefined, runMode });
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: runMode === 'full' ? 'Режим: полный прогон' : 'Режим: обычное изменение',
    });
  } catch (err) {
    console.warn('[tg-composer] run mode update failed:', err);
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Не удалось сменить режим.', showAlert: true });
  }
}
