import { Router, type NextFunction, type Request, type Response } from 'express';
import type { ListNotifications } from '../../application/notifications/ListNotifications.js';
import type { NotificationAlerts } from '../../application/notifications/NotificationAlerts.js';
import type { CountUnreadNotifications } from '../../application/notifications/CountUnreadNotifications.js';
import type { MarkNotificationRead } from '../../application/notifications/MarkNotificationRead.js';
import type { MarkAllNotificationsRead } from '../../application/notifications/MarkAllNotificationsRead.js';
import {
  notificationTaskId,
  type Notification,
} from '../../domain/notifications/Notification.js';
import type { RealtimeEvent } from '../../domain/realtime/RealtimeEvent.js';
import type { TaskRepository } from '../../application/task/TaskRepository.js';
import { requireAuth } from '../middleware/requireAuth.js';
import type { ResolveActiveWorkspace } from '../../application/workspace/activeWorkspace.js';

type Deps = {
  readonly resolveActiveWorkspace: ResolveActiveWorkspace;
  // Пространства проекта: основное и подключённые (общий проект, db/182).
  readonly getProjectWorkspaceIds: (projectId: string) => Promise<readonly string[]>;
  readonly tasks: TaskRepository;
  readonly list: ListNotifications;
  readonly alerts: NotificationAlerts;
  readonly countUnread: CountUnreadNotifications;
  readonly markRead: MarkNotificationRead;
  readonly markAllRead: MarkAllNotificationsRead;
  // Подписка на real-time-доставку (SSE). Возвращает unsubscribe.
  readonly subscribe: (userId: string, fn: (n: Notification) => void) => () => void;
  // Подписка на «тихие» доменные события (task/project changed) для live-обновления UI.
  readonly subscribeRealtime: (userId: string, fn: (e: RealtimeEvent) => void) => () => void;
};

type NotificationDto = Omit<Notification, 'createdAt' | 'readAt'> & {
  createdAt: string;
  readAt: string | null;
  // Задача из payload'а уехала в корзину: клиент показывает «задача удалена» вместо ссылки
  // в 404. Само уведомление — лог-запись, её текст и наличие в списке не меняются.
  taskDeleted: boolean;
};

// Свежесозданное уведомление (SSE) всегда указывает на живую задачу — ему сверять нечего.
const NO_DELETED_TASKS: ReadonlySet<string> = new Set();

function toDto(n: Notification, deletedTaskIds: ReadonlySet<string>): NotificationDto {
  const taskId = notificationTaskId(n.payload);
  return {
    ...n,
    createdAt: n.createdAt.toISOString(),
    readAt: n.readAt?.toISOString() ?? null,
    taskDeleted: taskId !== null && deletedTaskIds.has(taskId),
  };
}

export function notificationsRouter(deps: Deps): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const unreadOnly = req.query['unread'] === '1' || req.query['unread'] === 'true';
      const actionableOnly = req.query['actionable'] === '1' || req.query['actionable'] === 'true';
      const mineOnly = req.query['mine'] === '1' || req.query['mine'] === 'true';
      const limitParam = Number(req.query['limit'] ?? 50);
      const limit = Number.isFinite(limitParam) ? limitParam : 50;
      const list = await deps.list.execute({
        userId: req.user!.id,
        unreadOnly,
        limit,
        actionableOnly,
        mineOnly,
      });
      const taskIds = list
        .map((n) => notificationTaskId(n.payload))
        .filter((id): id is string => id !== null);
      const deleted = await deps.tasks.findDeletedTaskIds([...new Set(taskIds)]);
      res.json({ notifications: list.map((n) => toDto(n, deleted)) });
    } catch (e) {
      next(e);
    }
  });

  // SSE-поток real-time-уведомлений. Клиент (EventSource) держит коннект; при создании
  // любого уведомления для этого юзера — push'им event 'notification'. X-Accel-Buffering:no
  // отключает буферизацию nginx (иначе события копятся и не доходят сразу).
  router.get('/stream', async (req: Request, res: Response, next: NextFunction) => {
    let workspace;
    try { workspace = await deps.resolveActiveWorkspace(req.user!.id); }
    catch (error) { next(error); return; }
    if (!workspace) { res.status(404).json({ error: 'workspace_not_found' }); return; }
    const workspaceId = workspace.id;
    let closed = false;
    const connectedAt = new Date();
    const rawCursor = req.get('Last-Event-ID');
    const parsedCursor = rawCursor ? new Date(rawCursor) : null;
    const cursor = parsedCursor && Number.isFinite(parsedCursor.getTime())
      ? new Date(Math.floor(Math.max(connectedAt.getTime() - 86_400_000, Math.min(parsedCursor.getTime(), connectedAt.getTime())) / 1000) * 1000)
      : null;
    let replaying = cursor !== null;
    const pending: Notification[] = [];
    const sent = new Set<string>();
    let latest = cursor?.getTime() ?? connectedAt.getTime();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n\n');

    const send = (n: Notification): void => {
      if (closed) return;
      if (replaying) { pending.push(n); return; }
      if (sent.has(n.id)) return;
      sent.add(n.id);
      if (sent.size > 1000) sent.delete(sent.values().next().value!);
      latest = Math.max(latest, n.createdAt.getTime());
      res.write(`id: ${new Date(latest).toISOString()}\nevent: notification\ndata: ${JSON.stringify(toDto(n, NO_DELETED_TASKS))}\n\n`);
    };
    let delivery = Promise.resolve();
    const unsubscribe = deps.subscribe(req.user!.id, (notification) => {
      delivery = delivery.then(async () => {
        if (!closed && await deps.alerts.canReceive(req.user!.id, notification)) send(notification);
      }).catch(() => { /* Do not deliver alerts whose access could not be verified. */ });
    });

    // «Тихие» события: тот же коннект, отдельный event-тип 'realtime'. Клиент по ним
    // рефетчит данные (без toast).
    const sendRealtime = (e: RealtimeEvent): void => {
      const scope = 'workspaceId' in e ? Promise.resolve([e.workspaceId])
        : deps.getProjectWorkspaceIds(e.projectId);
      void scope.then((ids) => {
        if (!closed && workspaceId !== null && ids.includes(workspaceId)) res.write(`event: realtime\ndata: ${JSON.stringify(e)}\n\n`);
      }).catch(() => { /* Do not deliver events whose scope could not be verified. */ });
    };
    const unsubscribeRealtime = deps.subscribeRealtime(req.user!.id, sendRealtime);

    // Heartbeat — не даёт прокси/браузеру закрыть «молчащий» коннект.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);

    res.on('close', () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      unsubscribeRealtime();
    });

    // Subscribe first, then replay: writes arriving during the read are buffered.
    if (cursor) {
      try {
        const missed = await deps.alerts.listSince(req.user!.id, cursor);
        if (!closed) {
          replaying = false;
          for (const n of missed.filter((n) => n.createdAt >= cursor).reverse()) send(n);
          for (const n of pending) send(n);
        }
      } catch {
        // Keep the last cursor so another reconnect retries the missing interval.
        if (!closed) res.end();
        return;
      }
    }
    if (!closed) res.write(`id: ${new Date(latest).toISOString()}\nevent: ready\ndata: {}\n\n`);
  });

  router.get('/unread-count', async (req: Request, res: Response, next: NextFunction) => {
    try {
      // ?actionable=1 — только непрочитанные с действием (бейдж «Действие» в чат-ленте).
      // ?since=<ISO> — бейдж колокольчика: новые с прошлого просмотра + неотвеченные приглашения.
      const actionableOnly = req.query['actionable'] === '1' || req.query['actionable'] === 'true';
      const sinceParam = typeof req.query['since'] === 'string' ? new Date(req.query['since']) : null;
      const since = sinceParam && Number.isFinite(sinceParam.getTime()) ? sinceParam : undefined;
      // ?mine=1 — только «для меня» (колокольчик в режиме «Для меня»).
      const mineOnly = req.query['mine'] === '1' || req.query['mine'] === 'true';
      const count = await deps.countUnread.execute(req.user!.id, { actionableOnly, mineOnly, ...(since ? { since } : {}) });
      res.json({ count });
    } catch (e) {
      next(e);
    }
  });

  // GET /api/notifications/unread-by-workspace — непрочитанные «для меня» в ДРУГИХ
  // пространствах: переключатель пространств ставит счётчик, чтобы их не пропустить.
  router.get('/unread-by-workspace', async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ counts: await deps.countUnread.byOtherWorkspaces(req.user!.id) });
    } catch (e) {
      next(e);
    }
  });

  router.post('/:id/read', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params['id'];
      if (typeof id !== 'string') {
        res.status(404).json({ error: 'not_found' });
        return;
      }
      await deps.markRead.execute(id, req.user!.id);
      // Idempotent: 204 даже если запись уже была прочитана / не существует.
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  router.post('/read-all', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const affected = await deps.markAllRead.execute(req.user!.id);
      res.json({ updated: affected });
    } catch (e) {
      next(e);
    }
  });

  return router;
}
