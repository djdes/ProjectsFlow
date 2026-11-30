import { type TelegramTaskDraft, type TelegramDraftOffered } from '../TelegramTaskDraftRepository.js';
import { type AiAssigneeSel, type AiProjSel, type AiStatusSel, clearMembers, clearProjects, type DeadlinePreset, type ManStatusSel } from './composerCallbackData.js';
import { renderConfirm } from './composerCards.js';
import { AUTO_CREATE_SECONDS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { edit, send } from './composerIo.js';
import { chatProjects, listOfferedProjects } from './composerResolution.js';
import { renderAiMemberPicker, renderAiProjectPicker, renderAiStatusPicker, renderAttachmentPicker, renderManStatusPicker, renderSegmentEdit, renderSegmentsCard } from './composerSegmentCards.js';
import { type TelegramCallbackQuery } from './composerTypes.js';

export async function onFileOpen(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  file: number,
  page: number,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const card = await renderAttachmentPicker(c, draft, file, page);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onFileToggle(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  file: number,
  seg: number,
  page: number,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const item = draft.attachments[file];
  if (!item || !draft.segments?.[seg]) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Файл или задача уже недоступны.' });
    return;
  }
  const targets = new Set(item.targetSegmentIndexes);
  if (targets.has(seg)) targets.delete(seg);
  else targets.add(seg);
  const attachments = draft.attachments.slice();
  attachments[file] = { ...item, targetSegmentIndexes: [...targets].sort((a, b) => a - b) };
  const updated = (await c.deps.drafts.patch(draft.id, { attachments })) ?? draft;
  const card = await renderAttachmentPicker(c, updated, file, page);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onFileGroup(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  file: number,
  selectAll: boolean,
  page: number,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const item = draft.attachments[file];
  if (!item) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Файл уже недоступен.' });
    return;
  }
  const attachments = draft.attachments.slice();
  attachments[file] = {
    ...item,
    targetSegmentIndexes: selectAll
      ? (draft.segments ?? []).flatMap((segment, index) => (segment.included ? [index] : []))
      : [],
  };
  const updated = (await c.deps.drafts.patch(draft.id, { attachments })) ?? draft;
  const card = await renderAttachmentPicker(c, updated, file, page);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id, {
    text: selectAll ? 'Прикреплю ко всем включённым задачам' : 'Назначения очищены',
  });
}

export async function onFileDone(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const card = await renderSegmentsCard(c, draft);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onSegEdit(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  idx: number,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const card = await renderSegmentEdit(c, draft, idx);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}

// Нажали «📝 Текст»: запоминаем, какой сегмент ждёт формулировку, и просим прислать её
// ОТВЕТОМ на это сообщение. force_reply открывает поле ответа сразу — иначе в групповом чате
// пользователю пришлось бы вручную выбирать «Ответить», а без reply мы не отличим новый
// текст от новой задачи.
export async function onSegTextRequest(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  idx: number,
  chatId: number,
): Promise<void> {
  const segs = draft.segments ?? [];
  if (!segs[idx]) {
    await c.deps.client.answerCallbackQuery(cq.id, { text: 'Задача не найдена.', showAlert: true });
    return;
  }
  await c.deps.drafts.patch(draft.id, { awaitingTextSeg: idx });
  await send(c,
    chatId,
    `📝 Пришли новый текст задачи <b>${idx + 1}</b> ответом на это сообщение.\n` +
      `<i>Первая строка станет заголовком.</i>`,
    // force_reply вместо кнопок: открывает поле ответа сразу. Без reply мы бы не отличили
    // новый текст от новой задачи, а в группе пользователю пришлось бы жать «Ответить» руками.
    { force_reply: true, selective: true },
  );
  await c.deps.client.answerCallbackQuery(cq.id);
}

/**
 * Пришёл ответ на просьбу прислать текст. Возвращает true, если сообщение поглощено правкой —
 * тогда вызывающий НЕ создаёт из него новую задачу.
 *
 * Проверяем, что правит автор черновика: карточка живёт в общем чате, и сосед не должен
 * переписывать чужую задачу своим ответом.
 */
export async function tryApplyPendingText(c: ComposerCtx, userId: string, chatId: number, text: string): Promise<boolean> {
  let draft: TelegramTaskDraft | null;
  try {
    draft = await c.deps.drafts.findAwaitingText(userId, chatId);
  } catch (err) {
    // Проверка «не правка ли это» не должна съедать сообщение: при сбое считаем, что ничего
    // не ждём, и текст уходит в обычный флоу — задача создастся, пусть и без правки.
    console.warn('[tg-composer] awaiting-text lookup failed:', err);
    return false;
  }
  if (!draft || draft.awaitingTextSeg === null) return false;
  const body = text.trim();
  if (body.length === 0) return false;

  const idx = draft.awaitingTextSeg;
  const segs = (draft.segments ?? []).slice();
  const seg = segs[idx];
  if (!seg) {
    await c.deps.drafts.patch(draft.id, { awaitingTextSeg: null });
    return false;
  }
  // Первая строка — заголовок, остальное — тело. Тот же разрез, что у AI-сегментов, чтобы
  // карточка и созданная задача выглядели одинаково независимо от источника текста.
  const [firstLine, ...restLines] = body.split('\n');
  const title = (firstLine ?? '').trim();
  const rest = restLines.join('\n').trim();
  segs[idx] = { ...seg, title, body: rest.length > 0 ? rest : title };
  const updated =
    (await c.deps.drafts.patch(draft.id, { segments: segs, awaitingTextSeg: null })) ?? draft;

  const card = await renderSegmentEdit(c, updated, idx);
  await send(c, chatId, card.text, card.replyMarkup);
  return true;
}

export async function onSegBack(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const card = await renderSegmentsCard(c, draft);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onSegToggle(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  idx: number,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const segs = (draft.segments ?? []).slice();
  const seg = segs[idx];
  if (seg) {
    segs[idx] = { ...seg, included: !seg.included };
    const updated = await c.deps.drafts.patch(draft.id, { segments: segs });
    const card = await renderSegmentEdit(c, updated ?? draft, idx);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onSegDeadline(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  idx: number,
  preset: DeadlinePreset,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  const segs = (draft.segments ?? []).slice();
  const seg = segs[idx];
  if (seg) {
    const deadline = preset === 'none' ? null : presetDate(c, preset);
    segs[idx] = { ...seg, deadline };
    const updated = await c.deps.drafts.patch(draft.id, { segments: segs });
    const card = await renderSegmentEdit(c, updated ?? draft, idx);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id);
}

export function presetDate(c: ComposerCtx, preset: 'today' | 'tomorrow'): string {
  const d = new Date();
  if (preset === 'tomorrow') d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function onSegProject(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  userId: string,
  idx: number,
  sel: AiProjSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'open') {
    const all = (await chatProjects(c, userId, chatId)).filter((p) => !p.isInbox);
    const offered: TelegramDraftOffered = {
      ...(draft.offered?.members ? { members: draft.offered.members } : {}),
      projects: await listOfferedProjects(c, userId, all),
    };
    const updated = await c.deps.drafts.patch(draft.id, { offered });
    if (messageId) {
      const card = renderAiProjectPicker(c, updated ?? draft, idx, 0);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  if (sel.type === 'page') {
    if (messageId) {
      const card = renderAiProjectPicker(c, draft, idx, sel.page);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const segs = (draft.segments ?? []).slice();
  const seg = segs[idx];
  if (seg) {
    let projectId: string | null;
    let projectName: string | null;
    if (sel.type === 'inbox') {
      projectId = null;
      projectName = null;
    } else {
      const picked = draft.offered?.projects?.[sel.idx];
      if (!picked || (seg.projectChoices !== undefined && !seg.projectChoices.some((p) => p.id === picked.id))) {
        await c.deps.client.answerCallbackQuery(cq.id, { text: 'Выбор проекта устарел. Открой список снова.', showAlert: true });
        return;
      }
      projectId = picked.id;
      projectName = picked.name;
    }
    segs[idx] = { ...seg, projectId, projectName, projectChoices: undefined };
    const updated = await c.deps.drafts.patch(draft.id, {
      segments: segs,
      offered: clearProjects(draft.offered),
      ...(draft.autoCreateAt === null ? { autoCreateSeconds: AUTO_CREATE_SECONDS } : {}),
    });
    const card = await renderSegmentEdit(c, updated ?? draft, idx);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onSegAssignee(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  userId: string,
  idx: number,
  sel: AiAssigneeSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'open') {
    const seg = draft.segments?.[idx];
    const candidates = seg?.projectId
      ? (await c.deps.members.listByProject(seg.projectId)).map((m) => ({
          id: m.userId,
          displayName: m.user.displayName,
        }))
      : await c.deps.members.listSharedUsers(userId);
    const offered: TelegramDraftOffered = {
      ...(draft.offered?.projects ? { projects: draft.offered.projects } : {}),
      members: candidates.map((u) => ({ id: u.id, displayName: u.displayName })),
    };
    const updated = await c.deps.drafts.patch(draft.id, { offered });
    if (messageId) {
      const card = renderAiMemberPicker(c, updated ?? draft, idx, 0);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  if (sel.type === 'page') {
    if (messageId) {
      const card = renderAiMemberPicker(c, draft, idx, sel.page);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const segs = (draft.segments ?? []).slice();
  const seg = segs[idx];
  if (seg) {
    let assigneeUserId: string | null;
    let assigneeName: string | null;
    if (sel.type === 'none') {
      assigneeUserId = null;
      assigneeName = null;
    } else {
      const picked = draft.offered?.members?.[sel.idx];
      assigneeUserId = picked?.id ?? seg.assigneeUserId;
      assigneeName = picked?.displayName ?? seg.assigneeName;
    }
    segs[idx] = { ...seg, assigneeUserId, assigneeName };
    const updated = await c.deps.drafts.patch(draft.id, {
      segments: segs,
      offered: clearMembers(draft.offered),
      ...(c.deps.workspaces && !seg.projectId && assigneeUserId !== seg.assigneeUserId
        ? {
            workspaceId: null,
            workspacePending: true,
            ...(draft.autoCreateAt === null ? { autoCreateSeconds: AUTO_CREATE_SECONDS } : {}),
          }
        : {}),
    });
    const card = await renderSegmentEdit(c, updated ?? draft, idx);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onSegStatus(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  idx: number,
  sel: AiStatusSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'open') {
    const card = await renderAiStatusPicker(c, draft, idx);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const segs = (draft.segments ?? []).slice();
  const seg = segs[idx];
  if (seg) {
    segs[idx] = { ...seg, targetStatus: sel.status };
    const updated = await c.deps.drafts.patch(draft.id, { segments: segs });
    const card = await renderSegmentEdit(c, updated ?? draft, idx);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id);
}

export async function onManStatus(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  sel: ManStatusSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'open') {
    const card = await renderManStatusPicker(c, draft);
    if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  // pick → сохранить колонку; back → просто вернуть карточку подтверждения.
  const updated =
    sel.type === 'pick'
      ? ((await c.deps.drafts.patch(draft.id, { targetStatus: sel.status })) ?? draft)
      : draft;
  const card = await renderConfirm(c, updated);
  if (messageId) await edit(c, chatId, messageId, card.text, card.replyMarkup);
  await c.deps.client.answerCallbackQuery(cq.id);
}
