import type { ContentTranslation } from '../../domain/translation/ContentTranslation.js';
import type { Locale } from '../../domain/user/locales.js';

export type SaveContentTranslationInput = {
  readonly contentHash: string;
  readonly targetLocale: Locale;
  readonly translatedText: string;
  readonly createdAt?: Date;
};

export interface ContentTranslationRepository {
  find(contentHash: string, targetLocale: Locale): Promise<ContentTranslation | null>;
  save(record: SaveContentTranslationInput): Promise<void>;
}
