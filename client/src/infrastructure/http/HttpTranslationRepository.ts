import type {
  TranslatePublicTaskContentInput,
  TranslateTaskContentInput,
  TranslationRepository,
  TranslationResult,
} from '@/application/translation/TranslationRepository';
import { httpClient, type HttpClient } from './httpClient';

type TranslationDto = {
  translatedText: string;
  targetLocale: string;
  cached: boolean;
};

export class HttpTranslationRepository implements TranslationRepository {
  constructor(private readonly client: HttpClient = httpClient) {}

  async translateTaskContent(input: TranslateTaskContentInput): Promise<TranslationResult> {
    const dto = await this.client.post<TranslationDto>(
      `/projects/${encodeURIComponent(input.projectId)}/tasks/${encodeURIComponent(input.taskId)}/translate`,
      {
        targetLocale: input.targetLocale,
        ...(input.commentId ? { commentId: input.commentId } : {}),
      },
    );
    return {
      translatedText: dto.translatedText,
      targetLocale: dto.targetLocale,
      cached: Boolean(dto.cached),
    };
  }

  async translatePublicTaskContent(
    input: TranslatePublicTaskContentInput,
  ): Promise<TranslationResult> {
    const dto = await this.client.post<TranslationDto>(
      `/public/boards/${encodeURIComponent(input.slug)}/tasks/${encodeURIComponent(input.taskId)}/translate`,
      {
        targetLocale: input.targetLocale,
        ...(input.commentId ? { commentId: input.commentId } : {}),
      },
    );
    return {
      translatedText: dto.translatedText,
      targetLocale: dto.targetLocale,
      cached: Boolean(dto.cached),
    };
  }
}
