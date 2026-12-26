import type { HumanCheck } from '@/domain/security/HumanCheck';

export type SendCodeResult =
  // null: no confirmation is needed any more.
  | { readonly kind: 'sent'; readonly check: HumanCheck | null }
  // A code was sent recently and is still valid.
  | { readonly kind: 'already_sent' };

export type VerifyCodeResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

export interface HumanCheckRepository {
  sendCode(): Promise<SendCodeResult>;
  verifyCode(code: string): Promise<VerifyCodeResult>;
}
