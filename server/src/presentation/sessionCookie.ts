import type { CookieOptions, Request, Response } from 'express';
import { config, isProd, sessionTtlMs } from './config.js';

const plainName = config.session.cookieName;
// Browsers accept a `__Host-` cookie only from this exact host over HTTPS, so a script on a user's
// subdomain cannot plant one. It needs Secure, hence production only. The plain name is still read,
// for sessions issued before (they expire by themselves).
const hostName = plainName.startsWith('__Host-') ? plainName : `__Host-${plainName}`;

export function readSessionCookie(req: Request): string | undefined {
  const value: unknown = req.cookies?.[hostName] ?? req.cookies?.[plainName];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function options(): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: isProd(), maxAge: sessionTtlMs(), path: '/' };
}

export function setSessionCookie(res: Response, sessionId: string): void {
  if (isProd() && hostName !== plainName) {
    res.cookie(hostName, sessionId, options());
    res.clearCookie(plainName, { path: '/' });
    return;
  }
  res.cookie(plainName, sessionId, options());
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(plainName, { path: '/' });
  if (hostName !== plainName) res.clearCookie(hostName, { path: '/', secure: true });
}
