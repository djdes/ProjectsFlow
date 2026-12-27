import type {
  InviteAcceptResult,
  InvitePreview,
  InviteRole,
  InviteTelegramStep,
} from '@/domain/invite/InvitePreview';
import type { InviteRepository } from '@/application/project/InviteRepository';
import { httpClient, type HttpClient } from './httpClient';

// Сервер отдаёт kind/targetName (dual-token: workspace-инвайт или legacy project-инвайт) +
// legacy-алиас projectName=targetName для обратной совместимости — используем kind/targetName.
type PreviewDto = {
  kind?: 'workspace' | 'project';
  targetName?: string;
  projectName?: string | null;
  role: InviteRole;
  inviterDisplayName: string | null;
  inviteEmail: string | null;
  authMode?: 'login' | 'register';
  expiresAt: string;
};

export class HttpInviteRepository implements InviteRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async getPreview(token: string): Promise<InvitePreview> {
    const { preview } = await this.client.get<{ preview: PreviewDto }>(`/invites/${token}`);
    return {
      kind: preview.kind ?? 'project',
      targetName: preview.targetName ?? preview.projectName ?? '',
      role: preview.role,
      inviterDisplayName: preview.inviterDisplayName,
      inviteEmail: preview.inviteEmail,
      authMode: preview.authMode,
      expiresAt: new Date(preview.expiresAt),
    };
  }

  async accept(token: string): Promise<InviteAcceptResult> {
    const res = await this.client.post<{
      workspaceId?: string | null;
      projectId?: string | null;
      telegram?: InviteTelegramStep;
    }>(`/invites/${token}/accept`);
    return {
      workspaceId: res.workspaceId ?? null,
      projectId: res.projectId ?? null,
      telegram: res.telegram ?? null,
    };
  }
}
