import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/requireAuth.js';
import type { UserRepository } from '../../application/user/UserRepository.js';
import { LOCALES } from '../../domain/user/locales.js';

type Deps = {
  readonly users: UserRepository;
};

// Тело: { "locale": "en" }. Значения вне LOCALES — 400 (ZodError → errorHandler).
const setLocaleSchema = z.object({
  locale: z.enum(LOCALES),
});

// PUT /api/me/locale — язык интерфейса текущего пользователя (users.locale, db/198).
// Пишем только в свою запись: id берётся из сессии, не из тела.
export function meLocaleRouter(deps: Deps): Router {
  const router = Router();
  router.use(requireAuth);

  router.put('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = setLocaleSchema.parse(req.body);
      await deps.users.setLocale(req.user!.id, body.locale);
      res.json({ locale: body.locale });
    } catch (e) {
      next(e);
    }
  });

  return router;
}
