import { Router, type NextFunction, type Request, type Response } from 'express';
import type {
  ManageTimeTracking,
  TaskTimeEntryView,
  TaskTimeSummary,
} from '../../application/time-tracking/ManageTimeTracking.js';
import type { TimeEntry } from '../../domain/time-tracking/TimeEntry.js';
import { requireAuth } from '../middleware/requireAuth.js';

export type TimeTrackingRouterDeps = {
  readonly manage: ManageTimeTracking;
};

function toEntryDto(entry: TimeEntry): Record<string, unknown> {
  return {
    id: entry.id,
    projectId: entry.projectId,
    taskId: entry.taskId,
    userId: entry.userId,
    startedAt: entry.startedAt.toISOString(),
    endedAt: entry.endedAt ? entry.endedAt.toISOString() : null,
    durationSec: entry.durationSec,
    note: entry.note,
    hourlyRateKopecks: entry.hourlyRateKopecks,
    syncedFinanceEntryId: entry.syncedFinanceEntryId,
    createdAt: entry.createdAt.toISOString(),
  };
}

function toEntryViewDto(entry: TaskTimeEntryView): Record<string, unknown> {
  return {
    ...toEntryDto(entry),
    userDisplayName: entry.userDisplayName,
    effectiveDurationSec: entry.effectiveDurationSec,
    costKopecks: entry.costKopecks,
  };
}

function toTaskSummaryDto(summary: TaskTimeSummary): Record<string, unknown> {
  return {
    projectId: summary.projectId,
    taskId: summary.taskId,
    entries: summary.entries.map(toEntryViewDto),
    activeEntry: summary.activeEntry ? toEntryViewDto(summary.activeEntry) : null,
    totalHumanSeconds: summary.totalHumanSeconds,
    totalHumanCostKopecks: summary.totalHumanCostKopecks,
    aiCostUsd: summary.aiCostUsd,
    aiCostKopecks: summary.aiCostKopecks,
    aiSessionCount: summary.aiSessionCount,
    totalCostKopecks: summary.totalCostKopecks,
    usdToRubRate: summary.usdToRubRate,
  };
}

// Монтируется под /api. requireAuth вешаем на каждый маршрут явно, чтобы не
// перехватывать соседние публичные /api/* маршруты.
export function timeTrackingRouter(deps: TimeTrackingRouterDeps): Router {
  const router = Router();

  const pid = (req: Request): string => req.params['projectId'] as string;
  const tid = (req: Request): string => req.params['taskId'] as string;
  const eid = (req: Request): string => req.params['entryId'] as string;

  router.get('/time-tracking/active', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entry = await deps.manage.getActiveTimer(req.user!.id);
      res.json({ entry: entry ? toEntryDto(entry) : null });
    } catch (e) {
      next(e);
    }
  });

  router.get(
    '/projects/:projectId/tasks/:taskId/time-entries',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const summary = await deps.manage.getTaskTimeSummary(pid(req), tid(req), req.user!.id);
        res.json({ summary: toTaskSummaryDto(summary) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.post(
    '/projects/:projectId/tasks/:taskId/time-entries',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const b = req.body ?? {};
        const entry = await deps.manage.logManualTime(
          pid(req),
          tid(req),
          req.user!.id,
          Number(b.durationSec ?? 0),
          typeof b.note === 'string' ? b.note : null,
        );
        res.status(201).json({ entry: toEntryDto(entry) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.post(
    '/projects/:projectId/tasks/:taskId/time-entries/start',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const b = req.body ?? {};
        const entry = await deps.manage.startTimer(
          pid(req),
          tid(req),
          req.user!.id,
          typeof b.note === 'string' ? b.note : null,
        );
        res.status(201).json({ entry: toEntryDto(entry) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.post(
    '/time-entries/:entryId/stop',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const entry = await deps.manage.stopTimer(eid(req), req.user!.id);
        res.json({ entry: toEntryDto(entry) });
      } catch (e) {
        next(e);
      }
    },
  );

  router.delete(
    '/time-entries/:entryId',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await deps.manage.deleteEntry(eid(req), req.user!.id);
        res.status(204).end();
      } catch (e) {
        next(e);
      }
    },
  );

  router.get(
    '/projects/:projectId/time-summary',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const summary = await deps.manage.getProjectCostBreakdown(pid(req), req.user!.id);
        res.json({ summary });
      } catch (e) {
        next(e);
      }
    },
  );

  router.post(
    '/projects/:projectId/time-summary/sync-finance',
    requireAuth,
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.manage.syncToFinance(pid(req), req.user!.id);
        res.json({ result });
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}
