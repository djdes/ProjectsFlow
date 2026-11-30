import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { type WorkspaceSel } from './composerCallbackData.js';
import { AUTO_CREATE_SECONDS } from './composerConstants.js';
import { type ComposerCtx } from './composerContext.js';
import { edit } from './composerIo.js';
import { mainCard } from './composerSegmentCards.js';
import { type TelegramCallbackQuery } from './composerTypes.js';
import { renderWorkspacePicker, workspaceView } from './composerWorkspace.js';

// Захваченный черновик создать нельзя: пространство не выбрано, а положить без выбора некуда.
// Возвращаем его в работу. После авто-тика — без таймера (иначе тик молотил бы его вечно);
// после нажатия — с обычным таймером. Таймер снова заводит выбор кнопкой.
export async function holdForWorkspace(
  c: ComposerCtx,
  draft: TelegramTaskDraft,
  chatId: number,
  messageId: number | undefined,
  cqId: string | null,
  automatic: boolean,
  prompt = 'Сначала выбери пространство — кнопки в карточке.',
): Promise<void> {
  if (automatic) await c.deps.drafts.parkConfirmation(draft.id);
  else await c.deps.drafts.releaseConfirmation(draft.id, AUTO_CREATE_SECONDS);
  const current = (await c.deps.drafts.getById(draft.id)) ?? draft;
  if (messageId) {
    const card = await mainCard(c, current);
    await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  if (cqId) {
    await c.deps.client.answerCallbackQuery(cqId, {
      text: prompt,
      showAlert: true,
    });
  }
}

// «Создать» при невыбранном пространстве: не создаём, подсказываем кнопки. true — нажатие
// поглощено.
export async function blockedByWorkspace(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  chatId: number,
  messageId: number | undefined,
): Promise<boolean> {
  const view = await workspaceView(c, draft);
  if (view.mode !== 'pending') return false;
  if (messageId) {
    const card = await mainCard(c, draft);
    await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id, {
    text: 'Сначала выбери пространство — кнопки в карточке.',
    showAlert: true,
  });
  return true;
}

export async function onWorkspaceSel(
  c: ComposerCtx,
  cq: TelegramCallbackQuery,
  draft: TelegramTaskDraft,
  userId: string,
  sel: WorkspaceSel,
  chatId: number,
  messageId: number | undefined,
): Promise<void> {
  if (sel.type === 'back') {
    if (messageId) {
      const card = await mainCard(c, draft);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const view = await workspaceView(c, draft);
  if (sel.type === 'open') {
    if (messageId) {
      const card = renderWorkspacePicker(c, draft, view);
      await edit(c, chatId, messageId, card.text, card.replyMarkup);
    }
    await c.deps.client.answerCallbackQuery(cq.id);
    return;
  }
  const picked = view.options.find((workspace) => workspace.id === sel.workspaceId);
  if (!picked) {
    await c.deps.client.answerCallbackQuery(cq.id, {
      text: 'Это пространство сейчас недоступно — выбери другое.',
      showAlert: true,
    });
    return;
  }
  const updated =
    (await c.deps.drafts.patch(draft.id, {
      workspaceId: picked.id,
      workspacePending: false,
      // Черновик ждал выбора без таймера (авто-создание было некуда) — заводим его снова.
      ...(draft.autoCreateAt === null ? { autoCreateSeconds: AUTO_CREATE_SECONDS } : {}),
    })) ?? draft;
  // Запоминаем выбор для этого чата: следующие задачи отсюда уйдут туда же без вопроса.
  await c.deps.workspaces?.chats
    .saveChoice(draft.tgChatId, userId, picked.id)
    .catch((err: unknown) => console.warn('[tg-composer] save workspace choice failed:', err));
  if (messageId) {
    const card = await mainCard(c, updated);
    await edit(c, chatId, messageId, card.text, card.replyMarkup);
  }
  await c.deps.client.answerCallbackQuery(cq.id, { text: `Пространство: ${picked.name}` });
}
