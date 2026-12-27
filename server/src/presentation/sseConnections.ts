import type { Response } from 'express';

// Tracks active SSE responses so graceful shutdown can close them immediately
// rather than leaving HTTP connections hanging until proxy/client timeouts.
export class SseConnectionRegistry {
  private readonly active = new Set<Response>();

  track(res: Response): () => void {
    this.active.add(res);
    return () => {
      this.active.delete(res);
    };
  }

  closeAll(): void {
    for (const res of [...this.active]) {
      try {
        if (!res.writableEnded) res.end();
      } catch {
        /* connection already closed */
      }
    }
    this.active.clear();
  }

  get size(): number {
    return this.active.size;
  }
}

export const sseConnections = new SseConnectionRegistry();
