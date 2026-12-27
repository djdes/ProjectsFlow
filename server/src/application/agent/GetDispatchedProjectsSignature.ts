import { createHash } from 'node:crypto';
import type { Project } from '../../domain/project/Project.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';

type Deps = {
  readonly projects: Pick<ProjectRepository, 'listDispatchedByUser'>;
};

export type DispatchedProjectSignatureItem = {
  readonly id: string;
  readonly name: string;
  readonly updatedAt: string;
  readonly gitRepoUrl: string | null;
  readonly hasKb: boolean;
};

export type DispatchedProjectsSignature = {
  readonly signature: string;
  readonly count: number;
  readonly projects: readonly DispatchedProjectSignatureItem[];
};

function compareProjectId(a: Project, b: Project): number {
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function projectUpdatedAtIso(project: Project): string {
  return (project.updatedAt ?? project.createdAt).toISOString();
}

/**
 * Детерминированная SHA-256 сигнатура состава проектов диспетчера.
 * Включает только метаданные, влияющие на sync/runtime-конфигурацию проекта
 * (без волатильных счётчиков задач/job'ов), отсортированные по `id`.
 */
export function computeDispatchedProjectsSignature(projects: readonly Project[]): string {
  const sorted = [...projects].sort(compareProjectId);
  const canonical = sorted.map((p) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    gitRepoUrl: p.gitRepoUrl,
    kbKind: p.kbKind,
    kbRepoFullName: p.kbRepoFullName,
    appRepoFullName: p.appRepoFullName,
    updatedAt: projectUpdatedAtIso(p),
    multiTaskWorker: p.multiTaskWorker,
  }));
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

/**
 * Сверхлёгкая проба для auto-sync цикла Ralph (`GET /api/agent/me/dispatched-projects/signature`):
 * ровно ОДИН запрос `projects.listDispatchedByUser`, без запросов к задачам,
 * AI-очередям и автоматизации. Диспетчер сравнивает `signature` и запускает
 * тяжёлый полный sync только при реальном изменении состава/метаданных проектов.
 */
export class GetDispatchedProjectsSignature {
  constructor(private readonly deps: Deps) {}

  async execute(currentUserId: string): Promise<DispatchedProjectsSignature> {
    const projects = await this.deps.projects.listDispatchedByUser(currentUserId);
    const sorted = [...projects].sort(compareProjectId);
    const signature = computeDispatchedProjectsSignature(sorted);

    return {
      signature,
      count: sorted.length,
      projects: sorted.map((p) => ({
        id: p.id,
        name: p.name,
        updatedAt: projectUpdatedAtIso(p),
        gitRepoUrl: p.gitRepoUrl,
        hasKb: p.kbKind !== 'none',
      })),
    };
  }
}
