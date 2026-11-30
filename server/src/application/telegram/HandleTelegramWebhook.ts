import { createWebhookContext, type Ctx, type Deps } from './webhook/context.js';
import { executeUpdate } from './webhook/update.js';
import type { TelegramUpdate } from './webhook/types.js';

export type {
  TelegramUpdate,
  TelegramMyChatMember,
  TelegramChatMemberUpdated,
} from './webhook/types.js';

// Роутер команд бота. Сами reply'и шлём через TelegramClient.sendMessage — best-effort,
// если отвалится — следующий /start попробует снова.
export class HandleTelegramWebhook {
  private readonly ctx: Ctx;

  constructor(deps: Deps) {
    this.ctx = createWebhookContext(deps);
  }

  async execute(update: TelegramUpdate): Promise<void> {
    return executeUpdate(this.ctx, update);
  }
}
