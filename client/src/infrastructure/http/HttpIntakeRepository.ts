import { httpClient, type HttpClient } from './httpClient';
import { HttpError, type HttpErrorBody } from '@/lib/HttpError';
import type {
  CreateIntakeFormInput,
  IntakeRepository,
  SubmitIntakeFormInput,
  UpdateIntakeFormInput,
} from '@/application/intake/IntakeRepository';
import type {
  IntakeForm,
  IntakeSubmissionResult,
  PublicIntakeForm,
  TrackedIntakeSubmission,
} from '@/domain/intake/IntakeForm';

async function parsePublicResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      if (!res.ok) throw new HttpError(res.status, { error: 'non_json_response' });
      data = null;
    }
  }
  if (!res.ok) {
    const body = (data as HttpErrorBody | null) ?? { error: 'unknown_error' };
    throw new HttpError(res.status, body);
  }
  return data as T;
}

export class HttpIntakeRepository implements IntakeRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async listForms(projectId: string): Promise<IntakeForm[]> {
    const res = await this.client.get<{ forms?: IntakeForm[] }>(
      `/projects/${encodeURIComponent(projectId)}/intake-forms`,
    );
    return Array.isArray(res?.forms) ? res.forms : [];
  }

  async createForm(projectId: string, input: CreateIntakeFormInput): Promise<IntakeForm> {
    const res = await this.client.post<{ form: IntakeForm }>(
      `/projects/${encodeURIComponent(projectId)}/intake-forms`,
      input,
    );
    return res.form;
  }

  async updateForm(
    projectId: string,
    formId: string,
    patch: UpdateIntakeFormInput,
  ): Promise<IntakeForm> {
    const res = await this.client.patch<{ form: IntakeForm }>(
      `/projects/${encodeURIComponent(projectId)}/intake-forms/${encodeURIComponent(formId)}`,
      patch,
    );
    return res.form;
  }

  async deleteForm(projectId: string, formId: string): Promise<void> {
    await this.client.delete(
      `/projects/${encodeURIComponent(projectId)}/intake-forms/${encodeURIComponent(formId)}`,
    );
  }

  async getPublicForm(slug: string): Promise<PublicIntakeForm | null> {
    const res = await fetch(`/api/public/intake/${encodeURIComponent(slug)}`, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) return null;
    const body = await parsePublicResponse<{ form: PublicIntakeForm }>(res);
    return body.form;
  }

  async submitPublicForm(
    slug: string,
    input: SubmitIntakeFormInput,
  ): Promise<IntakeSubmissionResult> {
    const url = `/api/public/intake/${encodeURIComponent(slug)}/submit`;
    const screenshots = input.screenshots ?? [];

    if (screenshots.length > 0) {
      const formData = new FormData();
      formData.append('title', input.title);
      formData.append('details', input.details);
      if (input.submitterName) formData.append('submitterName', input.submitterName);
      if (input.submitterEmail) formData.append('submitterEmail', input.submitterEmail);
      if (input.pageUrl) formData.append('pageUrl', input.pageUrl);
      if (input.honeypot) formData.append('website', input.honeypot);
      if (input.extraFields && input.extraFields.length > 0) {
        formData.append('extraFields', JSON.stringify(input.extraFields));
      }
      for (const file of screenshots) {
        formData.append('screenshots', file, file.name);
      }
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        body: formData,
      });
      return parsePublicResponse<IntakeSubmissionResult>(res);
    }

    const res = await fetch(url, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: input.title,
        details: input.details,
        submitterName: input.submitterName || null,
        submitterEmail: input.submitterEmail || null,
        extraFields: input.extraFields,
        pageUrl: input.pageUrl || null,
        website: input.honeypot || '',
      }),
    });
    return parsePublicResponse<IntakeSubmissionResult>(res);
  }

  async trackSubmission(slug: string, token: string): Promise<TrackedIntakeSubmission | null> {
    const res = await fetch(
      `/api/public/intake/${encodeURIComponent(slug)}/track/${encodeURIComponent(token)}`,
      {
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      },
    );
    if (res.status === 404) return null;
    const body = await parsePublicResponse<{ submission: TrackedIntakeSubmission }>(res);
    return body.submission;
  }
}
