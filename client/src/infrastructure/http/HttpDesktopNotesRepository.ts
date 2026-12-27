import type { DesktopNotesRepository } from '@/application/desktop-notes/DesktopNotesRepository';
import type { DesktopNote, DesktopNotesState } from '@/domain/desktop-notes/DesktopNote';
import { httpClient, type HttpClient } from './httpClient';

export class HttpDesktopNotesRepository implements DesktopNotesRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async list(): Promise<DesktopNotesState> {
    const dto = await this.client.get<{ notes: DesktopNote[]; appLastSeenAt: string | null }>('/desktop-notes');
    return { notes: dto.notes ?? [], appLastSeenAt: dto.appLastSeenAt ? new Date(dto.appLastSeenAt) : null };
  }

  async pin(taskId: string): Promise<DesktopNote> {
    const { note } = await this.client.put<{ note: DesktopNote }>(`/desktop-notes/${encodeURIComponent(taskId)}`);
    return note;
  }

  async unpin(taskId: string): Promise<void> {
    await this.client.delete<void>(`/desktop-notes/${encodeURIComponent(taskId)}`);
  }
}
