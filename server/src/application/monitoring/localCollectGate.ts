import type { ProjectServer } from '../../domain/monitoring/ProjectServer.js';
import type { PlatformDispatcherTrust } from '../project/platformDispatcherTrust.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';

type Deps = {
  readonly projects: Pick<ProjectRepository, 'getById'>;
  readonly mayUsePlatformDispatcher: PlatformDispatcherTrust;
};

// A «local» server is the ProjectsFlow host itself, so it is collected only for projects whose
// owner may use the platform dispatcher. A skipped server is logged once per process, not on
// every tick.
export function localCollectGate(
  deps: Deps,
): (server: Pick<ProjectServer, 'id' | 'projectId'>) => Promise<boolean> {
  const reported = new Set<string>();
  return async ({ id, projectId }) => {
    const project = await deps.projects.getById(projectId);
    if (project && (await deps.mayUsePlatformDispatcher(project.ownerId))) {
      reported.delete(id);
      return true;
    }
    if (!reported.has(id)) {
      reported.add(id);
      console.warn('[monitoring] local collect skipped: the project owner may not use this host', {
        serverId: id,
        projectId,
      });
    }
    return false;
  };
}
