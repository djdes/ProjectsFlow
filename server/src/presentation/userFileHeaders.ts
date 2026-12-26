import type { Response } from 'express';

// Files uploaded by users are served from the app origin. Whatever their type, a browser that opens
// one directly must treat it as inert: opaque origin, no scripts, no further requests. Subresource
// use (<img>, <video>) is not affected.
export const USER_FILE_CSP =
  "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; sandbox";

export function applyUserFileHeaders(res: Response): void {
  res.setHeader('Content-Security-Policy', USER_FILE_CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
}
