import type { RequestHandler } from 'express';

const TAB_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

type Deps = {
  readonly run: (tabId: string | null, next: () => void) => void;
};

/**
 * Binds a valid `X-Tab-Id` header into per-request async context so SSE `task_changed`
 * echoes carry `sourceTabId` and the originating browser tab skips redundant self-refetches.
 */
export function requestTabScope(deps: Deps): RequestHandler {
  return (req, _res, next) => {
    const raw = req.get('x-tab-id');
    const tabId = raw && TAB_ID_PATTERN.test(raw) ? raw : null;
    if (!tabId) {
      next();
      return;
    }
    deps.run(tabId, next);
  };
}
