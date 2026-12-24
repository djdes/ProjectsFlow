import type { PlatformDispatcherTrust } from '../project/platformDispatcherTrust.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { UserRepository } from '../user/UserRepository.js';

// Who may spend the platform's shared AI subscription (LLM gateway, text and image jobs, speech to
// text): system admins, accounts listed in LLM_GATEWAY_USER_IDS and, on routes that name a
// project, that project's dispatcher when the platform owner works with them.
export type AiGatewayAccess = (userId: string, projectId?: string | null) => Promise<boolean>;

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
    if ((await deps.users.getById(userId))?.isAdmin) return true;
    if (!projectId) return false;
    const project = await deps.projects.getById(projectId);
    return project?.dispatcherUserId === userId && (await deps.isTeammate(userId));
  };
}
