import {
  EmptyTranslatableContentError,
  InvalidTranslationLocaleError,
  TRANSLATION_MAX_LENGTH,
  TRANSLATION_MIN_LENGTH,
  TranslatableContentTooLongError,
  TranslationUnavailableError,
  hashTranslatableContent,
  normalizeTranslatableContent,
  type TranslateContentResult,
} from '../../domain/translation/ContentTranslation.js';
import { LlmEmptyResponseError } from '../../domain/llm/errors.js';
import { isLocale, type Locale } from '../../domain/user/locales.js';
import type { GenerateLlmText } from '../llm/LlmTextGenerator.js';
import type { ContentTranslationRepository } from './ContentTranslationRepository.js';

const TRANSLATION_TIMEOUT_MS = 45_000;

const LOCALE_ENGLISH_NAMES: Readonly<Record<Locale, string>> = {
  ru: 'Russian',
  en: 'English',
  be: 'Belarusian',
  kk: 'Kazakh',
  ky: 'Kyrgyz',
  uz: 'Uzbek',
  tg: 'Tajik',
  tk: 'Turkmen',
  hy: 'Armenian',
  az: 'Azerbaijani',
  ka: 'Georgian',
  uk: 'Ukrainian',
  ro: 'Romanian',
  bg: 'Bulgarian',
  hr: 'Croatian',
  cs: 'Czech',
  da: 'Danish',
  nl: 'Dutch',
  et: 'Estonian',
  fi: 'Finnish',
  fr: 'French',
  de: 'German',
  el: 'Greek',
  hu: 'Hungarian',
  ga: 'Irish',
  it: 'Italian',
  lv: 'Latvian',
  lt: 'Lithuanian',
  mt: 'Maltese',
  pl: 'Polish',
  pt: 'Portuguese',
  sk: 'Slovak',
  sl: 'Slovenian',
  es: 'Spanish',
  sv: 'Swedish',
  nb: 'Norwegian Bokmal',
  is: 'Icelandic',
  sr: 'Serbian',
  bs: 'Bosnian',
  mk: 'Macedonian',
  sq: 'Albanian',
};

export function buildTranslationInstructions(targetLocale: Locale): string {
  const languageName = LOCALE_ENGLISH_NAMES[targetLocale];
  return [
    `You are a precise technical translator. Translate the user's text into ${languageName} (locale: ${targetLocale}).`,
    'Strict preservation rules:',
    '- Preserve all Markdown structure and syntax: headings, paragraphs, bullet/numbered lists, task checkboxes (- [ ] / - [x]), bold/italic/strikethrough, tables, blockquotes, links, and image tags.',
    '- Do NOT translate or modify fenced code blocks (```...```), inline code (`...`), URLs, file paths, @mentions, or HTML comments (<!-- ... -->).',
    '- If the text is already in the target language, return it unchanged.',
    '- Output ONLY the translated text without any preamble, explanation, or extra outer code fences.',
  ].join('\n');
}

export type TranslateContentInput = {
  readonly text: string;
  readonly targetLocale: string;
  readonly billedUserId: string | null;
};

type Deps = {
  readonly translations: ContentTranslationRepository;
  readonly llm: GenerateLlmText | null;
  readonly now?: () => Date;
  readonly log?: (message: string) => void;
};

export class TranslateContent {
  constructor(private readonly deps: Deps) {}

  async execute(input: TranslateContentInput): Promise<TranslateContentResult> {
    if (!isLocale(input.targetLocale)) {
      throw new InvalidTranslationLocaleError(String(input.targetLocale));
    }
    const targetLocale: Locale = input.targetLocale;

    const normalized = normalizeTranslatableContent(input.text);
    if (normalized.length < TRANSLATION_MIN_LENGTH) {
      throw new EmptyTranslatableContentError();
    }
    if (normalized.length > TRANSLATION_MAX_LENGTH) {
      throw new TranslatableContentTooLongError(TRANSLATION_MAX_LENGTH);
    }

    const contentHash = hashTranslatableContent(normalized);
    const cached = await this.deps.translations.find(contentHash, targetLocale);
    if (cached) {
      return {
        translatedText: cached.translatedText,
        targetLocale,
        cached: true,
      };
    }

    if (!this.deps.llm) {
      throw new TranslationUnavailableError();
    }

    const generated = await this.deps.llm.generate({
      billedUserId: input.billedUserId,
      tier: 'fast',
      instructions: buildTranslationInstructions(targetLocale),
      input: normalized,
      reasoningEffort: 'low',
      timeoutMs: TRANSLATION_TIMEOUT_MS,
    });

    const translatedText = generated.text.trim();
    if (!translatedText) {
      throw new LlmEmptyResponseError();
    }

    try {
      await this.deps.translations.save({
        contentHash,
        targetLocale,
        translatedText,
        createdAt: this.deps.now ? this.deps.now() : new Date(),
      });
    } catch (error) {
      // Cache write failures should not fail an already completed translation.
      this.deps.log?.(
        `[translation] не удалось сохранить перевод (${contentHash.slice(0, 8)}/${targetLocale}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    return {
      translatedText,
      targetLocale,
      cached: false,
    };
  }
}
