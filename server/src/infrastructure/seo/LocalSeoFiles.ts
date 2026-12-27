import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { SeoFiles } from '../../application/seo/ports.js';
import type { Audit } from '../../domain/seo/Reports.js';
import { SeoError } from '../../domain/seo/Article.js';

export class LocalSeoFiles implements SeoFiles {
  constructor(private readonly dist: string, private readonly cache: string) {}

  async audit(): Promise<Audit> {
    try { return JSON.parse(await readFile(resolve(this.dist, '.seo-audit.json'), 'utf8')) as Audit; }
    catch { throw new SeoError('unavailable', 'Нет отчёта. Соберите публичный сайт.'); }
  }

  // Only called after checking publication status. The cache is outside the static root.
  async html(key: string, render: () => string): Promise<string> {
    const file = resolve(this.cache, createHash('sha256').update(key).digest('hex') + '.html');
    try { return await readFile(file, 'utf8'); } catch { /* cache miss */ }
    const body = render();
    const tmp = file + '.' + randomUUID();
    try {
      await mkdir(this.cache, { recursive: true });
      await writeFile(tmp, body, { mode: 0o600 });
      await rename(tmp, file);
    } catch { await unlink(tmp).catch(() => undefined); }
    return body;
  }
}
