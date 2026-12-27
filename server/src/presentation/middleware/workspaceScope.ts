import type { RequestHandler } from 'express';
import type { ActiveWorkspace } from '../../application/workspace/activeWorkspace.js';
import type { WorkspaceRepository } from '../../application/workspace/WorkspaceRepository.js';

type Deps = {
  workspaces: Pick<
    WorkspaceRepository,
    'getById' | 'getMembership' | 'getMemberWorkspace' | 'getCurrentWorkspaceId' | 'findAnotherForUser'
  >;
  run: (userId: string, workspace: ActiveWorkspace | null, next: () => void) => void;
};

// Routes mounted under /api that never read RequestWorkspaceContext (resolveActiveWorkspace,
// resolveWorkspaceId, taskVisibility). Skipping workspaceScope saves 1–3 DB queries per call.
const WORKSPACE_AGNOSTIC_EXACT = new Set([
  '/health',
  '/platform/deployment',
  '/telemetry',
  '/telegram/webhook',
  '/me/locale',
  '/me/ui-prefs',
  '/me/kanban-colors',
  '/me/notification-prefs',
]);

const WORKSPACE_AGNOSTIC_PREFIXES = [
  '/auth/',
  '/avatars/',
  '/public/',
  '/security/',
  '/email-actions/',
  '/mailing/unsubscribe',
  '/telegram-digest-actions/',
  '/me/telegram',
];

function isWorkspaceAgnosticPath(path: string): boolean {
  if (WORKSPACE_AGNOSTIC_EXACT.has(path)) return true;
  return WORKSPACE_AGNOSTIC_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function workspaceScope(deps: Deps): RequestHandler {
  return async (req, res, next) => {
    if (!req.user) return next();
    if (isWorkspaceAgnosticPath(req.path)) return next();
    try {
      const requested = req.get('X-Workspace-Id')
        ?? (req.path === '/notifications/stream' && typeof req.query['workspaceId'] === 'string'
          ? req.query['workspaceId'] : undefined);
      const id = requested ?? await deps.workspaces.getCurrentWorkspaceId(req.user.id)
        ?? await deps.workspaces.findAnotherForUser(req.user.id, '');
      let workspace: ActiveWorkspace | null = null;
      let hasMembership = false;
      if (id) {
        if (deps.workspaces.getMemberWorkspace) {
          const joined = await deps.workspaces.getMemberWorkspace(id, req.user.id);
          if (joined) {
            hasMembership = true;
            workspace = { id: joined.workspace.id, kind: joined.workspace.kind };
          }
        } else {
          const membership = await deps.workspaces.getMembership(id, req.user.id);
          if (membership) {
            hasMembership = true;
            const found = await deps.workspaces.getById(id);
            workspace = found ? { id: found.id, kind: found.kind } : null;
          }
        }
      }
      if (requested && !hasMembership) {
        res.status(404).json({ error: 'workspace_not_found' });
        return;
      }
      deps.run(req.user.id, workspace, next);
    } catch (error) { next(error); }
  };
}
