import { Router } from 'express';
import { z } from 'zod';
import {
  IdeaPlanEmptyIdeaError,
  IdeaPlanEmptyNodesError,
  IdeaPlanGraphError,
  IdeaPlanInvalidOutputError,
} from '../../domain/ai-planner/IdeaPlan.js';
import type { ApplyIdeaPlan } from '../../application/ai-planner/ApplyIdeaPlan.js';
import type { PlanIdeaIntoGraph } from '../../application/ai-planner/PlanIdeaIntoGraph.js';
import type { RateLimiter } from '../../application/ports/RateLimiter.js';
import { requireAuth } from '../middleware/requireAuth.js';

export type AiPlannerRouterDeps = {
  readonly planIdea: PlanIdeaIntoGraph;
  readonly applyPlan: ApplyIdeaPlan;
  readonly rateLimiter?: RateLimiter;
};

const planIdeaBodySchema = z
  .object({
    ideaText: z.string().trim().max(20_000).optional().default(''),
    contextNotes: z.string().trim().max(10_000).nullable().optional(),
    voiceTranscript: z.string().trim().max(20_000).nullable().optional(),
    maxTasks: z.number().int().min(3).max(12).optional(),
  })
  .strict();

const planNodeSchema = z
  .object({
    tempId: z.string().trim().min(1).max(64),
    title: z.string().trim().min(1).max(240),
    description: z.string().max(8_000).default(''),
    acceptanceCriteria: z.array(z.string().max(500)).max(20).default([]),
    taskType: z.enum(['feature', 'bug']),
    priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    runMode: z.enum(['quick', 'full']),
    dependsOnTempIds: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
    estimatedMinutes: z.number().min(1).max(1_440),
    estimatedCostUsd: z.number().min(0).max(500),
  })
  .strict();

const applyIdeaPlanBodySchema = z
  .object({
    summary: z.string().trim().max(2_000).optional(),
    autoStartRoots: z.boolean().optional().default(false),
    assigneeUserId: z.string().uuid().nullable().optional(),
    nodes: z.array(planNodeSchema).min(1).max(20),
  })
  .strict();

/**
 * Mounted under `/api/projects`. Uses route-level `requireAuth` (never router.use)
 * so sibling routes under `/api/projects` are unaffected.
 */
export function aiPlannerRouter(deps: AiPlannerRouterDeps): Router {
  const router = Router();

  router.post('/:projectId/ai/plan-idea', requireAuth, async (req, res, next) => {
    try {
      const userId = req.user!.id;
      if (deps.rateLimiter && !deps.rateLimiter.hit(`ai-planner:${userId}`, 15, 60_000)) {
        res.setHeader('Retry-After', '60');
        res.status(429).json({
          error: 'rate_limited',
          message: 'Слишком много запросов к планировщику. Подождите минуту.',
        });
        return;
      }

      const body = planIdeaBodySchema.parse(req.body ?? {});
      const result = await deps.planIdea.execute({
        projectId: req.params['projectId'] as string,
        userId,
        ideaText: body.ideaText,
        contextNotes: body.contextNotes ?? null,
        voiceTranscript: body.voiceTranscript ?? null,
        maxTasks: body.maxTasks,
      });
      res.json(result);
    } catch (error) {
      if (error instanceof IdeaPlanEmptyIdeaError) {
        res.status(400).json({ error: 'idea_empty', message: error.message });
        return;
      }
      if (error instanceof IdeaPlanGraphError) {
        res.status(422).json({
          error: error.code,
          message: error.message,
          details: { nodeIds: error.nodeIds },
        });
        return;
      }
      if (error instanceof IdeaPlanInvalidOutputError) {
        res.status(502).json({ error: 'idea_plan_invalid_output', message: error.message });
        return;
      }
      next(error);
    }
  });

  router.post('/:projectId/ai/plan-idea/apply', requireAuth, async (req, res, next) => {
    try {
      const body = applyIdeaPlanBodySchema.parse(req.body ?? {});
      const result = await deps.applyPlan.execute({
        projectId: req.params['projectId'] as string,
        userId: req.user!.id,
        summary: body.summary,
        nodes: body.nodes,
        autoStartRoots: body.autoStartRoots,
        assigneeUserId: body.assigneeUserId ?? null,
      });
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof IdeaPlanEmptyNodesError) {
        res.status(400).json({ error: 'idea_plan_empty', message: error.message });
        return;
      }
      if (error instanceof IdeaPlanGraphError) {
        res.status(422).json({
          error: error.code,
          message: error.message,
          details: { nodeIds: error.nodeIds },
        });
        return;
      }
      next(error);
    }
  });

  return router;
}
