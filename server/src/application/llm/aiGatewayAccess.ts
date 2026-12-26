import type { PlatformDispatcherTrust } from '../project/platformDispatcherTrust.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { UserRepository } from '../user/UserRepository.js';

// Who may spend the platform's shared AI subscription (LLM gateway, text and image jobs, speech to
// text): system admins, accounts listed in LLM_GATEWAY_USER_IDS, accounts created before
// OPEN_TO_ACCOUNTS_BEFORE and, on routes that name a project, that project's dispatcher when the
// platform owner works with them.
export type AiGatewayAccess = (userId: string, projectId?: string | null) => Promise<boolean>;

// Accounts that existed when access was limited keep it; later sign-ups need one of the other rules.
export const OPEN_TO_ACCOUNTS_BEFORE = new Date('2026-12-28T00:00:00Z');

type Deps = {
  readonly users: Pick<UserRepository, 'getById'>;
  readonly projects: Pick<ProjectRepository, 'getById'>;
  // Anyone can make themselves the dispatcher of their own project, so dispatchers also have to
  // be admins or members of an admin's workspace.
  readonly isTeammate: PlatformDispatcherTrust;
  readonly extraUserIds: ReadonlySet<string>;
};

export function aiGatewayAccess(deps: Deps): AiGatewayAccess {
  return async (userId, projectId) => {
    if (deps.extraUserIds.has(userId)) return true;
    const user = await deps.users.getById(userId);
    if (user && (user.isAdmin || user.createdAt < OPEN_TO_ACCOUNTS_BEFORE)) return true;
    if (!projectId) return false;
    const project = await deps.projects.getById(projectId);
    return project?.dispatcherUserId === userId && (await deps.isTeammate(userId));
  };
}
