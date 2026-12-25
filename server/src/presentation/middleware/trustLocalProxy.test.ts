import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { trustLocalProxy } from './trustLocalProxy.js';

test('req.ip is the address added by the local proxy and a forwarded host is ignored', async () => {
  const app = express();
  trustLocalProxy(app);
  app.get('/', (req, res) => { res.json({ ip: req.ip, host: req.hostname }); });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, {
      headers: { 'x-forwarded-for': '203.0.113.9, 198.51.100.4', 'x-forwarded-host': 'evil.example' },
    });
    assert.deepEqual(await res.json(), { ip: '198.51.100.4', host: '127.0.0.1' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
