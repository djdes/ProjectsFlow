import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  SEMANTIC_ENTITY_KINDS,
  type SemanticEntityKind,
} from '../../domain/semantic-search/SemanticDocument.js';
import type { SemanticSearchAndAsk } from '../../application/semantic-search/SemanticSearchAndAsk.js';
import { requireAuth } from '../middleware/requireAuth.js';

type Deps = {
  readonly service: SemanticSearchAndAsk;
};

const askSchema = z.object({
  question: z.string().trim().min(2).max(2000),
  projectId: z.string().trim().min(1).max(64).optional(),
});

const checkDuplicatesSchema = z.object({
  text: z.string().trim().min(1).max(16000),
  limit: z.number().int().min(1).max(10).optional(),
});

const VALID_KINDS = new Set<string>(SEMANTIC_ENTITY_KINDS);

function parseKindsParam(raw: unknown): SemanticEntityKind[] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is SemanticEntityKind => VALID_KINDS.has(s));
  return list.length > 0 ? list : undefined;
}

// Semantic / hybrid search and cross-project RAG Q&A routes mounted under /api/semantic.
export function semanticSearchRouter(deps: Deps): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/search', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
      const projectId =
        typeof req.query['projectId'] === 'string' && req.query['projectId'].trim()
          ? req.query['projectId'].trim()
          : undefined;
      const limitRaw = typeof req.query['limit'] === 'string' ? Number(req.query['limit']) : undefined;
      const limit =
        limitRaw !== undefined && Number.isFinite(limitRaw) && limitRaw > 0
          ? Math.min(50, Math.floor(limitRaw))
          : undefined;
      const kinds = parseKindsParam(req.query['kinds']);

      const results = await deps.service.hybridSearch({
        userId: req.user!.id,
        query: q,
        projectId,
        limit,
        kinds,
      });
      res.json({ results });
    } catch (e) {
      next(e);
    }
  });

  router.post('/ask', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = askSchema.parse(req.body);
      const result = await deps.service.askWorkspace({
        userId: req.user!.id,
        question: parsed.question,
        projectId: parsed.projectId,
      });
      res.json(result);
    } catch (e) {
      next(e);
    }
  });

  return router;
}

// Duplicate task check mounted under /api/projects (before tasksRouter /:taskId routes).
export function taskDuplicatesRouter(deps: Deps): Router {
  const router = Router();
  router.use(requireAuth);

  router.post(
    '/:projectId/tasks/check-duplicates',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projectId = String(req.params['projectId'] ?? '');
        const parsed = checkDuplicatesSchema.parse(req.body);
        const duplicates = await deps.service.findDuplicateTasks({
          userId: req.user!.id,
          projectId,
          text: parsed.text,
          limit: parsed.limit,
        });
        res.json({ duplicates });
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}
