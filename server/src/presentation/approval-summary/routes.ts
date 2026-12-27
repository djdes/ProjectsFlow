import { Router } from 'express';
import { z } from 'zod';
import type { AcceptAndMergeTaskPr } from '../../application/approval-summary/AcceptAndMergeTaskPr.js';
import type { GetApprovalSummary } from '../../application/approval-summary/GetApprovalSummary.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { toDto } from '../tasks/routes.js';

export type ApprovalSummaryRouterDeps = {
  readonly get: GetApprovalSummary;
  readonly acceptAndMerge?: Pick<AcceptAndMergeTaskPr, 'execute'>;
  readonly notifyTaskChanged?: (projectId: string, extraUserIds?: readonly string[]) => void;
  readonly notifyCommentAdded?: (
    projectId: string,
    taskId: string,
    commentId: string,
    ownerUserId: string,
    actorKind?: 'user' | 'agent' | 'system',
    agentName?: string | null,
  ) => void;
  readonly notifyStatusChanged?: (
    projectId: string,
    taskId: string,
    oldStatus: string,
    newStatus: string,
    actorUserId: string,
  ) => void;
};

const acceptAndMergeSchema = z
  .object({
    prNumber: z.number().int().positive().optional(),
    mergeMethod: z.enum(['squash', 'merge', 'rebase']).optional(),
  })
  .optional();

// Расширенная приёмка («На утверждении», db/186 + db/201):
// - GET /:projectId/tasks/:taskId/approval-summary — сводка, чек-лист требований, скриншоты, PR
// - POST /:projectId/tasks/:taskId/approval/accept-and-merge — смержить PR и принять задачу
// Маунтится под /api/projects; доступ проверяется внутри use-case'ов.
export function approvalSummaryRouter(deps: ApprovalSummaryRouterDeps): Router {
  const router = Router();

  // requireAuth — на самом маршруте, а не router.use: роутер висит на общем /api/projects
  // и не должен требовать сессию от чужих путей под этим префиксом.
  router.get('/:projectId/tasks/:taskId/approval-summary', requireAuth, async (req, res, next) => {
    try {
      const result = await deps.get.execute(
        req.params['projectId'] as string,
        req.user!.id,
        req.params['taskId'] as string,
      );
      res.json({
        summary: result.summary,
        generatedAt: result.generatedAt?.toISOString() ?? null,
        checklist: result.checklist,
        screenshots: result.screenshots,
        pr: result.pr,
      });
    } catch (error) {
      next(error);
    }
  });

  if (deps.acceptAndMerge) {
    const acceptAndMerge = deps.acceptAndMerge;
    router.post('/:projectId/tasks/:taskId/approval/accept-and-merge', requireAuth, async (req, res, next) => {
      try {
        const projectId = req.params['projectId'] as string;
        const taskId = req.params['taskId'] as string;
        const body = acceptAndMergeSchema.parse(req.body ?? {});
        const result = await acceptAndMerge.execute({
          projectId,
          taskId,
          actorUserId: req.user!.id,
          prNumber: body?.prNumber,
          mergeMethod: body?.mergeMethod,
        });
        deps.notifyTaskChanged?.(projectId, [result.task.assignee.userId]);
        deps.notifyCommentAdded?.(
          projectId,
          taskId,
          result.comment.id,
          req.user!.id,
          result.comment.actorKind,
          result.comment.agentName,
        );
        deps.notifyStatusChanged?.(projectId, taskId, 'pending_approval', result.task.status, req.user!.id);
        res.json({
          task: toDto(result.task),
          comment: {
            ...result.comment,
            createdAt: result.comment.createdAt.toISOString(),
            updatedAt: result.comment.updatedAt.toISOString(),
          },
          pr: result.pr,
          mergeSha: result.mergeSha,
        });
      } catch (error) {
        next(error);
      }
    });
  }

  return router;
}
