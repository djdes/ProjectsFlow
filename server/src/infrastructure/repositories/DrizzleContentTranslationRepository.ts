import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/index.js';
import { contentTranslations } from '../db/schema.js';
import type {
  ContentTranslationRepository,
  SaveContentTranslationInput,
} from '../../application/translation/ContentTranslationRepository.js';
import type { ContentTranslation } from '../../domain/translation/ContentTranslation.js';
import type { Locale } from '../../domain/user/locales.js';

export class DrizzleContentTranslationRepository implements ContentTranslationRepository {
  constructor(private readonly db: Database) {}

  async find(contentHash: string, targetLocale: Locale): Promise<ContentTranslation | null> {
    const rows = await this.db
      .select()
      .from(contentTranslations)
      .where(
        and(
          eq(contentTranslations.contentHash, contentHash),
          eq(contentTranslations.targetLocale, targetLocale),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      contentHash: row.contentHash,
      targetLocale: row.targetLocale as Locale,
      translatedText: row.translatedText,
      createdAt: row.createdAt,
    };
  }

  async save(record: SaveContentTranslationInput): Promise<void> {
    await this.db
      .insert(contentTranslations)
      .values({
        contentHash: record.contentHash,
        targetLocale: record.targetLocale,
        translatedText: record.translatedText,
        ...(record.createdAt ? { createdAt: record.createdAt } : {}),
      })
      .onDuplicateKeyUpdate({
        set: {
          translatedText: record.translatedText,
        },
      });
  }
}
