import { type TelegramTaskDraft } from '../TelegramTaskDraftRepository.js';
import { AUTO_RETRY_SECONDS, AUTO_RETRY_WINDOW_MS } from './composerConstants.js';
import { type ComposerCtx, composerNow } from './composerContext.js';

// Захваченный (confirming) черновик, по которому ничего не создалось: вернуть в очередь
// через минуту или закрыть. Закрываем, если сбой не временный или черновик бьётся дольше
// AUTO_RETRY_WINDOW_MS. true — черновик закрыт этим вызовом.
export async function retryOrClose(c: ComposerCtx, draft: TelegramTaskDraft, retryable: boolean): Promise<boolean> {
  const age = composerNow(c).getTime() - draft.createdAt.getTime();
  if (retryable && age < AUTO_RETRY_WINDOW_MS) {
    await c.deps.drafts.releaseConfirmation(draft.id, AUTO_RETRY_SECONDS);
    return false;
  }
  return c.deps.drafts.cancelConfirmation(draft.id);
}
