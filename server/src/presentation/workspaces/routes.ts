import { Router, type Request, type Response, type NextFunction } from 'express';
import type { WorkspaceService } from '../../application/workspace/WorkspaceService.js';
import type { ManageWorkspaceProjectAccess } from '../../application/workspace/ManageWorkspaceProjectAccess.js';
import type {
  Workspace,
  WorkspaceCommitSyncMode,
  WorkspaceKind,
} from '../../domain/workspace/Workspace.js';
import type { WorkspaceListItem } from '../../application/workspace/WorkspaceRepository.js';
import type { WorkspaceMember, WorkspaceRole } from '../../domain/workspace/WorkspaceMember.js';
import type { WorkspaceInvite } from '../../domain/workspace/WorkspaceInvite.js';
import type { ManageWorkspaceInvite } from '../../application/workspace/ManageWorkspaceInvite.js';
import type { CreateWorkspaceInvite } from '../../application/workspace/CreateWorkspaceInvite.js';
import type { ListWorkspaceInvites } from '../../application/workspace/ListWorkspaceInvites.js';
import type { DeleteWorkspaceInvite } from '../../application/workspace/DeleteWorkspaceInvite.js';
import type { ManageWorkspaceAssigneeDigest } from '../../application/digest/ManageWorkspaceAssigneeDigest.js';
import type { BulkSetWorkspaceCommitSync } from '../../application/commit-sync/BulkSetWorkspaceCommitSync.js';
import type { ListWorkspaceCommitSyncProjects } from '../../application/commit-sync/ListWorkspaceCommitSyncProjects.js';
import type { SetWorkspaceCommitSyncProjects } from '../../application/commit-sync/SetWorkspaceCommitSyncProjects.js';
import type { BulkManageWorkspaceKanbanColumns } from '../../application/kanban/BulkManageWorkspaceKanbanColumns.js';
import type { ManageTelegramWorkGroups } from '../../application/telegram/ManageTelegramWorkGroups.js';
import type { SyncTelegramGroupMembers } from '../../application/telegram/SyncTelegramGroupMembers.js';
import type { TelegramWorkGroup } from '../../application/telegram/TelegramWorkGroupRepository.js';
import type { InviteNeighbors, ListWorkspaceInviteCandidates } from '../../application/workspace/InviteNeighbors.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { z } from 'zod';
import {
  addMemberSchema,
  addTelegramWorkGroupSchema,
  setTelegramGroupProjectsSchema,
  setTelegramGroupModeSchema,
  changeRoleSchema,
  createTelegramGroupLinkSchema,
  inviteNeighborsSchema,
  createWorkspaceInviteSchema,
  createWorkspaceSchema,
  moveProjectSchema,
  resolveWorkspaceTelegramGroupSchema,
  saveWorkspaceAssigneeDigestSchema,
  setCurrentSchema,
  updateWorkspaceSchema,
} from './schemas.js';

// Применить ОБЩЕЕ расписание сверки (время/дни/режим) ко всем проектам пространства.
// Enabled здесь нет: включённость пер-проектная, задаётся отдельным чеклист-эндпоинтом.
const bulkCommitSyncSchema = z.object({
  hour: z.number().int().min(0).max(23).default(17),
  minute: z.number().int().min(0).max(59).default(0),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([0, 1, 2, 3, 4, 5, 6]),
  // Режим сверки: 'auto' — переносить задачи, 'propose' — только оповещать.
  action: z.enum(['propose', 'auto']).default('propose'),
});

// Пер-проектная включённость сверки из чеклиста: список id включённых проектов.
const setCommitSyncProjectsSchema = z.object({
  enabledProjectIds: z.array(z.string()).max(1000).default([]),
});

// Кастомная колонка на все проекты пространства (db/154). Идентификатор — название:
// слоты в разных проектах свои, и пользователь оперирует именно названием.
const workspaceKanbanColumnSchema = z.object({
  label: z.string().trim().min(1, 'Введите название колонки').max(40),
});

type WorkspaceDto = {
  id: string;
  name: string;
  icon: string | null;
  kind: WorkspaceKind;
  // Приёмка задач руководителем (db/150): включена ли она в этом пространстве.
  requireTaskApproval: boolean;
  workerEnabled: boolean;
  // Режим сверки коммитов в пространстве (db/155): 'off' | 'propose' | 'auto'.
  commitSyncMode: WorkspaceCommitSyncMode;
  ownerUserId: string;
  role?: WorkspaceRole;
  projectCount?: number;
  memberCount?: number;
  isCurrent?: boolean;
  createdAt: string;
};

function toDto(ws: Workspace): WorkspaceDto;
function toDto(ws: WorkspaceListItem, isCurrent: boolean): WorkspaceDto;
function toDto(ws: Workspace | WorkspaceListItem, isCurrent?: boolean): WorkspaceDto {
  const listItem = ws as Partial<WorkspaceListItem>;
  return {
    id: ws.id,
    name: ws.name,
    icon: ws.icon,
    kind: ws.kind,
    requireTaskApproval: ws.requireTaskApproval,
    workerEnabled: ws.workerEnabled,
    commitSyncMode: ws.commitSyncMode,
    ownerUserId: ws.ownerUserId,
    role: listItem.role,
    projectCount: listItem.projectCount,
    memberCount: listItem.memberCount,
    isCurrent,
    createdAt: ws.createdAt.toISOString(),
  };
}

function memberToDto(m: WorkspaceMember): {
  userId: string;
  role: WorkspaceRole;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
} {
  return {
    userId: m.userId,
    role: m.role,
    displayName: m.displayName ?? null,
    email: m.email ?? null,
    avatarUrl: m.avatarUrl ?? null,
  };
}

// Полная форма — зеркало InviteDto из projects/routes.ts (эррата #3): клиент объявит
// домен WorkspaceInviteDto с этими полями. token/url — только в ответе на create.
type WorkspaceInviteDto = {
  id: string;
  workspaceId: string;
  role: 'editor' | 'viewer';
  email: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
  createdByUserId: string;
  createdAt: string;
  token?: string;
  url?: string;
  excludedProjectIds: readonly string[];
  delivery: WorkspaceInvite['delivery'];
  deliveryNextAttemptAt: string | null;
  lastSentAt: string | null;
  reused?: boolean;
};

function inviteToDto(
  i: WorkspaceInvite,
  opts?: { includeToken?: boolean; appUrl?: string },
): WorkspaceInviteDto {
  const dto: WorkspaceInviteDto = {
    id: i.id,
    workspaceId: i.workspaceId,
    role: i.role,
    email: i.email,
    expiresAt: i.expiresAt.toISOString(),
    acceptedAt: i.acceptedAt?.toISOString() ?? null,
    acceptedByUserId: i.acceptedByUserId,
    createdByUserId: i.createdByUserId,
    createdAt: i.createdAt.toISOString(),
    excludedProjectIds: i.excludedProjectIds ?? [],
    delivery: i.delivery ?? null,
    deliveryNextAttemptAt: i.deliveryNextAttemptAt?.toISOString() ?? null,
    lastSentAt: i.lastSentAt?.toISOString() ?? null,
  };
  if (opts?.includeToken) {
    dto.token = i.token;
    if (opts.appUrl) dto.url = `${opts.appUrl.replace(/\/$/, '')}/invite/${i.token}`;
  }
  return dto;
}

type Deps = {
  readonly service: WorkspaceService;
  readonly projectAccess?: ManageWorkspaceProjectAccess;
  readonly invites: {
    readonly create: CreateWorkspaceInvite;
    readonly manage: ManageWorkspaceInvite;
    readonly list: ListWorkspaceInvites;
    readonly delete: DeleteWorkspaceInvite;
  };
  readonly assigneeDigest: ManageWorkspaceAssigneeDigest;
  readonly bulkCommitSync: BulkSetWorkspaceCommitSync;
  readonly listCommitSyncProjects: ListWorkspaceCommitSyncProjects;
  readonly setCommitSyncProjects: SetWorkspaceCommitSyncProjects;
  // Кастомные колонки канбана на все проекты пространства (db/154).
  readonly bulkKanbanColumns: BulkManageWorkspaceKanbanColumns;
  // Рабочие Telegram-группы (db/181). Необязательно: без бота роуты отвечают 503.
  readonly telegramGroups?: ManageTelegramWorkGroups;
  // Участники рабочих групп (db/191): «N в Telegram, M связаны с PF».
  readonly telegramGroupMembers?: Pick<SyncTelegramGroupMembers, 'summary'>;
  // «Добавить из соседних»: люди из других пространств приглашающего.
  readonly neighborInvites?: {
    readonly list: ListWorkspaceInviteCandidates;
    readonly invite: InviteNeighbors;
  };
  readonly appUrl: string;
};

function telegramGroupToDto(g: TelegramWorkGroup & { readonly transferWorkspaceName?: string | null }): {
  chatId: number;
  title: string | null;
  createdAt: string;
  status: TelegramWorkGroup['status'];
  mode: TelegramWorkGroup['mode'];
  projectIds: readonly string[];
  transferRequest: { workspaceName: string | null; requestedAt: string } | null;
} {
  return {
    chatId: g.chatId,
    title: g.title,
    createdAt: g.createdAt.toISOString(),
    status: g.status,
    mode: g.mode ?? 'standard',
    projectIds: g.projectIds,
    // Запрос другого пространства забрать отключённую группу — ждёт решения владельца.
    transferRequest:
      g.transfer && g.status === 'disconnected'
        ? { workspaceName: g.transferWorkspaceName ?? null, requestedAt: g.transfer.requestedAt.toISOString() }
        : null,
  };
}

export function workspacesRouter(deps: Deps): Router {
  const router = Router();
  router.use(requireAuth);

  const fullDto = async (workspace: Workspace, userId: string): Promise<WorkspaceDto> => {
    const [list, current] = await Promise.all([deps.service.listForUser(userId), deps.service.getCurrentWorkspaceId(userId)]);
    const item = list.find((w) => w.id === workspace.id);
    return item ? toDto(item, item.id === (current ?? list[0]?.id)) : toDto(workspace);
  };

  router.get('/:id/project-access', async (req, res, next) => {
    try {
      if (!deps.projectAccess) { res.sendStatus(503); return; }
      res.json(await deps.projectAccess.list(req.params.id, req.user!.id));
    } catch (error) { next(error); }
  });
  router.put('/:id/project-access/:projectId/:userId', async (req, res, next) => {
    try {
      if (!deps.projectAccess) { res.sendStatus(503); return; }
      const { visible } = z.object({ visible: z.boolean() }).strict().parse(req.body);
      await deps.projectAccess.set(req.params.id, req.user!.id, req.params.projectId, req.params.userId, visible);
      res.status(204).end();
    } catch (error) { next(error); }
  });

  // GET /api/workspaces — мои пространства, активное помечено isCurrent.
  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const [list, current] = await Promise.all([
        deps.service.listForUser(userId),
        deps.service.getCurrentWorkspaceId(userId),
      ]);
      // Если current обнулился (после удаления) — считаем активным первое в списке.
      const currentId = current ?? list[0]?.id ?? null;
      res.json({ workspaces: list.map((w) => toDto(w, w.id === currentId)) });
    } catch (e) {
      next(e);
    }
  });

  // POST /api/workspaces — создать + сделать активным.
  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = createWorkspaceSchema.parse(req.body);
      const ws = await deps.service.create(req.user!.id, { name: body.name, icon: body.icon ?? null });
      res.status(201).json({ workspace: await fullDto(ws, req.user!.id) });
    } catch (e) {
      next(e);
    }
  });

  // PUT /api/workspaces/current — сменить активное.
  router.put('/current', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = setCurrentSchema.parse(req.body);
      await deps.service.switchCurrent(req.user!.id, body.workspaceId);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // PATCH /api/workspaces/:id — переименовать / сменить иконку.
  router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = updateWorkspaceSchema.parse(req.body);
      const workspaceId = req.params.id as string;
      // Приёмка — управленческая настройка со своим гейтом (lead/owner), поэтому идёт
      // отдельным вызовом, а не вместе с названием/иконкой (их правит любой участник).
      if (body.requireTaskApproval !== undefined) {
        await deps.service.setTaskApproval(workspaceId, req.user!.id, body.requireTaskApproval);
      }
      // Тот же гейт lead/owner, что у приёмки. Выключение перекладывает задачи из колонки
      // «Воркер» в черновики — сколько именно, отдаём клиенту, чтобы он сказал это вслух.
      let movedTaskCount = 0;
      if (body.workerEnabled !== undefined) {
        const result = await deps.service.setWorkerEnabled(
          workspaceId,
          req.user!.id,
          body.workerEnabled,
        );
        movedTaskCount = result.movedTaskCount;
      }
      // Режим сверки коммитов (db/155) — тот же управленческий гейт lead/owner.
      if (body.commitSyncMode !== undefined) {
        await deps.service.setCommitSyncMode(workspaceId, req.user!.id, body.commitSyncMode);
      }
      const ws = await deps.service.rename(workspaceId, req.user!.id, body);
      res.json({ workspace: await fullDto(ws, req.user!.id), movedTaskCount });
    } catch (e) {
      next(e);
    }
  });

  // DELETE /api/workspaces/:id — удалить пространство.
  router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await deps.service.deleteWorkspace(req.params.id as string, req.user!.id);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // GET /api/workspaces/:id/members
  router.get('/:id/members', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const members = await deps.service.listMembers(req.params.id as string, req.user!.id);
      res.json({ members: members.map(memberToDto) });
    } catch (e) {
      next(e);
    }
  });

  router.get(
    '/:id/assignee-digest',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.assigneeDigest.get(
          req.params.id as string,
          req.user!.id,
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  router.put(
    '/:id/assignee-digest',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = saveWorkspaceAssigneeDigestSchema.parse(req.body);
        const settings = await deps.assigneeDigest.save(
          req.params.id as string,
          req.user!.id,
          body,
        );
        res.json({ settings });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/:id/assignee-digest/send-now',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await deps.assigneeDigest.sendNow(
          req.params.id as string,
          req.user!.id,
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /:id/commit-sync/apply-all — применить ОБЩЕЕ расписание сверки (время/дни/режим) ко
  // всем проектам пространства. Включённость проектов не трогается — она пер-проектная (ниже).
  router.post(
    '/:id/commit-sync/apply-all',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = bulkCommitSyncSchema.parse(req.body);
        const result = await deps.bulkCommitSync.execute(
          req.params.id as string,
          req.user!.id,
          body,
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  // GET /:id/commit-sync/projects — проекты пространства + пер-проектный флаг сверки (чеклист).
  router.get(
    '/:id/commit-sync/projects',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const projects = await deps.listCommitSyncProjects.execute(
          req.params.id as string,
          req.user!.id,
        );
        res.json({ projects });
      } catch (error) {
        next(error);
      }
    },
  );

  // PUT /:id/commit-sync/projects — пер-проектная включённость сверки из чеклиста: проекты из
  // списка включаются, остальные проекты пространства выключаются.
  router.put(
    '/:id/commit-sync/projects',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = setCommitSyncProjectsSchema.parse(req.body);
        const result = await deps.setCommitSyncProjects.execute(
          req.params.id as string,
          req.user!.id,
          body.enabledProjectIds,
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  // Кастомные колонки канбана на уровне пространства (db/154). Колонка идентифицируется
  // НАЗВАНИЕМ: в разных проектах она может занимать разные слоты.
  router.get('/:id/kanban-columns', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const columns = await deps.bulkKanbanColumns.list(req.params.id as string, req.user!.id);
      res.json({ columns });
    } catch (error) {
      next(error);
    }
  });

  router.post('/:id/kanban-columns', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = workspaceKanbanColumnSchema.parse(req.body);
      const result = await deps.bulkKanbanColumns.createEverywhere(
        req.params.id as string,
        req.user!.id,
        body.label,
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  // DELETE с телом плохо переносится прокси/клиентами, а название колонки в пути ломается
  // на слешах/кириллице — поэтому удаление у всех оформлено как POST-действие.
  router.post(
    '/:id/kanban-columns/delete-all',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = workspaceKanbanColumnSchema.parse(req.body);
        const result = await deps.bulkKanbanColumns.deleteEverywhere(
          req.params.id as string,
          req.user!.id,
          body.label,
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/:id/assignee-digest/groups',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const groups = await deps.assigneeDigest.listGroups(
          req.params.id as string,
          req.user!.id,
        );
        res.json({ groups });
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/:id/assignee-digest/group/resolve',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const body = resolveWorkspaceTelegramGroupSchema.parse(req.body);
        const result = await deps.assigneeDigest.resolveGroupTitle(
          req.params.id as string,
          req.user!.id,
          body.chatId,
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  // POST /api/workspaces/:id/members — «добавить по email». Account emails are not verified, so
  // nobody is added directly: an invite goes to the mailbox and access appears once it is accepted.
  router.post('/:id/members', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = addMemberSchema.parse(req.body);
      const role = body.role ?? 'editor';
      if (role !== 'editor' && role !== 'viewer') {
        res.status(400).json({
          error: 'invite_role_unsupported',
          message: 'Сначала пригласите участника, а роль руководителя или владельца назначьте после принятия',
        });
        return;
      }
      const { invite } = await deps.invites.create.execute({
        workspaceId: req.params.id as string,
        actorUserId: req.user!.id,
        role,
        email: body.email,
      });
      res.status(202).json({ invite: inviteToDto(invite, {}) });
    } catch (e) {
      next(e);
    }
  });

  // PATCH /api/workspaces/:id/members/:userId — сменить роль.
  router.patch('/:id/members/:userId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = changeRoleSchema.parse(req.body);
      await deps.service.changeMemberRole(req.params.id as string, req.user!.id, req.params.userId as string, body.role);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // DELETE /api/workspaces/:id/members/:userId — удалить участника.
  router.delete('/:id/members/:userId', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await deps.service.removeMember(req.params.id as string, req.user!.id, req.params.userId as string);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // GET /api/workspaces/:id/projects — проекты пространства.
  router.get('/:id/projects', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const projects = await deps.service.listProjects(req.params.id as string, req.user!.id);
      res.json({ projects });
    } catch (e) {
      next(e);
    }
  });

  // POST /api/workspaces/:id/projects/:projectId/move — перенести проект в другое пространство.
  router.post('/:id/projects/:projectId/move', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = moveProjectSchema.parse(req.body);
      await deps.service.moveProject(req.params.id as string, req.user!.id, req.params.projectId as string, body.targetWorkspaceId);
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // Рабочие Telegram-группы пространства (db/181): список, ссылка «Подключить группу»
  // (бот сам узнаёт id группы), ручное добавление по id и отключение.
  router.get('/:id/telegram-groups', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const { groups, mainGroup, botUsername } = await deps.telegramGroups.list(req.params.id, req.user!.id);
      res.json({ groups: groups.map(telegramGroupToDto), mainGroup, botUsername });
    } catch (error) { next(error); }
  });
  router.post('/:id/telegram-groups/link', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const { purpose } = createTelegramGroupLinkSchema.parse(req.body ?? {});
      const link = await deps.telegramGroups.createLink(req.params.id, req.user!.id, purpose);
      res.json({ url: link.url, expiresAt: link.expiresAt.toISOString() });
    } catch (error) { next(error); }
  });
  router.post('/:id/telegram-groups', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const { chatId } = addTelegramWorkGroupSchema.parse(req.body);
      const group = await deps.telegramGroups.addManual(req.params.id, req.user!.id, chatId);
      res.status(201).json({ group: telegramGroupToDto(group) });
    } catch (error) { next(error); }
  });
  // Черновик группы (бот сам добавлен в группу, db/189): «Подключить» — владелец/руководитель.
  // «Отклонить» — тот же DELETE ниже.
  router.post('/:id/telegram-groups/:chatId/confirm', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const chatId = Number(req.params.chatId);
      if (!Number.isSafeInteger(chatId)) { res.status(400).json({ error: 'invalid_chat_id' }); return; }
      const group = await deps.telegramGroups.confirm(req.params.id, req.user!.id, chatId);
      res.json({ group: telegramGroupToDto(group) });
    } catch (error) { next(error); }
  });
  // Перенос отключённой группы в другое пространство: решает только владелец пространства группы.
  router.post('/:id/telegram-groups/:chatId/transfer/:decision', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const chatId = Number(req.params.chatId);
      if (!Number.isSafeInteger(chatId)) { res.status(400).json({ error: 'invalid_chat_id' }); return; }
      const decision = req.params.decision;
      if (decision === 'approve') await deps.telegramGroups.approveTransfer(req.params.id, req.user!.id, chatId);
      else if (decision === 'reject') await deps.telegramGroups.rejectTransfer(req.params.id, req.user!.id, chatId);
      else { res.sendStatus(404); return; }
      res.sendStatus(204);
    } catch (error) { next(error); }
  });
  // Проекты группы целиком (db/189). Пустой список — все проекты пространства.
  router.put('/:id/telegram-groups/:chatId/projects', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const chatId = Number(req.params.chatId);
      if (!Number.isSafeInteger(chatId)) { res.status(400).json({ error: 'invalid_chat_id' }); return; }
      const { projectIds } = setTelegramGroupProjectsSchema.parse(req.body);
      const group = await deps.telegramGroups.setProjects(req.params.id, req.user!.id, chatId, projectIds);
      res.json({ group: telegramGroupToDto(group) });
    } catch (error) { next(error); }
  });
  // Режим группы: standard | incident (spec 2026-11-17, раздел 3).
  router.put('/:id/telegram-groups/:chatId/mode', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const chatId = Number(req.params.chatId);
      if (!Number.isSafeInteger(chatId)) { res.status(400).json({ error: 'invalid_chat_id' }); return; }
      const { mode } = setTelegramGroupModeSchema.parse(req.body);
      const group = await deps.telegramGroups.setMode(req.params.id, req.user!.id, chatId, mode);
      res.json({ group: telegramGroupToDto(group) });
    } catch (error) { next(error); }
  });
  // Участники группы: сколько знает бот, кто связан с PF, админ ли бот (иначе — подсказка).
  router.get('/:id/telegram-groups/:chatId/members', async (req, res, next) => {
    try {
      if (!deps.telegramGroupMembers) { res.sendStatus(503); return; }
      const chatId = Number(req.params.chatId);
      if (!Number.isSafeInteger(chatId)) { res.status(400).json({ error: 'invalid_chat_id' }); return; }
      const summary = await deps.telegramGroupMembers.summary(req.params.id, req.user!.id, chatId);
      res.json(summary);
    } catch (error) { next(error); }
  });
  router.delete('/:id/telegram-groups/:chatId', async (req, res, next) => {
    try {
      if (!deps.telegramGroups) { res.sendStatus(503); return; }
      const chatId = Number(req.params.chatId);
      if (!Number.isSafeInteger(chatId)) { res.status(400).json({ error: 'invalid_chat_id' }); return; }
      await deps.telegramGroups.remove(req.params.id, req.user!.id, chatId);
      res.status(204).end();
    } catch (error) { next(error); }
  });

  // GET /api/workspaces/:id/invites — непринятые приглашения, включая истёкшие. Без token.
  router.get('/:id/invites', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const list = await deps.invites.list.execute(req.params.id as string, req.user!.id);
      res.json({ invites: list.map((i) => inviteToDto(i)) });
    } catch (e) {
      next(e);
    }
  });

  // POST /api/workspaces/:id/invites — создать или вернуть существующее приглашение.
  router.post('/:id/invites', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = createWorkspaceInviteSchema.parse(req.body);
      const { invite, reused, canShare } = await deps.invites.create.execute({
        workspaceId: req.params.id as string,
        actorUserId: req.user!.id,
        role: body.role,
        email: body.email,
        excludedProjectIds: body.excludedProjectIds,
      });
      res.status(reused ? 200 : 201).json({
        invite: { ...inviteToDto(invite, { includeToken: canShare, appUrl: deps.appUrl }), reused },
      });
    } catch (e) {
      next(e);
    }
  });

  // «Из соседних пространств»: кандидаты и пакетное приглашение по id.
  router.get('/:id/invite-candidates', async (req, res, next) => {
    try {
      if (!deps.neighborInvites) { res.sendStatus(503); return; }
      const candidates = await deps.neighborInvites.list.execute(req.params.id, req.user!.id);
      res.json({ candidates });
    } catch (error) { next(error); }
  });
  router.post('/:id/invites/neighbors', async (req, res, next) => {
    try {
      if (!deps.neighborInvites) { res.sendStatus(503); return; }
      const body = inviteNeighborsSchema.parse(req.body);
      const result = await deps.neighborInvites.invite.execute({
        workspaceId: req.params.id,
        actorUserId: req.user!.id,
        userIds: body.userIds,
        role: body.role,
      });
      res.json(result);
    } catch (error) { next(error); }
  });

  // Token доступен только тем, кто вправе управлять этим приглашением.
  router.get('/:id/invites/:inviteId/link', async (req, res, next) => {
    try {
      const url = await deps.invites.manage.link(req.params.id, req.user!.id, req.params.inviteId);
      res.json({ url });
    } catch (error) { next(error); }
  });
  router.post('/:id/invites/:inviteId/resend', async (req, res, next) => {
    try {
      const invite = await deps.invites.manage.resend(req.params.id, req.user!.id, req.params.inviteId);
      res.json({ invite: inviteToDto(invite) });
    } catch (error) { next(error); }
  });

  // DELETE /api/workspaces/:id/invites/:inviteId — отозвать invite.
  router.delete(
    '/:id/invites/:inviteId',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await deps.invites.delete.execute(
          req.params.id as string,
          req.user!.id,
          req.params['inviteId'] as string,
        );
        res.status(204).end();
      } catch (e) {
        next(e);
      }
    },
  );

  return router;
}
