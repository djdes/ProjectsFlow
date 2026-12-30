import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { IndexGateway, IndexState } from '../../application/seo/IndexNotice.js';
import confirmedSnapshot from './indexnow-2026-12-29.json' with { type: 'json' };
import { SeoError } from '../../domain/seo/Article.js';

const host = 'projectsflow.ru';
const schema = z.object({
  paths: z.record(z.string().regex(/^[a-f0-9]{64}$/)), at: z.number(), status: z.union([z.literal(200),z.literal(202)]),
});

export class IndexNowGateway implements IndexGateway {
  // The latest out-of-band submission is included in the release, without a provider key.
  static production(proof: string, dir: string) {
    return new IndexNowGateway(proof, dir, fetch, schema.parse(confirmedSnapshot));
  }

  private readonly file: string;
  constructor(readonly proof: string, private readonly dir: string, private readonly request: typeof fetch = fetch,
    private readonly initial?: IndexState) {
    if (!/^[a-zA-Z0-9-]{8,128}$/.test(proof)) throw new Error('Invalid IndexNow proof');
    this.file = resolve(dir, 'indexnow.json');
  }
  async previous(): Promise<IndexState | null> {
    try {
      const journal = schema.parse(JSON.parse(await readFile(this.file,'utf8')));
      return this.initial && this.initial.at > journal.at ? this.initial : journal;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return this.initial ?? null;
      throw new SeoError('unavailable', 'Не удалось прочитать предыдущую отправку IndexNow.');
    }
  }
  async submit(paths: string[], state: Record<string, string>) {
    const temp = this.file + '.' + randomUUID();
    let accepted = false;
    try {
      await mkdir(this.dir,{recursive:true});
      const response = await this.request('https://api.indexnow.org/indexnow', {
        method:'POST', redirect:'error', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type':'application/json; charset=utf-8', 'User-Agent':'ProjectsFlow/1.0 (+https://projectsflow.ru/)' },
        // The proof is at /<key>.txt. IndexNow discovers it at the root by default.
        body: JSON.stringify({ host, key:this.proof,
          urlList: paths.map(p => 'https://' + host + p) }),
      });
      const { status } = response;
      await response.body?.cancel();
      if (status !== 200 && status !== 202) throw new SeoError('provider', 'IndexNow вернул HTTP ' + status + '. Проверьте ключ и лимиты.');
      accepted = true;
      await writeFile(temp, JSON.stringify({ paths:state, at:Date.now(), status }), { mode:0o600 });
      await rename(temp, this.file);
      return status;
    } catch (e) {
      await unlink(temp).catch(() => undefined);
      if (e instanceof SeoError) throw e;
      throw new SeoError('provider', accepted ? 'IndexNow принял адреса, но журнал отправки не сохранился.' : 'Нет подтверждения от IndexNow.');
    }
  }
}
