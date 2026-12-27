import type { InviteCandidate, InviteNeighborStatus } from '@/domain/workspace/InviteCandidate';
import type {
  TelegramGroupLinkPurpose,
  TelegramGroupMembers,
  TelegramWorkGroup,
  TelegramWorkGroupMode,
  TelegramWorkGroups,
} from '@/domain/workspace/TelegramWorkGroup';
import type {
  Workspace,
  WorkspaceCommitSyncMode,
  WorkspaceKind,
  WorkspaceMember,
  WorkspaceRole,
} from '@/domain/workspace/Workspace';
import type { WorkspaceInvite, WorkspaceInviteRole } from '@/domain/workspace/WorkspaceInvite';
import type {
  CreateWorkspaceInput,
  CreateWorkspaceInviteInput,
  UpdateWorkspaceInput,
  WorkspaceRepository,
} from '@/application/workspace/WorkspaceRepository';
import type {
  SaveWorkspaceAssigneeDigestInput,
  WorkspaceAssigneeDigestGroup,
  WorkspaceAssigneeDigestMember,
  WorkspaceAssigneeDigestSendResult,
  WorkspaceAssigneeDigestSettings,
} from '@/domain/workspace/WorkspaceAssigneeDigest';
import { httpClient, setRequestWorkspace, type HttpClient } from './httpClient';
import type { WorkspaceProjectAccess } from '@/domain/workspace/WorkspaceProjectAccess';

type WorkspaceDto = {
  id: string;
  name: string;
  icon: string | null;
  kind?: WorkspaceKind;
  requireTaskApproval?: boolean;
  workerEnabled?: boolean;
  commitSyncMode?: WorkspaceCommitSyncMode;
  ownerUserId: string;
  // Сервер старой версии мог отдавать 'member' — нормализуем через normalizeRole.
  role?: string;
  projectCount?: number;
  memberCount?: number;
  isCurrent?: boolean;
  createdAt: string;
};

type MemberDto = {
  userId: string;
  role?: string;
  displayName: string | null;
  email: string | null;
  avatarUrl: string | null;
};

type ProjectDto = { id: string; name: string; icon: string | null };

function normalizeTelegramGroup(group: Partial<TelegramWorkGroup> & Pick<TelegramWorkGroup, 'chatId'>): TelegramWorkGroup {
  return {
    chatId: group.chatId,
    title: group.title ?? null,
    createdAt: group.createdAt ?? '',
    status: group.status ?? 'active',
    mode: group.mode ?? 'standard',
    projectIds: group.projectIds ?? [],
    transferRequest: group.transferRequest ?? null,
  };
}

// Старый бэк отдавал 'member' — маппим в 'editor' (миграция БД переводит роли так же).
function normalizeRole(role: string | undefined): WorkspaceRole {
  if (role === 'owner' || role === 'lead' || role === 'editor' || role === 'viewer') return role;
  return 'editor';
}

type WorkspaceInviteDto = {
  excludedProjectIds?: readonly string[];
  delivery?: WorkspaceInvite['delivery'];
  deliveryNextAttemptAt?: string | null;
  lastSentAt?: string | null;
  reused?: boolean;
  id: string;
  workspaceId: string;
  role: WorkspaceInviteRole;
  email: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedByUserId: string | null;
  createdByUserId: string;
  createdAt: string;
  token?: string;
  url?: string;
};

function inviteFromDto(dto: WorkspaceInviteDto): WorkspaceInvite {
  return {
    ...dto,
    expiresAt: new Date(dto.expiresAt),
    acceptedAt: dto.acceptedAt ? new Date(dto.acceptedAt) : null,
    createdAt: new Date(dto.createdAt),
    deliveryNextAttemptAt: dto.deliveryNextAttemptAt ? new Date(dto.deliveryNextAttemptAt) : null,
    lastSentAt: dto.lastSentAt ? new Date(dto.lastSentAt) : null,
  };
}

function fromDto(dto: WorkspaceDto): Workspace {
  return {
    id: dto.id,
    name: dto.name,
    icon: dto.icon ?? null,
    // Старый бэк без kind → считаем командным (дефолт явно помечается миграцией db/079).
    kind: dto.kind ?? 'team',
    // Поле отсутствует только у бэка без db/150. Фолбэк — включено: это дефолт продукта,
    // и показывать выключенный тумблер там, где сервер уже требует приёмку, хуже.
    requireTaskApproval: dto.requireTaskApproval ?? true,
    // Старый сервер без флага — считаем воркера включённым: это прежнее поведение.
    workerEnabled: dto.workerEnabled ?? true,
    // Старый сервер без db/155 — 'propose': это историческое поведение сверки.
    commitSyncMode: dto.commitSyncMode ?? 'propose',
    ownerUserId: dto.ownerUserId,
    role: normalizeRole(dto.role),
    projectCount: dto.projectCount ?? 0,
    memberCount: dto.memberCount ?? 0,
    isCurrent: dto.isCurrent ?? false,
    createdAt: new Date(dto.createdAt),
  };
}

function memberFromDto(dto: MemberDto): WorkspaceMember {
  return {
    userId: dto.userId,
    role: normalizeRole(dto.role),
    displayName: dto.displayName ?? null,
    email: dto.email ?? null,
    avatarUrl: dto.avatarUrl ?? null,
  };
}

export class HttpWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  setRequestWorkspace(workspaceId: string | null): void { setRequestWorkspace(workspaceId); }
  getProjectAccess(workspaceId: string): Promise<WorkspaceProjectAccess> {
    return this.client.get(`/workspaces/${workspaceId}/project-access`);
  }

  async setProjectAccess(workspaceId: string, projectId: string, userId: string, visible: boolean): Promise<void> {
    await this.client.put(`/workspaces/${workspaceId}/project-access/${projectId}/${userId}`, { visible });
  }
  async list(): Promise<Workspace[]> {
    const { workspaces } = await this.client.get<{ workspaces: WorkspaceDto[] }>('/workspaces', { swr: true });
    return workspaces.map(fromDto);
  }

  async create(input: CreateWorkspaceInput): Promise<Workspace> {
    const { workspace } = await this.client.post<{ workspace: WorkspaceDto }>('/workspaces', {
      name: input.name,
      icon: input.icon,
    });
    return fromDto(workspace);
  }

  async rename(id: string, patch: UpdateWorkspaceInput): Promise<Workspace> {
    const { workspace } = await this.client.patch<{ workspace: WorkspaceDto }>(
      `/workspaces/${id}`,
      patch,
    );
    return fromDto(workspace);
  }

  async setWorkerEnabled(
    id: string,
    enabled: boolean,
  ): Promise<{ workspace: Workspace; movedTaskCount: number }> {
    const { workspace, movedTaskCount } = await this.client.patch<{
      workspace: WorkspaceDto;
      movedTaskCount?: number;
    }>(`/workspaces/${id}`, { workerEnabled: enabled });
    return { workspace: fromDto(workspace), movedTaskCount: movedTaskCount ?? 0 };
  }

  async setCommitSyncMode(id: string, mode: WorkspaceCommitSyncMode): Promise<Workspace> {
    const { workspace } = await this.client.patch<{ workspace: WorkspaceDto }>(
      `/workspaces/${id}`,
      { commitSyncMode: mode },
    );
    return fromDto(workspace);
  }

  async switchCurrent(id: string): Promise<void> {
    await this.client.put<void>('/workspaces/current', { workspaceId: id });
  }

  async remove(id: string): Promise<void> {
    await this.client.delete<void>(`/workspaces/${id}`);
  }

  async listMembers(id: string): Promise<WorkspaceMember[]> {
    const { members } = await this.client.get<{ members: MemberDto[] }>(`/workspaces/${id}/members`);
    return members.map(memberFromDto);
  }

  async changeMemberRole(id: string, userId: string, role: WorkspaceRole): Promise<void> {
    await this.client.patch<void>(`/workspaces/${id}/members/${userId}`, { role });
  }

  async removeMember(id: string, userId: string): Promise<void> {
    await this.client.delete<void>(`/workspaces/${id}/members/${userId}`);
  }

  async listInvites(workspaceId: string): Promise<WorkspaceInvite[]> {
    const { invites } = await this.client.get<{ invites: WorkspaceInviteDto[] }>(
      `/workspaces/${workspaceId}/invites`,
    );
    return invites.map(inviteFromDto);
  }

  async resendInvite(workspaceId: string, inviteId: string): Promise<WorkspaceInvite> {
    const { invite } = await this.client.post<{ invite: WorkspaceInviteDto }>(`/workspaces/${workspaceId}/invites/${inviteId}/resend`, {});
    return inviteFromDto(invite);
  }

  async getInviteLink(workspaceId: string, inviteId: string): Promise<string> {
    const { url } = await this.client.get<{ url: string }>(`/workspaces/${workspaceId}/invites/${inviteId}/link`);
    return url;
  }

  async createInvite(
    workspaceId: string,
    input: CreateWorkspaceInviteInput,
  ): Promise<WorkspaceInvite> {
    const { invite } = await this.client.post<{ invite: WorkspaceInviteDto }>(
      `/workspaces/${workspaceId}/invites`,
      input,
    );
    return inviteFromDto(invite);
  }

  async listInviteCandidates(workspaceId: string): Promise<InviteCandidate[]> {
    const { candidates } = await this.client.get<{ candidates: InviteCandidate[] }>(
      `/workspaces/${workspaceId}/invite-candidates`,
    );
    return candidates;
  }

  async inviteNeighbors(
    workspaceId: string,
    userIds: readonly string[],
    role: WorkspaceInviteRole,
  ): Promise<Array<{ userId: string; status: InviteNeighborStatus }>> {
    const { results } = await this.client.post<{
      results: Array<{ userId: string; status: InviteNeighborStatus }>;
    }>(`/workspaces/${workspaceId}/invites/neighbors`, { userIds, role });
    return results;
  }

  async deleteInvite(workspaceId: string, inviteId: string): Promise<void> {
    await this.client.delete<void>(`/workspaces/${workspaceId}/invites/${inviteId}`);
  }

  async listTelegramGroups(id: string): Promise<TelegramWorkGroups> {
    const res = await this.client.get<{
      groups: TelegramWorkGroup[];
      mainGroup?: { chatId: number; title: string | null } | null;
      botUsername?: string | null;
    }>(`/workspaces/${id}/telegram-groups`);
    return {
      // Старый сервер мог не прислать статус/проекты — это рабочие группы без ограничения.
      groups: res.groups.map(normalizeTelegramGroup),
      mainGroup: res.mainGroup ?? null,
      botUsername: res.botUsername ?? null,
    };
  }

  async createTelegramGroupLink(
    id: string,
    purpose: TelegramGroupLinkPurpose,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.client.post(`/workspaces/${id}/telegram-groups/link`, { purpose });
  }

  async addTelegramGroup(id: string, chatId: number): Promise<TelegramWorkGroup> {
    const { group } = await this.client.post<{ group: TelegramWorkGroup }>(
      `/workspaces/${id}/telegram-groups`,
      { chatId },
    );
    return normalizeTelegramGroup(group);
  }

  async removeTelegramGroup(id: string, chatId: number): Promise<void> {
    await this.client.delete<void>(`/workspaces/${id}/telegram-groups/${chatId}`);
  }

  async confirmTelegramGroup(id: string, chatId: number): Promise<TelegramWorkGroup> {
    const { group } = await this.client.post<{ group: TelegramWorkGroup }>(
      `/workspaces/${id}/telegram-groups/${chatId}/confirm`,
      {},
    );
    return normalizeTelegramGroup(group);
  }

  async getTelegramGroupMembers(id: string, chatId: number): Promise<TelegramGroupMembers> {
    const res = await this.client.get<Partial<TelegramGroupMembers>>(
      `/workspaces/${id}/telegram-groups/${chatId}/members`,
    );
    return {
      telegramCount: res.telegramCount ?? 0,
      linked: res.linked ?? [],
      botIsAdmin: res.botIsAdmin ?? null,
    };
  }

  async decideTelegramGroupTransfer(id: string, chatId: number, decision: 'approve' | 'reject'): Promise<void> {
    await this.client.post<void>(`/workspaces/${id}/telegram-groups/${chatId}/transfer/${decision}`, {});
  }

  async setTelegramGroupProjects(
    id: string,
    chatId: number,
    projectIds: readonly string[],
  ): Promise<TelegramWorkGroup> {
    const { group } = await this.client.put<{ group: TelegramWorkGroup }>(
      `/workspaces/${id}/telegram-groups/${chatId}/projects`,
      { projectIds },
    );
    return normalizeTelegramGroup(group);
  }

  async setTelegramGroupMode(
    id: string,
    chatId: number,
    mode: TelegramWorkGroupMode,
  ): Promise<TelegramWorkGroup> {
    const { group } = await this.client.put<{ group: TelegramWorkGroup }>(
      `/workspaces/${id}/telegram-groups/${chatId}/mode`,
      { mode },
    );
    return normalizeTelegramGroup(group);
  }

  async listProjects(id: string): Promise<ProjectDto[]> {
    const { projects } = await this.client.get<{ projects: ProjectDto[] }>(`/workspaces/${id}/projects`);
    return projects;
  }

  async moveProject(
    workspaceId: string,
    projectId: string,
    targetWorkspaceId: string,
  ): Promise<void> {
    await this.client.post<void>(`/workspaces/${workspaceId}/projects/${projectId}/move`, {
      targetWorkspaceId,
    });
  }

  async getAssigneeDigest(id: string): Promise<{
    settings: WorkspaceAssigneeDigestSettings;
    members: WorkspaceAssigneeDigestMember[];
  }> {
    return this.client.get(`/workspaces/${id}/assignee-digest`);
  }

  async saveAssigneeDigest(
    id: string,
    input: SaveWorkspaceAssigneeDigestInput,
  ): Promise<WorkspaceAssigneeDigestSettings> {
    const { settings } = await this.client.put<{ settings: WorkspaceAssigneeDigestSettings }>(
      `/workspaces/${id}/assignee-digest`,
      input,
    );
    return settings;
  }

  async sendAssigneeDigestNow(id: string): Promise<WorkspaceAssigneeDigestSendResult> {
    return this.client.post(`/workspaces/${id}/assignee-digest/send-now`, {});
  }

  async listAssigneeDigestGroups(id: string): Promise<WorkspaceAssigneeDigestGroup[]> {
    const { groups } = await this.client.get<{ groups: WorkspaceAssigneeDigestGroup[] }>(
      `/workspaces/${id}/assignee-digest/groups`,
    );
    return groups;
  }

  async resolveAssigneeDigestGroup(
    id: string,
    chatId: number,
  ): Promise<{ title: string | null }> {
    return this.client.post(`/workspaces/${id}/assignee-digest/group/resolve`, { chatId });
  }

  async applyCommitSyncToAll(
    id: string,
    input: {
      hour: number;
      minute: number;
      daysOfWeek: readonly number[];
      action: 'propose' | 'auto';
    },
  ): Promise<{ affected: number }> {
    return this.client.post(`/workspaces/${id}/commit-sync/apply-all`, input);
  }

  async listKanbanColumns(id: string): Promise<Array<{ label: string; projectCount: number }>> {
    const { columns } = await this.client.get<{
      columns?: Array<{ label: string; projectCount: number }>;
    }>(`/workspaces/${id}/kanban-columns`);
    return columns ?? [];
  }

  async createKanbanColumnEverywhere(
    id: string,
    label: string,
  ): Promise<{
    affected: number;
    skipped: ReadonlyArray<{ projectId: string; name: string; reason: string }>;
  }> {
    const res = await this.client.post<{
      affected?: number;
      skipped?: Array<{ projectId: string; name: string; reason: string }>;
    }>(`/workspaces/${id}/kanban-columns`, { label });
    return { affected: res.affected ?? 0, skipped: res.skipped ?? [] };
  }

  async deleteKanbanColumnEverywhere(
    id: string,
    label: string,
  ): Promise<{ affected: number; movedTasks: number }> {
    const res = await this.client.post<{ affected?: number; movedTasks?: number }>(
      `/workspaces/${id}/kanban-columns/delete-all`,
      { label },
    );
    return { affected: res.affected ?? 0, movedTasks: res.movedTasks ?? 0 };
  }

  async listCommitSyncProjects(
    id: string,
  ): Promise<Array<{ id: string; name: string; icon: string | null; commitSyncEnabled: boolean }>> {
    const { projects } = await this.client.get<{
      projects: Array<{ id: string; name: string; icon: string | null; commitSyncEnabled: boolean }>;
    }>(`/workspaces/${id}/commit-sync/projects`);
    return projects;
  }

  async setCommitSyncProjects(
    id: string,
    enabledProjectIds: readonly string[],
  ): Promise<{ affected: number }> {
    return this.client.put(`/workspaces/${id}/commit-sync/projects`, {
      enabledProjectIds: [...enabledProjectIds],
    });
  }
}
