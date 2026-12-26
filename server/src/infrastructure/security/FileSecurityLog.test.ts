import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FileSecurityLog } from './FileSecurityLog.js';

test('records go to a daily file and files older than 30 days are removed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'security-log-'));
  try {
    await writeFile(join(dir, 'security-2026-11-20.jsonl'), '{}\n');
    await writeFile(join(dir, 'security-2026-12-01.jsonl'), '{}\n');
    const log = new FileSecurityLog(dir, 30, () => new Date('2026-12-24T10:00:00Z'));
    log.record({ event: 'trap', userId: 'u1', ip: '203.0.113.5', userAgent: 'test' });
    await log.flush();
    assert.deepEqual((await readdir(dir)).sort(), ['security-2026-12-01.jsonl', 'security-2026-12-24.jsonl']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
