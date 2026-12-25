import type { TelegramClient } from '../telegram/TelegramClient.js';
import type { UserRepository } from '../user/UserRepository.js';
import type { EmailSender } from '../notifications/EmailSender.js';
import { renderHumanCheckEmail } from '../notifications/emails/humanCheckEmail.js';

// Where a confirmation code can reach the account owner (e-mail and the linked Telegram), and
// where the platform owner is told about copy-protection events (the first of them that works).

// How long the answer waits for a second channel once one has already accepted the code.
const EXTRA_CHANNEL_WAIT_MS = 10_000;

export type HumanCheckChannel =
  | { readonly kind: 'email'; readonly to: string; readonly hint: string }
  | { readonly kind: 'telegram'; readonly chatId: number; readonly hint: string };

type Deps = {
  readonly users: Pick<UserRepository, 'getById' | 'getTelegramLink' | 'listAdmins'>;
  // null when no mail server or bot is configured: nothing would arrive.
  readonly email: EmailSender | null;
  readonly telegram: Pick<TelegramClient, 'sendMessage'> | null;
};

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at > 0 ? `${email.slice(0, 1)}***${email.slice(at)}` : 'вашу почту';
}

export class HumanCheckDelivery {
  constructor(private readonly deps: Deps) {}

  // Every way to reach the person, best first.
  async channels(userId: string): Promise<HumanCheckChannel[]> {
    const channels: HumanCheckChannel[] = [];
    const user = await this.deps.users.getById(userId);
    if (user?.email && this.deps.email) channels.push({ kind: 'email', to: user.email, hint: maskEmail(user.email) });
    if (this.deps.telegram) {
      const link = await this.deps.users.getTelegramLink(userId);
      if (link && link.tgChatId !== null && link.tgStartedAt !== null) {
        channels.push({ kind: 'telegram', chatId: link.tgChatId, hint: 'ваш Telegram' });
      }
    }
    return channels;
  }

  // Sends the code by every channel at once, so a mistyped mailbox or a blocked bot alone does
  // not leave the person without it. Returns the channel to name, with both places in its hint
  // when both accepted the code; null when none did.
  async sendCode(userId: string, code: string): Promise<HumanCheckChannel | null> {
    const channels = await this.channels(userId);
    const sends = channels.map((channel) => this.deliver(channel, code));
    const accepted: HumanCheckChannel[] = [];
    for (const [index, channel] of channels.entries()) {
      const send = sends[index]!;
      const sent = accepted.length ? await within(send, EXTRA_CHANNEL_WAIT_MS) : await send;
      if (sent) accepted.push(channel);
    }
    const [first, second] = accepted;
    if (!first) return null;
    // E-mail comes first in `channels`, so a second accepted one is Telegram.
    return second ? { ...first, hint: `${first.hint} и в Telegram` } : first;
  }

  // false when the channel refused or failed; the caller logs a failure without the code.
  private async deliver(channel: HumanCheckChannel, code: string): Promise<boolean> {
    try {
      if (channel.kind === 'email') {
        await this.deps.email!.send(renderHumanCheckEmail(channel.to, code));
        return true;
      }
      const sent = await this.deps.telegram!.sendMessage({
        chatId: channel.chatId,
        text: `Код подтверждения ProjectsFlow: ${code}. Действует 10 минут, никому его не сообщайте.`,
      });
      return sent.kind === 'ok';
    } catch {
      return false;
    }
  }

  async alertAdmins(text: string): Promise<void> {
    for (const admin of await this.deps.users.listAdmins()) {
      for (const channel of await this.channels(admin.id)) {
        try {
          if (channel.kind === 'telegram') {
            const sent = await this.deps.telegram!.sendMessage({ chatId: channel.chatId, text });
            if (sent.kind !== 'ok') continue;
          } else {
            await this.deps.email!.send({
              to: channel.to,
              subject: 'ProjectsFlow: защита от копирования',
              text,
              html: `<p>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`,
            });
          }
          break;
        } catch {
          // Next channel.
        }
      }
    }
  }
}

// `send` never rejects (see deliver).
function within(send: Promise<boolean>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    void send.then((sent) => {
      clearTimeout(timer);
      resolve(sent);
    });
  });
}
