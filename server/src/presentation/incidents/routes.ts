import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type {
  IncidentPolicy,
  IncidentTaskLinkView,
} from '../../domain/incidents/IncidentPolicy.js';
import type { ManageIncidentPolicy } from '../../application/incidents/ManageIncidentPolicy.js';
import { requireAuth } from '../middleware/requireAuth.js';

const saveIncidentPolicySchema = z.object({
  enabled: z.boolean(),
  autoAssignWorker: z.boolean(),
  errorSpikeThreshold: z.number().int().min(1).max(1000),
  errorSpikeWindowMinutes: z.number().int().min(1).max(1440),
  minAlertSeverity: z.enum(['info', 'warning', 'critical']),
});

function policyToDto(p: IncidentPolicy): Record<string, unknown> {
  return {
    projectId: p.projectId,
    enabled: p.enabled,
    autoAssignWorker: p.autoAssignWorker,
    errorSpikeThreshold: p.errorSpikeThreshold,
    errorSpikeWindowMinutes: p.errorSpikeWindowMinutes,
    minAlertSeverity: p.minAlertSeverity,
    updatedAt: p.updatedAt ? p.updatedAt.toISOString() : null,
  };
}

function linkToDto(l: IncidentTaskLinkView): Record<string, unknown> {
  return {
    id: l.id,
    projectId: l.projectId,
    sourceKind: l.sourceKind,
    fingerprint: l.fingerprint,
    taskId: l.taskId,
    occurrenceCount: l.occurrenceCount,
    lastSeenAt: l.lastSeenAt.toISOString(),
    createdAt: l.createdAt.toISOString(),
    taskStatus: l.taskStatus,
    taskTitle: l.taskTitle,
  };
}

export function incidentsRouter(deps: { readonly manage: ManageIncidentPolicy }): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/:projectId/incident-policy',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const policy = await deps.manage.getPolicy(
          req.params['projectId'] as string,
          req.user!.id,
        );
        res.json({ policy: policyToDto(policy) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.put(
    '/:projectId/incident-policy',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = saveIncidentPolicySchema.parse(req.body);
        const policy = await deps.manage.savePolicy(
          req.params['projectId'] as string,
          req.user!.id,
          body,
        );
        res.json({ policy: policyToDto(policy) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.get(
    '/:projectId/incident-links',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rawLimit = Number(req.query['limit']);
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.round(rawLimit)) : 50;
        const links = await deps.manage.listLinks(
          req.params['projectId'] as string,
          req.user!.id,
          limit,
        );
        res.json({ links: links.map(linkToDto) });
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}
