import {
  defaultIncidentPolicy,
  type IncidentPolicy,
  type IncidentTaskLinkView,
} from '../../domain/incidents/IncidentPolicy.js';
import { taskExcerpt } from '../../domain/task/taskExcerpt.js';
import type { ProjectMemberRepository } from '../project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import { requireProjectAccess } from '../project/projectAccess.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type {
  IncidentPolicyRepository,
  SaveIncidentPolicyInput,
} from './IncidentPolicyRepository.js';

type Deps = {
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly incidents: IncidentPolicyRepository;
  readonly tasks: TaskRepository;
};

export type UpdateIncidentPolicyCommand = Omit<SaveIncidentPolicyInput, 'projectId'>;

export class ManageIncidentPolicy {
  constructor(private readonly deps: Deps) {}

  async getPolicy(projectId: string, userId: string): Promise<IncidentPolicy> {
    await requireProjectAccess(this.deps, projectId, userId, 'read_project');
    return (await this.deps.incidents.getPolicy(projectId)) ?? defaultIncidentPolicy(projectId);
  }

  async savePolicy(
    projectId: string,
    userId: string,
    input: UpdateIncidentPolicyCommand,
  ): Promise<IncidentPolicy> {
    await requireProjectAccess(this.deps, projectId, userId, 'update_project');
    return this.deps.incidents.savePolicy({
      projectId,
      enabled: input.enabled,
      autoAssignWorker: input.autoAssignWorker,
      errorSpikeThreshold: Math.max(1, Math.min(1000, Math.round(input.errorSpikeThreshold))),
      errorSpikeWindowMinutes: Math.max(1, Math.min(1440, Math.round(input.errorSpikeWindowMinutes))),
      minAlertSeverity: input.minAlertSeverity,
    });
  }

  async listLinks(projectId: string, userId: string, limit = 50): Promise<IncidentTaskLinkView[]> {
    await requireProjectAccess(this.deps, projectId, userId, 'read_project');
    const links = await this.deps.incidents.listLinksByProject(projectId, limit);
    if (links.length === 0) return [];
    const taskIds = [...new Set(links.map((l) => l.taskId))];
    const foundTasks = await this.deps.tasks.listByIds(taskIds);
    const byId = new Map(foundTasks.map((t) => [t.id, t] as const));
    return links.map((link) => {
      const task = byId.get(link.taskId);
      return {
        ...link,
        taskStatus: task?.status ?? null,
        taskTitle: task?.description ? taskExcerpt(task.description, 120) : null,
      };
    });
  }
}
