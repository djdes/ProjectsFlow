import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import {
  CHALLENGE_SCORE,
  isAutomationUserAgent,
  scoreSignals,
  type CloneReason,
  type CloneSignals,
} from '../../domain/security/antiClone.js';

// Per-account state of the copy protection, in memory: the app runs as one PM2 process
// (ecosystem.config.cjs). A restart forgets everything, which only ever lets people through.

const SLOT_MS = 10_000;
const WINDOW_SLOTS = 60; // 10 minutes
const BURST_SLOTS = 6; // 1 minute
const CLEARED_MS = 12 * 60 * 60 * 1000;
// A challenge nobody answers lapses, so a wrong address on file cannot lock a person out for good.
const CHALLENGE_MS = 60 * 60 * 1000;
const BYPASS_MS = 60 * 60 * 1000;
const CODE_MS = 10 * 60 * 1000;
const CODE_ATTEMPTS = 5;
const SEND_GAP_MS = 60_000;
const SENDS_PER_HOUR = 5;
const THROTTLE_GAP_MS = 1_500;
const ALERT_GAP_MS = 24 * 60 * 60 * 1000;
const MAX_ACCOUNTS = 20_000;
const SWEEP_EVERY = 1_000;

type Slot = {
  readonly slot: number;
  requests: number;
  humanEvents: number;
  clientSeen: boolean;
  webdriver: boolean;
  automationUa: boolean;
  readonly areas: Set<string>;
};

type Account = {
  slots: Slot[];
  trappedAt?: number;
  clearedUntil?: number;
  bypassUntil?: number;
  challengeUntil?: number;
  // Where the code goes, for the answer to blocked requests.
  channel?: ChannelHint;
  code?: { readonly hash: Buffer; readonly expiresAt: number; attempts: number };
  sends: number[];
  // Owner alerts: one about the challenge and one about slowing down, per day.
  alerted: Partial<Record<AlertTopic, number>>;
  passedAt?: number;
  flagged?: boolean;
  touchedAt: number;
};

export type Observation = {
  readonly userId: string;
  readonly area: string | null;
  // The web app's header, null when the request came without it.
  readonly client: { readonly webdriver: boolean; readonly humanEvents: number } | null;
  readonly userAgent: string;
};

export type GuardDecision =
  | { readonly kind: 'pass' }
  // `fresh`: first time in this episode (log and alert then, not on every blocked request).
  | { readonly kind: 'challenge' | 'throttle'; readonly fresh: boolean; readonly score: number; readonly reasons: readonly CloneReason[] };

export type ChannelHint = { readonly kind: 'email' | 'telegram'; readonly hint: string };

export type IssueResult =
  | { readonly kind: 'code'; readonly code: string }
  | { readonly kind: 'not_required' }
  | { readonly kind: 'too_soon'; readonly retryAfterSec: number };

export type AlertTopic = 'challenge' | 'flagged';

export type VerifyResult = 'ok' | 'wrong' | 'expired' | 'too_many';

export class AntiCloneGuard {
  private readonly accounts = new Map<string, Account>();
  private calls = 0;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxAccounts = MAX_ACCOUNTS,
  ) {}

  observe(o: Observation): GuardDecision {
    const at = this.now();
    const account = this.account(o.userId, at);
    this.record(account, o, at);
    if ((account.bypassUntil ?? 0) > at) return { kind: 'pass' };

    const cleared = (account.clearedUntil ?? 0) > at;
    const pending = (account.challengeUntil ?? 0) > at;
    const { score, reasons } = scoreSignals(this.signals(account, at), { cleared });
    if (pending) return { kind: 'challenge', fresh: false, score, reasons };
    if (score < CHALLENGE_SCORE) {
      account.flagged = false;
      return { kind: 'pass' };
    }
    // Still a program after a confirmed code: slow it down instead of asking again.
    if (cleared) {
      const fresh = !account.flagged;
      account.flagged = true;
      if (at - (account.passedAt ?? 0) >= THROTTLE_GAP_MS) {
        account.passedAt = at;
        return { kind: 'pass' };
      }
      return { kind: 'throttle', fresh, score, reasons };
    }
    account.challengeUntil = at + CHALLENGE_MS;
    account.code = undefined;
    account.channel = undefined;
    return { kind: 'challenge', fresh: true, score, reasons };
  }

  recordTrap(userId: string): void {
    const at = this.now();
    this.account(userId, at).trappedAt = at;
  }

  isChallenged(userId: string): boolean {
    return (this.accounts.get(userId)?.challengeUntil ?? 0) > this.now();
  }

  channelOf(userId: string): ChannelHint | undefined {
    return this.accounts.get(userId)?.channel;
  }

  setChannel(userId: string, channel: ChannelHint): void {
    const account = this.accounts.get(userId);
    if (account) account.channel = channel;
  }

  // The code cannot be delivered: let the person work.
  release(userId: string): void {
    const at = this.now();
    const account = this.account(userId, at);
    account.challengeUntil = undefined;
    account.code = undefined;
    account.bypassUntil = at + BYPASS_MS;
  }

  issueCode(userId: string): IssueResult {
    const at = this.now();
    const account = this.accounts.get(userId);
    if (!account || (account.challengeUntil ?? 0) <= at) return { kind: 'not_required' };
    account.sends = account.sends.filter((sentAt) => at - sentAt < 60 * 60 * 1000);
    const last = account.sends.at(-1);
    if (last !== undefined && at - last < SEND_GAP_MS) {
      return { kind: 'too_soon', retryAfterSec: Math.ceil((SEND_GAP_MS - (at - last)) / 1000) };
    }
    if (account.sends.length >= SENDS_PER_HOUR) {
      return { kind: 'too_soon', retryAfterSec: Math.ceil((60 * 60 * 1000 - (at - account.sends[0]!)) / 1000) };
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    account.sends.push(at);
    account.code = { hash: sha256(code), expiresAt: at + CODE_MS, attempts: 0 };
    return { kind: 'code', code };
  }

  verifyCode(userId: string, code: string): VerifyResult {
    const at = this.now();
    const account = this.accounts.get(userId);
    const pending = account?.code;
    if (!account || !pending || pending.expiresAt <= at) return 'expired';
    if (pending.attempts >= CODE_ATTEMPTS) return 'too_many';
    pending.attempts += 1;
    if (!timingSafeEqual(sha256(code), pending.hash)) {
      return pending.attempts >= CODE_ATTEMPTS ? 'too_many' : 'wrong';
    }
    account.code = undefined;
    account.challengeUntil = undefined;
    account.slots = [];
    account.trappedAt = undefined;
    account.flagged = false;
    account.clearedUntil = at + CLEARED_MS;
    return 'ok';
  }

  // At most one owner alert per account per day on each topic.
  takeAlert(userId: string, topic: AlertTopic): boolean {
    const at = this.now();
    const account = this.account(userId, at);
    const last = account.alerted[topic];
    if (last !== undefined && at - last < ALERT_GAP_MS) return false;
    account.alerted[topic] = at;
    return true;
  }

  private account(userId: string, at: number): Account {
    let account = this.accounts.get(userId);
    if (account) {
      // Re-inserted to keep the map in least-recently-used order.
      this.accounts.delete(userId);
    } else {
      account = { slots: [], sends: [], alerted: {}, touchedAt: at };
    }
    account.touchedAt = at;
    this.accounts.set(userId, account);
    if (this.accounts.size > this.maxAccounts) {
      this.accounts.delete(this.accounts.keys().next().value!);
    }
    if (++this.calls % SWEEP_EVERY === 0) this.sweep(at);
    return account;
  }

  private sweep(at: number): void {
    for (const [userId, account] of this.accounts) {
      if (at - account.touchedAt > ALERT_GAP_MS) this.accounts.delete(userId);
    }
  }

  private record(account: Account, o: Observation, at: number): void {
    const slot = Math.floor(at / SLOT_MS);
    let current = account.slots.at(-1);
    if (!current || current.slot !== slot) {
      current = { slot, requests: 0, humanEvents: 0, clientSeen: false, webdriver: false, automationUa: false, areas: new Set() };
      account.slots = [...account.slots.filter((s) => s.slot > slot - WINDOW_SLOTS), current];
    }
    current.requests += 1;
    if (o.client) {
      current.clientSeen = true;
      current.humanEvents += o.client.humanEvents;
      current.webdriver ||= o.client.webdriver;
    }
    current.automationUa ||= isAutomationUserAgent(o.userAgent);
    if (o.area) current.areas.add(o.area);
  }

  private signals(account: Account, at: number): CloneSignals {
    const slot = Math.floor(at / SLOT_MS);
    const areas = new Set<string>();
    const burst = new Set<string>();
    let requests = 0;
    let humanEvents = 0;
    let clientSeen = false;
    let webdriver = false;
    let automationUa = false;
    for (const s of account.slots) {
      if (s.slot <= slot - WINDOW_SLOTS) continue;
      requests += s.requests;
      humanEvents += s.humanEvents;
      clientSeen ||= s.clientSeen;
      webdriver ||= s.webdriver;
      automationUa ||= s.automationUa;
      for (const area of s.areas) {
        areas.add(area);
        if (s.slot > slot - BURST_SLOTS) burst.add(area);
      }
    }
    return {
      trapped: account.trappedAt !== undefined && at - account.trappedAt < WINDOW_SLOTS * SLOT_MS,
      automationUa,
      webdriver,
      areas: areas.size,
      burstAreas: burst.size,
      requests,
      clientSeen,
      humanEvents,
    };
  }
}

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}
