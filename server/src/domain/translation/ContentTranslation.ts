import { createHash } from 'node:crypto';
import type { Locale } from '../user/locales.js';

export const TRANSLATION_MIN_LENGTH = 1;
export const TRANSLATION_MAX_LENGTH = 50_000;

export type ContentTranslation = {
  readonly contentHash: string;
  readonly targetLocale: Locale;
  readonly translatedText: string;
  readonly createdAt: Date;
};

export type TranslateContentResult = {
  readonly translatedText: string;
  readonly targetLocale: Locale;
  readonly cached: boolean;
};

/** Normalize line endings and outer whitespace so equivalent text shares one cache entry. */
export function normalizeTranslatableContent(text: string): string {
  return text.replace(/\r\n?/g, '\n').trim();
}

/** Deterministic SHA-256 hex key for normalized translatable text. */
export function hashTranslatableContent(text: string): string {
  return createHash('sha256').update(normalizeTranslatableContent(text), 'utf8').digest('hex');
}

export class InvalidTranslationLocaleError extends Error {
  constructor(readonly locale: string) {
    super('Неподдерживаемый язык перевода');
    this.name = 'InvalidTranslationLocaleError';
  }
}

export class EmptyTranslatableContentError extends Error {
  constructor() {
    super('Нет текста для перевода');
    this.name = 'EmptyTranslatableContentError';
  }
}

export class TranslatableContentTooLongError extends Error {
  constructor(readonly maxLength: number = TRANSLATION_MAX_LENGTH) {
    super(`Текст слишком длинный для перевода (максимум ${maxLength} символов)`);
    this.name = 'TranslatableContentTooLongError';
  }
}

export class TranslationUnavailableError extends Error {
  constructor(message = 'Автоперевод временно недоступен: сервис ИИ не настроен.') {
    super(message);
    this.name = 'TranslationUnavailableError';
  }
}
