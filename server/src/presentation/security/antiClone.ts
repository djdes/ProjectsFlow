import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { apiArea } from '../../application/security/apiArea.js';
import type { AlertTopic, AntiCloneGuard, ChannelHint, GuardDecision } from '../../application/security/AntiCloneGuard.js';
import type { HumanCheckDelivery } from '../../application/security/HumanCheckDelivery.js';
import type { SecurityEvent, SecurityLog } from '../../application/security/SecurityLog.js';
import type { AntiCloneMode } from '../../domain/security/antiClone.js';
import type { InMemoryRateLimiter } from '../../infrastructure/ratelimit/InMemoryRateLimiter.js';

export type AntiCloneDeps = {
  readonly mode: AntiCloneMode;
  // ANTI_CLONE_ALLOW_USER_IDS: the owner's own automation and test accounts.
  readonly allowUserIds: ReadonlySet<string>;
  readonly guard: AntiCloneGuard;
  readonly delivery: HumanCheckDelivery;
  readonly log: SecurityLog;
  readonly rateLimiter: InMemoryRateLimiter;
};

const CLIENT_SIGNALS = /^w=([01]);h=(\d{1,7})$/;
const PICTURES = new Set(['image', 'video', 'audio', 'font', 'style', 'script']);

// Only the signed-in browser of an ordinary person. Token clients (MCP, workers, desktop,
// integrations, webhooks) have no cookie session; admins and «от имени» sessions are exempt.
function isGuarded(req: Request, deps: AntiCloneDeps): boolean {
  return (
    deps.mode !== 'off' &&
    Boolean(req.user && req.sessionId) &&
    !req.user!.isAdmin &&
    !req.impersonatedBy &&
    !deps.allowUserIds.has(req.user!.id)
  );
}

// Relative to /api: the check itself, signing out and «who am I» always work.
function isExempt(req: Request): boolean {
  return req.path.startsWith('/security/') || req.path === '/auth/logout' || (req.method === 'GET' && req.path === '/auth/me');
}

function clientSignals(req: Request): { webdriver: boolean; humanEvents: number } | null {
  const match = CLIENT_SIGNALS.exec(String(req.headers['x-ui-signals'] ?? ''));
  return match ? { webdriver: match[1] === '1', humanEvents: Number(match[2]) } : null;
}

function event(req: Request, name: SecurityEvent['event'], decision?: GuardDecision): SecurityEvent {
  return {
    event: name,
    userId: req.user!.id,
    ip: req.ip ?? 'unknown',
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
    ...(decision && decision.kind !== 'pass' ? { score: decision.score, reasons: decision.reasons } : {}),
  };
}

function alert(deps: AntiCloneDeps, userId: string, topic: AlertTopic, text: string): void {
  if (!deps.guard.takeAlert(userId, topic)) return;
  void deps.delivery.alertAdmins(text).catch((error: unknown) => {
    console.warn('[anti-clone] owner alert failed:', (error as Error).message);
  });
}

async function channelFor(deps: AntiCloneDeps, userId: string): Promise<ChannelHint | null> {
  const known = deps.guard.channelOf(userId);
  if (known) return known;
  const [first] = await deps.delivery.channels(userId);
  if (!first) return null;
  const channel = { kind: first.kind, hint: first.hint };
  deps.guard.setChannel(userId, channel);
  return channel;
}

// Nothing to deliver a code by: never lock the person out, tell the owner instead.
function letThrough(deps: AntiCloneDeps, req: Request): void {
  const userId = req.user!.id;
  deps.guard.release(userId);
  deps.log.record(event(req, 'undeliverable'));
  alert(deps, userId, 'challenge', `ProjectsFlow: подозрение на копирование, аккаунт ${userId}. Код отправить некуда или письмо не ушло, доступ не ограничен.`);
}

// true: the request was answered here.
async function answer(deps: AntiCloneDeps, req: Request, res: Response, decision: GuardDecision): Promise<boolean> {
  if (decision.kind === 'pass') return false;
  const userId = req.user!.id;
  if (decision.fresh) {
    const flagged = decision.kind === 'throttle';
    deps.log.record(event(req, flagged ? 'flagged' : 'challenge', decision));
    if (deps.mode === 'enforce') {
      alert(
        deps,
        userId,
        flagged ? 'flagged' : 'challenge',
        flagged
          ? `ProjectsFlow: после подтверждения кодом аккаунт ${userId} всё ещё ведёт себя как программа. Запросы замедлены. Признаки: ${decision.reasons.join(', ')}.`
          : `ProjectsFlow: подозрение на автоматическое копирование, аккаунт ${userId}. Запрошен код подтверждения. Признаки: ${decision.reasons.join(', ')}.`,
      );
    }
  }
  if (deps.mode !== 'enforce') return false;
  if (decision.kind === 'throttle') {
    res.setHeader('Retry-After', '2');
    res.status(429).json({ error: 'rate_limited', code: 'rate_limited', message: 'Слишком много запросов. Подождите немного.' });
    return true;
  }
  const channel = await channelFor(deps, userId);
  if (!channel) {
    letThrough(deps, req);
    return false;
  }
  res.status(403).json({
    error: 'human_check_required',
    code: 'human_check_required',
    message: 'Подтвердите, что это вы',
    channel: channel.kind,
    hint: channel.hint,
  });
  return true;
}

// Mounted on /api after the session is resolved. Any failure inside lets the request through.
export function antiCloneGuard(deps: AntiCloneDeps): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const failOpen = (error: unknown): void => {
      console.error('[anti-clone] guard failed, request passed:', (error as Error).message);
      next();
    };
    try {
      if (!isGuarded(req, deps) || isExempt(req)) return next();
      const picture = PICTURES.has(String(req.headers['sec-fetch-dest'] ?? ''));
      const decision = deps.guard.observe({
        userId: req.user!.id,
        area: picture ? null : apiArea(req.path),
        client: clientSignals(req),
        userAgent: String(req.headers['user-agent'] ?? ''),
      });
      if (decision.kind === 'pass') return next();
      void answer(deps, req, res, decision).then((answered) => {
        if (!answered) next();
      }, failOpen);
    } catch (error) {
      failOpen(error);
    }
  };
}

const verifySchema = z.object({ code: z.string().regex(/^\d{6}$/) });

const VERIFY_ERRORS = {
  wrong: [400, 'code_invalid', 'Неверный код.'],
  expired: [400, 'code_expired', 'Код устарел. Запросите новый.'],
  too_many: [429, 'code_attempts', 'Слишком много попыток. Запросите новый код.'],
} as const;

export function securityCheckRouter(deps: AntiCloneDeps): Router {
  const router = Router();

  const limited = (req: Request, res: Response, action: string, perMinute: number): boolean => {
    if (deps.rateLimiter.hit(`security:${action}:${req.user!.id}`, perMinute, 60_000)) return false;
    res.setHeader('Retry-After', '60');
    res.status(429).json({ error: 'rate_limited', message: 'Слишком много запросов. Подождите минуту.' });
    return true;
  };

  // A link no person can see or reach by keyboard; only a program crawling the page follows it.
  router.get('/full-export', (req, res) => {
    if (isGuarded(req, deps) && deps.rateLimiter.hit(`security:trap:${req.user!.id}`, 30, 60_000)) {
      deps.guard.recordTrap(req.user!.id);
      deps.log.record(event(req, 'trap'));
    }
    res.status(404).json({ error: 'not_found' });
  });

  router.use((req, res, next) => {
    if (!req.user || !req.sessionId) {
      res.status(401).json({ error: 'unauthenticated' });
      return;
    }
    next();
  });

  const required = (req: Request): boolean =>
    deps.mode === 'enforce' && isGuarded(req, deps) && deps.guard.isChallenged(req.user!.id);

  router.get('/check', async (req, res, next) => {
    try {
      if (limited(req, res, 'check', 60)) return;
      const channel = required(req) ? await channelFor(deps, req.user!.id) : null;
      res.json(channel ? { required: true, channel: channel.kind, hint: channel.hint } : { required: false });
    } catch (error) {
      next(error);
    }
  });

  router.post('/check/send', async (req, res, next) => {
    try {
      if (limited(req, res, 'send', 10)) return;
      if (!required(req)) {
        res.json({ required: false });
        return;
      }
      const issued = deps.guard.issueCode(req.user!.id);
      if (issued.kind === 'not_required') {
        res.json({ required: false });
        return;
      }
      if (issued.kind === 'too_soon') {
        res.setHeader('Retry-After', String(issued.retryAfterSec));
        res.status(429).json({ error: 'code_rate_limited', message: 'Код уже отправлен. Повторить можно чуть позже.' });
        return;
      }
      const channel = await deps.delivery.sendCode(req.user!.id, issued.code);
      if (!channel) {
        letThrough(deps, req);
        res.json({ required: false });
        return;
      }
      deps.guard.setChannel(req.user!.id, { kind: channel.kind, hint: channel.hint });
      res.json({ required: true, channel: channel.kind, hint: channel.hint });
    } catch (error) {
      next(error);
    }
  });

  router.post('/check/verify', (req, res, next) => {
    try {
      if (limited(req, res, 'verify', 20)) return;
      const body = verifySchema.safeParse(req.body);
      const result = body.success ? deps.guard.verifyCode(req.user!.id, body.data.code) : 'wrong';
      if (result === 'ok') {
        deps.log.record(event(req, 'verified'));
        res.json({ ok: true });
        return;
      }
      const [status, error, message] = VERIFY_ERRORS[result];
      res.status(status).json({ error, message });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
