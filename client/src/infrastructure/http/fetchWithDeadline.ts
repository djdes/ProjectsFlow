/** `name` of the error below: its text depends on the interface language. */
export const DEADLINE_ERROR = 'DeadlineError';

/** Includes response-body consumption: fetch alone settles as soon as headers arrive. */
export async function fetchWithDeadline(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<{ response: Response; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return { response, text };
  } catch (error) {
    if (controller.signal.aborted) {
      const late = new Error('Сервер не ответил вовремя. Проверьте соединение и повторите попытку.', { cause: error });
      late.name = DEADLINE_ERROR;
      throw late;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
