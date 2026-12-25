import { appendFile, mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { SecurityEvent, SecurityLog } from '../../application/security/SecurityLog.js';

const FILE = /^security-(\d{4}-\d{2}-\d{2})\.jsonl$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// One file per day; files older than `keepDays` are removed.
export class FileSecurityLog implements SecurityLog {
  private prunedDay = '';
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly dir: string,
    private readonly keepDays = 30,
    private readonly now: () => Date = () => new Date(),
  ) {}

  record(event: SecurityEvent): void {
    this.queue = this.queue
      .then(() => this.write(event))
      .catch((error) => console.error('[security-log] write failed:', (error as Error).message));
  }

  // Resolves when everything recorded so far is on disk.
  flush(): Promise<void> {
    return this.queue;
  }

  async prune(): Promise<void> {
    const limit = new Date(this.now().getTime() - this.keepDays * DAY_MS).toISOString().slice(0, 10);
    for (const name of await readdir(this.dir).catch(() => [])) {
      const day = FILE.exec(name)?.[1];
      if (day && day <= limit) await rm(join(this.dir, name), { force: true });
    }
  }

  private async write(event: SecurityEvent): Promise<void> {
    const at = this.now();
    const day = at.toISOString().slice(0, 10);
    await mkdir(this.dir, { recursive: true });
    if (day !== this.prunedDay) {
      this.prunedDay = day;
      await this.prune();
    }
    await appendFile(join(this.dir, `security-${day}.jsonl`), `${JSON.stringify({ at: at.toISOString(), ...event })}\n`, 'utf8');
  }
}
