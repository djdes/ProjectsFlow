import type { Request, RequestHandler, Response } from 'express';
import type { AiGatewayAccess } from '../../application/llm/aiGatewayAccess.js';
import type { RateLimiter } from '../../application/ports/RateLimiter.js';

export type AiSpend = {
  readonly access: AiGatewayAccess;
  readonly rateLimiter: RateLimiter;
};

type Limit = { readonly bucket: string; readonly perMinute: number };

const FORBIDDEN = 'Доступ к ИИ-шлюзу выдаёт администратор ProjectsFlow.';
const TOO_MANY = 'Слишком много запросов к ИИ. Подождите минуту.';

// Route-level gate for anything that spends the shared subscription. It runs after authentication
// and before the request body is read. `openAiErrors` shapes errors the way codex shows them.
export function requireAiGateway(spend: AiSpend, limit: Limit, openAiErrors = false): RequestHandler {
  const refuse = (res: Response, status: number, code: string, message: string): void => {
    res.status(status).json(openAiErrors ? { error: { type: code, message } } : { error: code, message });
  };
  return (req: Request, res: Response, next) => {
    const userId = req.user?.id;
    if (!userId) {
      refuse(res, 401, 'unauthenticated', 'Требуется вход');
      return;
    }
    const projectId = typeof req.params['projectId'] === 'string' ? req.params['projectId'] : null;
    void spend
      .access(userId, projectId)
      .then((allowed) => {
        if (!allowed) {
          // The id is logged so the owner can add a service account to LLM_GATEWAY_USER_IDS.
          console.warn('[ai-gateway] access denied', { userId, bucket: limit.bucket, projectId });
          refuse(res, 403, 'ai_gateway_forbidden', FORBIDDEN);
          return;
        }
        if (!spend.rateLimiter.hit(`ai:${limit.bucket}:${userId}`, limit.perMinute, 60_000)) {
          res.setHeader('Retry-After', '60');
          refuse(res, 429, 'rate_limited', TOO_MANY);
          return;
        }
        next();
      })
      .catch(next);
  };
}
