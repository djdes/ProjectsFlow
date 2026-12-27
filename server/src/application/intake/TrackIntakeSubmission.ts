import {
  extractIntakeTaskTitle,
  isValidTrackingToken,
  type TrackedIntakeSubmission,
} from '../../domain/intake/IntakeForm.js';
import type { TaskRepository } from '../task/TaskRepository.js';
import type { IntakeRepository } from './IntakeRepository.js';

type Deps = {
  readonly intake: IntakeRepository;
  readonly tasks: TaskRepository;
};

/**
 * Public read-only status lookup by (slug, trackingToken).
 * Strictly whitelisted: returns only status, first-line title, taskType, priority,
 * and timestamps. Never exposes internal comments, full body, taskId, or private project data.
 */
export class TrackIntakeSubmission {
  constructor(private readonly deps: Deps) {}

  async execute(slug: string, trackingToken: string): Promise<TrackedIntakeSubmission | null> {
    const cleanSlug = slug.trim().toLowerCase();
    const cleanToken = trackingToken.trim().toLowerCase();
    if (!cleanSlug || !isValidTrackingToken(cleanToken)) return null;

    const found = await this.deps.intake.findSubmissionBySlugAndToken(cleanSlug, cleanToken);
    if (!found) return null;

    const task = await this.deps.tasks.getById(found.submission.taskId);
    if (!task) return null;

    return {
      slug: found.form.slug,
      formTitle: found.form.title,
      title: extractIntakeTaskTitle(task.description),
      status: task.status,
      taskType: task.taskType,
      priority: task.priority,
      createdAt: found.submission.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }
}
