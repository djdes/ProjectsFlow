import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { IndexGateway, IndexState } from '../../application/seo/IndexNotice.js';
import { SeoError } from '../../domain/seo/Article.js';

const host = 'projectsflow.ru';
const schema = z.object({
  paths: z.record(z.string().regex(/^[a-f0-9]{64}$/)), at: z.number(), status: z.union([z.literal(200),z.literal(202)]),
});

export class IndexNowGateway implements IndexGateway {
  private readonly file: string;
  constructor(readonly proof: string, private readonly dir: string, private readonly request: typeof fetch = fetch) {
    if (!/^[a-zA-Z0-9-]{8,128}$/.test(proof)) throw new Error('Invalid IndexNow proof');
    this.file = resolve(dir, 'indexnow.json');
  }
  async previous(): Promise<IndexState | null> {
    try { return schema.parse(JSON.parse(await readFile(this.file,'utf8'))); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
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
        headers: { 'Content-Type':'application/json; charset=utf-8' },
        body: JSON.stringify({ host, key:this.proof, keyLocation: 'https://' + host + '/' + this.proof + '.txt',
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
