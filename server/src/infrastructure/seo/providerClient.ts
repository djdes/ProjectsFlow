import { SeoError } from '../../domain/seo/Article.js';

export const origin = 'https://projectsflow.ru/';
export const sitemapUrl = origin + 'sitemap.xml';

export function matchesDomain(value: string) {
  return /^(?:https?:\/\/)?projectsflow\.ru\/?$/i.test(value);
}

export class ProviderClient {
  constructor(readonly env: NodeJS.ProcessEnv, private readonly request: typeof fetch) {}

  async json(url: string, init: RequestInit, empty = false, missingCode?: 'HOST_NOT_FOUND') {
    const response = await this.request(url, { ...init, signal: AbortSignal.timeout(15000), redirect: 'error' });
    if (!response.ok) {
      if (missingCode && response.status === 404) {
        const error = await response.json().catch(() => undefined) as {error_code?:unknown} | undefined;
        if (error?.error_code === missingCode) return undefined;
      } else {
        await response.body?.cancel();
      }
      throw new SeoError('provider', `Источник вернул HTTP ${response.status}. Проверьте доступ и лимиты.`);
    }
    const text = await response.text();
    if (empty && !text.trim()) return null;
    const data: unknown = JSON.parse(text);
    if (data && typeof data === 'object' && ('error' in data || ('errors' in data && Array.isArray(data.errors) && data.errors.length))) {
      throw new SeoError('provider', 'Источник отклонил запрос. Проверьте настройки проекта.');
    }
    return data;
  }
}

// Never return upstream bodies, request details, file paths or Zod errors to the admin client.
export function reportError(error: unknown) {
  return error instanceof SeoError ? error :
    new SeoError('provider', 'Не удалось прочитать отчёт. Проверьте доступность сервиса и формат ответа.');
}
