// HttpError — cross-layer тип ошибки HTTP. Живёт в lib, чтобы presentation
// мог type-check'ать ошибки от репозиториев без нарушения boundaries.

import { serverText } from '@/lib/i18n/runtime';

export type HttpErrorBody = {
  error: string;
  message?: string;
  details?: unknown;
  requestId?: string;
};

export class HttpError extends Error {
  public readonly body: HttpErrorBody;

  constructor(
    public readonly status: number,
    body: HttpErrorBody,
  ) {
    // Сервер отвечает по-русски; для других языков текст берём из словаря.
    const message = typeof body.message === 'string' ? serverText(body.message) : body.message;
    super(message ?? body.error ?? `HTTP ${status}`);
    this.body = message === body.message ? body : { ...body, message };
    this.name = 'HttpError';
  }
}
