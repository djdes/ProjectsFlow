import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { commonJsonBody } from './commonJsonBody.js';

test('the common parser leaves large payloads to their routes and checks path boundaries', async () => {
  const app = express();
  app.use(commonJsonBody);
  app.post('/*', (req, res) => { res.json({ parsed: req.body !== undefined }); });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const post = async (path: string) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}',
  })).json();
  try {
    assert.deepEqual(await post('/api/ai/text-jobs'), { parsed: false });
    assert.deepEqual(await post('/api/agent/stt/'), { parsed: false });
    assert.deepEqual(await post('/api/admin/seo/records'), { parsed: false });
    assert.deepEqual(await post('/api/admin/seo/report-file'), { parsed: false });
    assert.deepEqual(await post('/api/public/intake/example'), { parsed: false });
    assert.deepEqual(await post('/api/public/intake-other'), { parsed: true });
    assert.deepEqual(await post('/api/admin/seo/report-file-extra'), { parsed: true });
    assert.deepEqual(await post('/api/admin/seo/articles'), { parsed: true });
    assert.deepEqual(await post('/api/ai/conversations'), { parsed: true });
    assert.deepEqual(await post('/api/ai/text-jobsx'), { parsed: true });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
