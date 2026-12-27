import type {
  ApplyIdeaPlanRequest,
  IdeaPlannerRepository,
  PlanIdeaRequest,
  VoiceTranscriptionStatus,
} from '@/application/ai-planner/IdeaPlannerRepository';
import type { ApplyIdeaPlanResult, IdeaPlanResult } from '@/domain/ai-planner/IdeaPlan';
import { HttpError, type HttpErrorBody } from '@/lib/HttpError';
import { httpClient, type HttpClient } from './httpClient';

export class HttpIdeaPlannerRepository implements IdeaPlannerRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  planIdea(projectId: string, input: PlanIdeaRequest): Promise<IdeaPlanResult> {
    return this.client.post<IdeaPlanResult>(
      `/projects/${encodeURIComponent(projectId)}/ai/plan-idea`,
      input,
    );
  }

  applyPlan(projectId: string, input: ApplyIdeaPlanRequest): Promise<ApplyIdeaPlanResult> {
    return this.client.post<ApplyIdeaPlanResult>(
      `/projects/${encodeURIComponent(projectId)}/ai/plan-idea/apply`,
      input,
    );
  }

  async getVoiceStatus(): Promise<VoiceTranscriptionStatus> {
    try {
      const data = await this.client.get<{ readonly enabled?: boolean }>('/ai/transcribe');
      return { enabled: data?.enabled === true };
    } catch {
      return { enabled: false };
    }
  }

  async transcribeVoice(audio: Blob, filename: string): Promise<string> {
    const formData = new FormData();
    formData.append('audio', audio, filename);

    const response = await fetch('/api/ai/transcribe', {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });

    const text = await response.text();
    let data: { readonly text?: string } & HttpErrorBody = { error: 'unknown_error' };
    if (text) {
      try {
        data = JSON.parse(text) as typeof data;
      } catch {
        if (!response.ok) {
          throw new HttpError(response.status, { error: 'non_json_response' });
        }
      }
    }

    if (!response.ok) {
      throw new HttpError(response.status, data);
    }

    return typeof data.text === 'string' ? data.text.trim() : '';
  }
}
