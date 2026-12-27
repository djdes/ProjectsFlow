import type { ImageGenerationRepository } from '@/application/image-generation/ImageGenerationRepository';
import type { ImageGeneration } from '@/domain/image-generation/ImageGeneration';
import { httpClient, type HttpClient } from './httpClient';
export class HttpImageGenerationRepository implements ImageGenerationRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async list(conversationId?: string): Promise<ImageGeneration[]> { return (await this.client.get<{items:ImageGeneration[]}>('/ai/image-jobs' + (conversationId ? `?conversationId=${encodeURIComponent(conversationId)}` : ''))).items; }
  create(prompt: string, conversationId?: string): Promise<ImageGeneration> { return this.client.post('/ai/image-jobs', {prompt, ...(conversationId ? {conversationId} : {})}); }
}
