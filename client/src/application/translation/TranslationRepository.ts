export type TranslationResult = {
  readonly translatedText: string;
  readonly targetLocale: string;
  readonly cached: boolean;
};

export type TranslateTaskContentInput = {
  readonly projectId: string;
  readonly taskId: string;
  readonly targetLocale: string;
  readonly commentId?: string;
};

export type TranslatePublicTaskContentInput = {
  readonly slug: string;
  readonly taskId: string;
  readonly targetLocale: string;
  readonly commentId?: string;
};

export interface TranslationRepository {
  translateTaskContent(input: TranslateTaskContentInput): Promise<TranslationResult>;
  translatePublicTaskContent(input: TranslatePublicTaskContentInput): Promise<TranslationResult>;
}
