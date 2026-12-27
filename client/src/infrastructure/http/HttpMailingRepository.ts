import type { MailingRepository } from '@/application/mailing/MailingRepository';
import type {
  MailingAudience,
  MailingCampaign,
  MailingContent,
  MailingPreview,
  MailingReach,
  MailingRecipientProblem,
  MailingStarter,
  MailingTemplate,
  MailingTemplateDraft,
  MailingWorkspaceOption,
} from '@/domain/mailing/Mailing';
import { httpClient, type HttpClient } from './httpClient';

const BASE = '/admin/mailings';

export class HttpMailingRepository implements MailingRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  listTemplates(): Promise<{ templates: MailingTemplate[]; starters: MailingStarter[] }> {
    return this.client.get<{ templates: MailingTemplate[]; starters: MailingStarter[] }>(`${BASE}/templates`);
  }

  async createTemplate(draft: MailingTemplateDraft): Promise<MailingTemplate> {
    return (await this.client.post<{ template: MailingTemplate }>(`${BASE}/templates`, draft)).template;
  }

  async updateTemplate(id: string, draft: MailingTemplateDraft): Promise<MailingTemplate> {
    return (await this.client.put<{ template: MailingTemplate }>(`${BASE}/templates/${encodeURIComponent(id)}`, draft)).template;
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.client.delete<unknown>(`${BASE}/templates/${encodeURIComponent(id)}`);
  }

  preview(content: MailingContent): Promise<MailingPreview> {
    return this.client.post<MailingPreview>(`${BASE}/preview`, content);
  }

  sendTest(content: MailingContent): Promise<{ to: string }> {
    return this.client.post<{ to: string }>(`${BASE}/test`, content);
  }

  async listWorkspaces(): Promise<MailingWorkspaceOption[]> {
    return (await this.client.get<{ workspaces: MailingWorkspaceOption[] }>(`${BASE}/audience/workspaces`)).workspaces;
  }

  async reach(audience: MailingAudience): Promise<MailingReach> {
    return (await this.client.post<{ reach: MailingReach }>(`${BASE}/reach`, { audience })).reach;
  }

  async listCampaigns(): Promise<MailingCampaign[]> {
    return (await this.client.get<{ campaigns: MailingCampaign[] }>(`${BASE}/campaigns`)).campaigns;
  }

  getCampaign(id: string): Promise<{ campaign: MailingCampaign; problems: MailingRecipientProblem[] }> {
    return this.client.get<{ campaign: MailingCampaign; problems: MailingRecipientProblem[] }>(`${BASE}/campaigns/${encodeURIComponent(id)}`);
  }

  async launch(input: { requestId: string; templateId: string; audience: MailingAudience; expectedReach: number }): Promise<MailingCampaign> {
    return (await this.client.post<{ campaign: MailingCampaign }>(`${BASE}/campaigns`, input)).campaign;
  }

  async cancel(id: string): Promise<MailingCampaign> {
    return (await this.client.post<{ campaign: MailingCampaign }>(`${BASE}/campaigns/${encodeURIComponent(id)}/cancel`)).campaign;
  }
}
