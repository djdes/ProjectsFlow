// Репозитории, пространства и контекст запроса.
// Часть composition root сервера (порядок модулей = порядок инициализации, см. index.ts).
import { Argon2PasswordHasher } from '../infrastructure/crypto/Argon2PasswordHasher.js';
import { DrizzlePasswordResetTokenRepository } from '../infrastructure/repositories/DrizzlePasswordResetTokenRepository.js';
import { DrizzleProductTelemetryRepository } from '../infrastructure/repositories/DrizzleProductTelemetryRepository.js';
import { DrizzleProjectInviteRepository } from '../infrastructure/repositories/DrizzleProjectInviteRepository.js';
import { DrizzleProjectMemberRepository } from '../infrastructure/repositories/DrizzleProjectMemberRepository.js';
import { DrizzleProjectRepository } from '../infrastructure/repositories/DrizzleProjectRepository.js';
import { DrizzleProjectSharingRepository } from '../infrastructure/repositories/DrizzleProjectSharingRepository.js';
import { DrizzleProjectViewRepository } from '../infrastructure/repositories/DrizzleProjectViewRepository.js';
import { DrizzleRecentTaskViewRepository } from '../infrastructure/repositories/DrizzleRecentTaskViewRepository.js';
import { DrizzleSessionRepository } from '../infrastructure/repositories/DrizzleSessionRepository.js';
import { DrizzleUserRepository } from '../infrastructure/repositories/DrizzleUserRepository.js';
import { DrizzleWorkspaceInviteRepository } from '../infrastructure/repositories/DrizzleWorkspaceInviteRepository.js';
import { DrizzleWorkspaceProjectAccessRepository } from '../infrastructure/repositories/DrizzleWorkspaceProjectAccessRepository.js';
import { DrizzleWorkspaceRepository } from '../infrastructure/repositories/DrizzleWorkspaceRepository.js';
import { RequestMemo } from '../infrastructure/request/RequestMemo.js';
import { RequestWorkspaceContext } from '../infrastructure/workspace/RequestWorkspaceContext.js';
import { TaskVisibility } from '../application/project/TaskVisibility.js';
import { WorkerPolicy } from '../application/workspace/WorkerPolicy.js';
import { type WorkspaceKind } from '../domain/workspace/Workspace.js';
import { WorkspaceService } from '../application/workspace/WorkspaceService.js';
import { db } from '../infrastructure/db/index.js';
import { idGenerator } from '../infrastructure/id/idGenerator.js';
import { isSystemAdmin } from '../application/project/projectAccess.js';
import { resolveWorkspaceForNewProject } from '../application/workspace/resolveWorkspaceForNewProject.js';
import { requireLate } from './late.js';

export const passwordHasher = new Argon2PasswordHasher();
export const now = (): Date => new Date();

// Read-only permission lookups (admin flag, hidden project, membership, approvers, shared-project
// rules) are memoized for the duration of one GET request (requestMemoScope): a task list asks
// them once per task. Nothing is cached across requests.
export const requestMemo = new RequestMemo();

export const userRepo = new DrizzleUserRepository(db, requestMemo);
export const sessionRepo = new DrizzleSessionRepository(db);
export const passwordResetTokenRepo = new DrizzlePasswordResetTokenRepository(db);
export const projectRepo = new DrizzleProjectRepository(db);
export const productTelemetryRepo = new DrizzleProductTelemetryRepository(db);
// Один проект в нескольких пространствах (db/182): правила видимости задач. Пространство
// запроса берём из контекста X-Workspace-Id (объявлен ниже, читается только во время запроса).
export const projectSharingRepo = new DrizzleProjectSharingRepository(db, requestMemo);
export const taskVisibility = new TaskVisibility({
  sharing: projectSharingRepo,
  currentWorkspaceId: (userId) => requestWorkspaceContext.get(userId)?.workspace?.id ?? null,
  isSystemAdmin,
});
export const projectMemberRepo = new DrizzleProjectMemberRepository(db, taskVisibility, requestMemo);
export const projectInviteRepo = new DrizzleProjectInviteRepository(db);
export const workspaceInviteRepo = new DrizzleWorkspaceInviteRepository(db);
export const recentTaskViewRepo = new DrizzleRecentTaskViewRepository(db, projectMemberRepo);
export const projectViewRepo = new DrizzleProjectViewRepository(db);

// === Пространства (workspaces) ===
export const workspaceRepo = new DrizzleWorkspaceRepository(db, requestMemo);
export const workspaceProjectAccessRepo = new DrizzleWorkspaceProjectAccessRepository(db);
export const workspaceService = new WorkspaceService({
  repo: workspaceRepo,
  members: projectMemberRepo,
  projects: projectRepo,
  // Выключение воркера уводит задачи из его колонки в черновики (db/152). Ленивая
  // обёртка, а не прямая ссылка: taskRepo собирается ниже по файлу, и обращение к нему
  // здесь упало бы в TDZ ещё на старте процесса.
  tasks: {
    bulkChangeStatus: (projectIds, from, to) => requireLate('taskRepo').bulkChangeStatus(projectIds, from, to),
  },
  idGen: idGenerator,
});
// Воркер пространства (db/152): одна политика на все двери в статус 'todo'.
export const workerPolicy = new WorkerPolicy({ projects: projectRepo, workspaces: workspaceRepo });
// HTTP requests keep a validated workspace snapshot. Background jobs resolve the
// explicit actor preference; creating a project never redirects to another team.
export const requestWorkspaceContext = new RequestWorkspaceContext();
export const resolveWorkspaceId = async (userId: string): Promise<string> => {
  const scope = requestWorkspaceContext.get(userId);
  if (scope) {
    if (!scope.workspace) throw new Error('workspace_not_found');
    return scope.workspace.id;
  }
  return resolveWorkspaceForNewProject(
    {
      getCurrentWorkspaceId: (uid) => workspaceRepo.getCurrentWorkspaceId(uid),
      getWorkspaceKind: async (workspaceId) => (await workspaceRepo.getById(workspaceId))?.kind ?? null,
      findSoleTeamWorkspaceForUser: (uid) => workspaceRepo.findSoleTeamWorkspaceForUser(uid),
      findAnotherForUser: (uid) => workspaceRepo.findAnotherForUser(uid, ''),
    },
    userId,
  );
};
// Активное пространство для листинга проектов: id + kind (null = нет пространств → пустой список).
// Both kinds use the request workspace snapshot; there is no cross-workspace hub.
export const resolveActiveWorkspace = async (
  userId: string,
): Promise<{ id: string; kind: WorkspaceKind } | null> => {
  const scope = requestWorkspaceContext.get(userId);
  if (scope) return scope.workspace;
  const current = await workspaceRepo.getCurrentWorkspaceId(userId);
  const id = current ?? (await workspaceRepo.findAnotherForUser(userId, ''));
  if (!id) return null;
  const ws = await workspaceRepo.getById(id);
  return ws ? { id: ws.id, kind: ws.kind } : null;
};
// Создаёт пространство по умолчанию новому юзеру + делает активным (для Register).
// Личное пространство (kind='default') содержит только собственные проекты и задачи.
export const createDefaultWorkspace = async (userId: string, displayName: string): Promise<void> => {
  await workspaceService.create(userId, {
    name: `Пространство ${displayName}`,
    icon: null,
    kind: 'default',
  });
};
// Legacy clients without an explicit request workspace can still follow deep links.
export const setActiveWorkspaceForProject = async (userId: string, projectId: string): Promise<void> => {
  const wsId = await projectRepo.getWorkspaceId(projectId);
  if (!wsId) return;
  const ws = await workspaceRepo.getById(wsId);
  if (!ws) return;
  const current = await workspaceRepo.getCurrentWorkspaceId(userId);

  if (current === wsId) return;
  const membership = await workspaceRepo.getMembership(wsId, userId);
  if (membership) await workspaceRepo.setCurrentWorkspace(userId, wsId);
};
