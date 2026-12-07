// Порт ограничителя частоты (реализация — infrastructure/ratelimit/InMemoryRateLimiter).
// hit() засчитывает обращение по ключу и возвращает false, если лимит в окне исчерпан.
export interface RateLimiter {
  hit(key: string, limit: number, windowMs: number): boolean;
}
