import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { rewriteAttachmentUrls } from '../../domain/project/publicAttachments.js';
import { TaskCommentNotFoundError, TaskNotFoundError } from '../../domain/task/errors.js';
import { TranslationUnavailableError } from '../../domain/translation/ContentTranslation.js';
import type { ProjectMemberRepository } from '../../application/project/ProjectMemberRepository.js';
import type { ProjectRepository } from '../../application/project/ProjectRepository.js';
import type { TaskCommentRepository } from '../../application/task/TaskCommentRepository.js';
import type { TaskRepository } from '../../application/task/TaskRepository.js';
import { requireTaskReadAccess } from '../../application/task/taskAuthorization.js';
import type { TranslateContent } from '../../application/translation/TranslateContent.js';
import type { InMemoryRateLimiter } from '../../infrastructure/ratelimit/InMemoryRateLimiter.js';
import { requireAuth } from '../middleware/requireAuth.js';

const AUTH_RATE_LIMIT = 60;
const AUTH_RATE_WINDOW_MS = 60 * 1000;

const PUBLIC_RATE_LIMIT_5M = 15;
const PUBLIC_RATE_WINDOW_5M_MS = 5 * 60 * 1000;
const PUBLIC_RATE_LIMIT_1H = 60;
const PUBLIC_RATE_WINDOW_1H_MS = 60 * 60 * 1000;

const translateBodySchema = z.object({
  targetLocale: z.string().trim().min(1, 'targetLocale required').max(16),
  commentId: z.string().trim().min(1).max(64).optional(),
});

export type TranslationRouterDeps = {
  readonly translate: TranslateContent | null;
  readonly projects: ProjectRepository;
  readonly members: ProjectMemberRepository;
  readonly tasks: TaskRepository;
  readonly comments: TaskCommentRepository;
  readonly rateLimiter: InMemoryRateLimiter;
};

// Authenticated task/comment translation: mounted under /api/projects.
// requireAuth is attached per-route (not router.use) because /api/projects is shared.
export function translationRouter(deps: TranslationRouterDeps): Router {
  const router = Router();

  router.post(
    '/:projectId/tasks/:taskId/translate',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { projectId, taskId } = req.params;
        if (typeof projectId !== 'string' || typeof taskId !== 'string') {
          res.status(404).json({ error: 'not_found' });
          return;
        }
        const body = translateBodySchema.parse(req.body);
        const userId = req.user!.id;

        if (!deps.rateLimiter.hit(`translate:user:${userId}`, AUTH_RATE_LIMIT, AUTH_RATE_WINDOW_MS)) {
          res.status(429).json({
            error: 'rate_limited',
            message: 'Слишком много запросов на перевод. Попробуйте через минуту.',
          });
          return;
        }

        await requireTaskReadAccess(
          { projects: deps.projects, members: deps.members, tasks: deps.tasks },
          projectId,
          taskId,
          userId,
        );

        const task = await deps.tasks.getById(taskId);
        if (!task || task.projectId !== projectId) {
          throw new TaskNotFoundError(taskId);
        }

        let sourceText: string;
        if (body.commentId) {
          const comment = await deps.comments.getById(body.commentId);
          if (!comment || comment.taskId !== task.id) {
            throw new TaskCommentNotFoundError(body.commentId);
          }
          sourceText = comment.body;
        } else {
          sourceText = task.description ?? '';
        }

        if (!deps.translate) {
          throw new TranslationUnavailableError();
        }

        const result = await deps.translate.execute({
          text: sourceText,
          targetLocale: body.targetLocale,
          billedUserId: userId,
        });

        res.json({
          translatedText: result.translatedText,
          targetLocale: result.targetLocale,
          cached: result.cached,
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

// Public board task/comment translation: mounted under /api/public/boards (no requireAuth).
export function publicTranslationRouter(deps: TranslationRouterDeps): Router {
  const router = Router();

  router.post(
    '/:slug/tasks/:taskId/translate',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { slug, taskId } = req.params;
        if (typeof slug !== 'string' || typeof taskId !== 'string') {
          res.status(404).json({ error: 'not_found' });
          return;
        }
        const body = translateBodySchema.parse(req.body);
        const ip = req.ip ?? 'unknown';

        const allowed =
          deps.rateLimiter.hit(`translate:public:5m:${ip}`, PUBLIC_RATE_LIMIT_5M, PUBLIC_RATE_WINDOW_5M_MS) &&
          deps.rateLimiter.hit(`translate:public:1h:${ip}`, PUBLIC_RATE_LIMIT_1H, PUBLIC_RATE_WINDOW_1H_MS);
        if (!allowed) {
          res.status(429).json({
            error: 'rate_limited',
            message: 'Превышен лимит запросов на перевод. Попробуйте позже.',
          });
          return;
        }

        const project = await deps.projects.getBySlug(slug);
        if (!project || !project.isPublic) {
          res.status(404).json({ error: 'not_found' });
          return;
        }

        const task = await deps.tasks.getById(taskId);
        if (!task || task.projectId !== project.id) {
          res.status(404).json({ error: 'not_found' });
          return;
        }

        let sourceText: string;
        if (body.commentId) {
          const comment = await deps.comments.getById(body.commentId);
          // Public boards expose only human comments (actorKind === 'user'), matching GetPublicTaskDetail.
          if (!comment || comment.taskId !== task.id || comment.actorKind !== 'user') {
            res.status(404).json({ error: 'not_found' });
            return;
          }
          sourceText = rewriteAttachmentUrls(comment.body, slug);
        } else {
          sourceText = task.description ? rewriteAttachmentUrls(task.description, slug) : '';
        }

        if (!deps.translate) {
          throw new TranslationUnavailableError();
        }

        const result = await deps.translate.execute({
          text: sourceText,
          targetLocale: body.targetLocale,
          billedUserId: null,
        });

        res.json({
          translatedText: result.translatedText,
          targetLocale: result.targetLocale,
          cached: result.cached,
        });
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}
