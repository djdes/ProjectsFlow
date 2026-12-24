import type { UserRepository } from '../user/UserRepository.js';
import type { WorkspaceRepository } from '../workspace/WorkspaceRepository.js';

// A platform admin's dispatcher runs a project's tasks on the owner's machine and subscription.
// Only people the owner already works with may route work to it: system admins and members of a
// workspace an admin created. The workspace creator cannot be changed by members, so nobody can
// make their own workspace qualify by adding an admin to it.
export type PlatformDispatcherTrust = (userId: string) => Promise<boolean>;

type Deps = {
  readonly users: Pick<UserRepository, 'getById' | 'listAdmins'>;
  readonly workspaces: Pick<WorkspaceRepository, 'listForUser'>;
  // AUTO_DISPATCH_ALL_PROJECTS=1: every account qualifies, as before.
  readonly trustEveryone?: boolean;
};

export function platformDispatcherTrust(deps: Deps): PlatformDispatcherTrust {
  return async (userId) => {
    if (deps.trustEveryone) return true;
    if ((await deps.users.getById(userId))?.isAdmin) return true;
    const admins = new Set((await deps.users.listAdmins()).map((admin) => admin.id));
    const memberships = await deps.workspaces.listForUser(userId);
    return memberships.some((workspace) => admins.has(workspace.ownerUserId));
  };
}
