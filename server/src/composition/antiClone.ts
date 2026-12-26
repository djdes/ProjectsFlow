import { resolve as resolvePath } from 'node:path';
import { AntiCloneGuard } from '../application/security/AntiCloneGuard.js';
import { HumanCheckDelivery } from '../application/security/HumanCheckDelivery.js';
import { resolveAntiCloneMode } from '../domain/security/antiClone.js';
import { FileSecurityLog } from '../infrastructure/security/FileSecurityLog.js';
import type { AntiCloneDeps } from '../presentation/security/antiClone.js';
import { userRepo } from './core.js';
import { agentRateLimiter, emailSender, telegramBotToken, telegramClient } from './taskServices.js';

// Copy protection for signed-in browser sessions (docs/anti-clone.md).

const securityLog = new FileSecurityLog(resolvePath(process.env['SECURITY_LOG_DIR'] ?? 'security-logs'));
// Old files are removed on start and daily, even when nothing new is recorded.
const prune = (): void => {
  void securityLog.prune().catch(() => undefined);
};
prune();
setInterval(prune, 24 * 60 * 60 * 1000).unref();

export const antiCloneHttpDeps: AntiCloneDeps = {
  mode: resolveAntiCloneMode(process.env['ANTI_CLONE_MODE'], process.env['NODE_ENV']),
  allowUserIds: new Set(
    (process.env['ANTI_CLONE_ALLOW_USER_IDS'] ?? '').split(',').map((id) => id.trim()).filter(Boolean),
  ),
  guard: new AntiCloneGuard(),
  delivery: new HumanCheckDelivery({
    users: userRepo,
    // Without a mail server the logging stub would print the code instead of sending it.
    email: process.env['SMTP_HOST'] ? emailSender : null,
    telegram: telegramBotToken ? telegramClient : null,
  }),
  log: securityLog,
  rateLimiter: agentRateLimiter,
};
