import {
  computeMilestoneProgress,
  type MilestoneKind,
  type MilestoneProgress,
  type MilestoneStatus,
} from '../../domain/milestone/Milestone.js';
import type { PublicTask } from '../../domain/project/PublicBoard.js';
import type { Task } from '../../domain/task/Task.js';
import type { ProjectRepository } from '../project/ProjectRepository.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { MilestoneRepository } from './MilestoneRepository.js';

export type PublicRoadmapMilestone = {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly kind: MilestoneKind;
  readonly status: MilestoneStatus;
  readonly startDate: string | null;
  readonly dueDate: string | null;
  readonly sortOrder: number;
  readonly progress: MilestoneProgress;
  readonly tasks: PublicTask[];
};

export type PublicRoadmap = {
  readonly slug: string;
  readonly milestones: PublicRoadmapMilestone[];
};

type Deps = {
  readonly projects: Pick<ProjectRepository, 'getBySlug'>;
  readonly milestones: Pick<MilestoneRepository, 'listPublicByProject'>;
  readonly tasks: Pick<TaskRepository, 'listByProject'>;
};

// Same strict whitelist boundary as GetPublicBoard: never expose assignees, creators,
// ralph fields, or internal project metadata on the public roadmap.
function toPublicTask(t: Task): PublicTask {
  return {
    id: t.id,
    description: t.description,
    icon: t.icon,
    cover: t.cover,
    coverPosition: t.coverPosition,
    status: t.status,
    priority: t.priority,
    deadline: t.deadline,
  };
}

export class GetPublicRoadmap {
  constructor(private readonly deps: Deps) {}

  async execute(slug: string): Promise<PublicRoadmap | null> {
    const project = await this.deps.projects.getBySlug(slug);
    if (!project || !project.isPublic || !project.publicSlug) return null;

    const [publicMilestones, tasks] = await Promise.all([
      this.deps.milestones.listPublicByProject(project.id),
      this.deps.tasks.listByProject(project.id),
    ]);

    return {
      slug: project.publicSlug,
      milestones: publicMilestones.map((milestone) => ({
        id: milestone.id,
        title: milestone.title,
        description: milestone.description,
        kind: milestone.kind,
        status: milestone.status,
        startDate: milestone.startDate,
        dueDate: milestone.dueDate,
        sortOrder: milestone.sortOrder,
        progress: computeMilestoneProgress(milestone, tasks),
        tasks: tasks.filter((t) => t.milestoneId === milestone.id).map(toPublicTask),
      })),
    };
  }
}
