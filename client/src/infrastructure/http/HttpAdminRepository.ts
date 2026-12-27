import type {
  AdminProject,
  AdminRepository,
  PlatformStats,
  AdminPlanTerm,
  AdminUserListQuery,
  AdminUserOverview,
  AdminUserPage,
  AdminUserPatch,
  AdminUserDeletionPreview,
  AdminUserProjectDispatcher,
  AdminUserProjectFavorite,
  EmailTemplateMeta,
  EmailPreview,
  AdminSupportTicket,
} from '@/application/admin/AdminRepository';
import type { PlanId } from '@/domain/usage/Usage';
import { httpClient, type HttpClient } from './httpClient';

export class HttpAdminRepository implements AdminRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  getPlatformStats(): Promise<PlatformStats> {
    return this.client.get<PlatformStats>('/admin/stats');
  }

  async listProjects(): Promise<AdminProject[]> {
    const { projects } = await this.client.get<{ projects: AdminProject[] }>('/admin/projects');
    return projects;
  }

  listUsers(query: AdminUserListQuery): Promise<AdminUserPage> {
    const params = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
    return this.client.get<AdminUserPage>(`/admin/users?${params.toString()}`);
  }

  getUserOverview(id: string): Promise<AdminUserOverview> {
    return this.client.get<AdminUserOverview>(`/admin/users/${id}/overview`);
  }

  async signOutEverywhere(id: string): Promise<void> {
    await this.client.post<unknown>(`/admin/users/${id}/sign-out-all`, {});
  }

  sendPasswordReset(id: string): Promise<{ email: string }> {
    return this.client.post<{ email: string }>(`/admin/users/${id}/password-reset`, {});
  }

  bulkSetPlan(input: { userIds: readonly string[]; plan: 'prime' | 'vip'; term: AdminPlanTerm }): Promise<{ updated: number; missing: readonly string[] }> {
    return this.client.post<{ updated: number; missing: readonly string[] }>('/admin/users/bulk/plan', input);
  }

  async updateUser(id: string, patch: AdminUserPatch): Promise<void> {
    await this.client.patch<unknown>(`/admin/users/${id}`, patch);
  }

  getUserDeletionPreview(id: string): Promise<AdminUserDeletionPreview> {
    return this.client.get<AdminUserDeletionPreview>(`/admin/users/${id}/deletion-preview`);
  }

  async deleteUser(id: string): Promise<void> {
    await this.client.delete<unknown>(`/admin/users/${id}`);
  }

  async listUserProjectsWithDispatcher(userId: string): Promise<AdminUserProjectDispatcher[]> {
    const { projects } = await this.client.get<{ projects: AdminUserProjectDispatcher[] }>(
      `/admin/users/${userId}/projects-with-dispatcher`,
    );
    return projects;
  }

  async listUserProjectsWithFavorites(userId: string): Promise<AdminUserProjectFavorite[]> {
    const { projects } = await this.client.get<{ projects: AdminUserProjectFavorite[] }>(
      `/admin/users/${userId}/projects-with-favorites`,
    );
    return projects;
  }

  async setUserProjectFavorite(
    userId: string,
    projectId: string,
    favorite: boolean,
  ): Promise<void> {
    await this.client.put<unknown>(`/admin/users/${userId}/projects/${projectId}/favorite`, {
      favorite,
    });
  }

  async listEmailTemplates(): Promise<EmailTemplateMeta[]> {
    const { templates } = await this.client.get<{ templates: EmailTemplateMeta[] }>(
      '/admin/email/templates',
    );
    return templates;
  }

  async previewEmail(templateKey: string): Promise<EmailPreview> {
    return this.client.post<EmailPreview>('/admin/email/preview', { templateKey });
  }

  async sendTestEmail(templateKey: string, recipientEmail: string): Promise<void> {
    await this.client.post<unknown>('/admin/email/send', { templateKey, recipientEmail });
  }

  async listSupportTickets(): Promise<AdminSupportTicket[]> {
    const { tickets } = await this.client.get<{ tickets: AdminSupportTicket[] }>(
      '/admin/support-tickets',
    );
    return tickets;
  }

  async setSupportTicketStatus(id: string, status: 'open' | 'closed'): Promise<void> {
    await this.client.patch<unknown>(`/admin/support-tickets/${id}`, { status });
  }

  async setUserPlan(id: string, plan: PlanId, subscriptionExpiresAt?: string | null): Promise<void> {
    await this.client.patch<unknown>(`/admin/users/${id}/plan`, { plan, subscriptionExpiresAt });
  }
}
