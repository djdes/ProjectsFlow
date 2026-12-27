import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { ManageTaskDependencies } from '../../application/task/ManageTaskDependencies.js';
import { requireAuth } from '../middleware/requireAuth.js';

const addDependencySchema = z.object({
  dependsOnTaskId: z.string().uuid(),
});

const setAutoStartSchema = z.object({
  enabled: z.boolean(),
});

export type TaskDependenciesRouterDeps = {
  readonly manage: ManageTaskDependencies;
  readonly notifyTaskChanged: (projectId: string, extraUserIds?: readonly string[]) => void;
};

/**
 * Mounted under `/api/projects`:
 * - GET    /:projectId/dependencies
 * - GET    /:projectId/tasks/:taskId/dependencies
 * - POST   /:projectId/tasks/:taskId/dependencies
 * - DELETE /:projectId/tasks/:taskId/dependencies/:dependsOnTaskId
 * - PATCH  /:projectId/tasks/:taskId/dependencies/auto-start
 */
export function taskDependenciesRouter(deps: TaskDependenciesRouterDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  router.get('/:projectId/dependencies', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const projectId = req.params['projectId'] as string;
      const result = await deps.manage.listForProject(projectId, req.user!.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  });

  router.get(
    '/:projectId/tasks/:taskId/dependencies',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const taskId = req.params['taskId'] as string;
        const result = await deps.manage.listForTask(projectId, taskId, req.user!.id);
        res.json(result);
      } catch (e) {
        next(e);
      }
    },
  );

  router.post(
    '/:projectId/tasks/:taskId/dependencies',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const taskId = req.params['taskId'] as string;
        const body = addDependencySchema.parse(req.body);
        const result = await deps.manage.addDependency({
          projectId,
          taskId,
          dependsOnTaskId: body.dependsOnTaskId,
          actorUserId: req.user!.id,
        });
        deps.notifyTaskChanged(projectId);
        res.status(201).json(result);
      } catch (e) {
        next(e);
      }
    },
  );

  router.delete(
    '/:projectId/tasks/:taskId/dependencies/:dependsOnTaskId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const taskId = req.params['taskId'] as string;
        const dependsOnTaskId = req.params['dependsOnTaskId'] as string;
        const result = await deps.manage.removeDependency({
          projectId,
          taskId,
          dependsOnTaskId,
          actorUserId: req.user!.id,
        });
        deps.notifyTaskChanged(projectId);
        res.json(result);
      } catch (e) {
        next(e);
      }
    },
  );

  router.patch(
    '/:projectId/tasks/:taskId/dependencies/auto-start',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const taskId = req.params['taskId'] as string;
        const body = setAutoStartSchema.parse(req.body);
        const result = await deps.manage.setAutoStartOnUnblock({
          projectId,
          taskId,
          enabled: body.enabled,
          actorUserId: req.user!.id,
        });
        deps.notifyTaskChanged(projectId, [result.task.assignee.userId]);
        res.json({ autoStartOnUnblock: result.autoStartOnUnblock });
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}
