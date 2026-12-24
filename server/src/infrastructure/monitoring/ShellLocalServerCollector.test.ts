import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = await mkdtemp(join(tmpdir(), 'pf-logs-'));
process.env['MONITOR_LOG_ALLOWED_ROOTS'] = root;
const { ShellLocalServerCollector } = await import('./ShellLocalServerCollector.js');

test('only log files are tailed, and a symlink cannot reach another file', async () => {
  await writeFile(join(root, '.env'), 'DB_PASSWORD=hunter2\n');
  await writeFile(join(root, 'app.log'), 'started\n');
  await symlink(join(root, '.env'), join(root, 'sneaky.log'));
  const collector = new ShellLocalServerCollector();

  const tail = async (path: string) => {
    const result = await collector.collect({
      id: 's1',
      projectId: 'p1',
      nginxAccessLogPath: path,
      nginxErrorLogPath: null,
      pm2ProcessNames: null,
      healthUrl: null,
      deployPath: null,
    } as unknown as Parameters<typeof collector.collect>[0]);
    return result.logs.nginxAccess;
  };

  assert.deepEqual(await tail(join(root, '.env')), { available: false, reason: 'forbidden' });
  assert.deepEqual(await tail(join(root, 'sneaky.log')), { available: false, reason: 'forbidden' });
  const ok = await tail(join(root, 'app.log'));
  assert.equal(ok?.available, true);
});
