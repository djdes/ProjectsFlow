import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  MILESTONE_KINDS,
  MILESTONE_STATUSES,
  MilestoneNotFoundError,
  MilestoneValidationError,
  type MilestoneWithProgress,
} from '../../domain/milestone/Milestone.js';
import type { ManageMilestones } from '../../application/milestone/ManageMilestones.js';
import { requireAuth } from '../middleware/requireAuth.js';

export type MilestonesRouterDeps = {
  readonly manage: ManageMilestones;
  readonly notifyProjectChanged?: (projectId: string) => void;
  readonly notifyTaskChanged?: (projectId: string) => void;
};

const ymdOrNullSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u, 'Дата должна быть в формате YYYY-MM-DD')
  .nullable();

const createMilestoneSchema = z.object({
  title: z.string().trim().min(1, 'Введите название').max(160),
  description: z.string().max(4000).nullable().optional(),
  kind: z.enum(MILESTONE_KINDS).optional(),
  status: z.enum(MILESTONE_STATUSES).optional(),
  startDate: ymdOrNullSchema.optional(),
  dueDate: ymdOrNullSchema.optional(),
  isPublic: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
});

const updateMilestoneSchema = z
  .object({
    title: z.string().trim().min(1, 'Введите название').max(160).optional(),
    description: z.string().max(4000).nullable().optional(),
    kind: z.enum(MILESTONE_KINDS).optional(),
    status: z.enum(MILESTONE_STATUSES).optional(),
    startDate: ymdOrNullSchema.optional(),
    dueDate: ymdOrNullSchema.optional(),
    isPublic: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Нечего обновлять' });

function toDto(m: MilestoneWithProgress) {
  return {
    id: m.id,
    projectId: m.projectId,
    title: m.title,
    description: m.description,
    kind: m.kind,
    status: m.status,
    startDate: m.startDate,
    dueDate: m.dueDate,
    isPublic: m.isPublic,
    sortOrder: m.sortOrder,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    progress: m.progress,
  };
}

function handleMilestoneError(error: unknown, res: Response): boolean {
  if (error instanceof MilestoneNotFoundError) {
    res.status(404).json({ error: error.code, message: error.message });
    return true;
  }
  if (error instanceof MilestoneValidationError) {
    res.status(400).json({ error: error.code, message: error.message });
    return true;
  }
  return false;
}

export function milestonesRouter(deps: MilestonesRouterDeps): Router {
  const router = Router();

  router.get(
    '/:projectId/milestones',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const milestones = await deps.manage.list(projectId, req.user!.id);
        res.status(200).json({ milestones: milestones.map(toDto) });
      } catch (error) {
        if (handleMilestoneError(error, res)) return;
        next(error);
      }
    },
  );

  router.post(
    '/:projectId/milestones',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const body = createMilestoneSchema.parse(req.body);
        const milestone = await deps.manage.create(projectId, req.user!.id, body);
        deps.notifyProjectChanged?.(projectId);
        res.status(201).json({ milestone: toDto(milestone) });
      } catch (error) {
        if (handleMilestoneError(error, res)) return;
        next(error);
      }
    },
  );

  router.patch(
    '/:projectId/milestones/:milestoneId',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const milestoneId = req.params['milestoneId'] as string;
        const body = updateMilestoneSchema.parse(req.body);
        const milestone = await deps.manage.update(projectId, req.user!.id, milestoneId, body);
        deps.notifyProjectChanged?.(projectId);
        res.status(200).json({ milestone: toDto(milestone) });
      } catch (error) {
        if (handleMilestoneError(error, res)) return;
        next(error);
      }
    },
  );

  router.delete(
    '/:projectId/milestones/:milestoneId',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = req.params['projectId'] as string;
        const milestoneId = req.params['milestoneId'] as string;
        await deps.manage.delete(projectId, req.user!.id, milestoneId);
        deps.notifyProjectChanged?.(projectId);
        deps.notifyTaskChanged?.(projectId);
        res.status(204).end();
      } catch (error) {
        if (handleMilestoneError(error, res)) return;
        next(error);
      }
    },
  );

  return router;
}
