import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/requireAuth.js';
import type { ManageWorkerBudget } from '../../application/worker-budget/ManageWorkerBudget.js';
import type {
  GetWorkerAnalytics,
  ProjectWorkerAnalytics,
} from '../../application/worker-budget/GetWorkerAnalytics.js';
import type { ProjectWorkerBudget } from '../../domain/worker-budget/WorkerBudget.js';

export type WorkerBudgetRouterDeps = {
  readonly manage: ManageWorkerBudget;
  readonly getAnalytics: GetWorkerAnalytics;
};

const routeRuleSchema = z.object({
  tier: z.enum(['fast', 'default']),
  runMode: z.enum(['quick', 'full']),
});

const modelRoutingSchema = z
  .object({
    bug: routeRuleSchema.optional(),
    feature: routeRuleSchema.optional(),
    quickMaxChars: z.number().int().min(10).max(50_000).optional(),
  })
  .nullable();

const saveWorkerBudgetSchema = z.object({
  maxCostPerTaskUsd: z.number().min(0).max(100_000).nullable(),
  maxAttemptsPerTask: z.number().int().min(1).max(100).nullable(),
  dailyBudgetUsd: z.number().min(0).max(100_000).nullable(),
  autoStopAction: z.enum(['awaiting_clarification', 'block_only']).default('awaiting_clarification'),
  modelRouting: modelRoutingSchema.default(null),
});

type WorkerBudgetDto = Omit<ProjectWorkerBudget, 'updatedAt'> & {
  updatedAt: string | null;
};

function budgetToDto(budget: ProjectWorkerBudget): WorkerBudgetDto {
  return {
    ...budget,
    updatedAt: budget.updatedAt ? budget.updatedAt.toISOString() : null,
  };
}

function analyticsToDto(analytics: ProjectWorkerAnalytics): ProjectWorkerAnalytics {
  return analytics;
}

// Mounted under /api/projects (session-cookie auth).
export function workerBudgetRouter(deps: WorkerBudgetRouterDeps): Router {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);

  router.get('/:projectId/worker-budget', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const budget = await deps.manage.get(req.params['projectId'] as string, req.user!.id);
      res.json({ budget: budgetToDto(budget) });
    } catch (e) {
      next(e);
    }
  });

  router.put('/:projectId/worker-budget', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = saveWorkerBudgetSchema.parse(req.body);
      const budget = await deps.manage.save(req.params['projectId'] as string, req.user!.id, body);
      res.json({ budget: budgetToDto(budget) });
    } catch (e) {
      next(e);
    }
  });

  router.get(
    '/:projectId/worker-analytics',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawDays = req.query['days'];
        const days = rawDays !== undefined ? Number(rawDays) : undefined;
        const analytics = await deps.getAnalytics.execute(
          req.params['projectId'] as string,
          req.user!.id,
          days,
        );
        res.json({ analytics: analyticsToDto(analytics) });
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}
