import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { signAttachmentUrl } from '../../application/attachments/signedAttachmentUrl.js';
import { GetTaskAttachment } from '../../application/task/GetTaskAttachment.js';
import type { TaskAttachment } from '../../domain/task/TaskAttachment.js';
import { FileSystemAttachmentStorage } from '../../infrastructure/storage/FileSystemAttachmentStorage.js';
import { attachmentBinaryRouter } from './attachmentBinaryRoutes.js';

const SECRET = 'attachment-test-secret';
const VIDEO = Buffer.from('0123456789');

function attachment(filename = 'demo.mp4', mimeType = 'video/mp4'): TaskAttachment {
  return {
    id: 'video-1',
    taskId: 'task-1',
    commentId: null,
    filename,
    mimeType,
    sizeBytes: VIDEO.byteLength,
    storageKey: 'video-1.bin',
    uploadedAt: new Date('2026-07-15T10:00:00Z'),
  };
}

async function withAttachmentServer(
  item: TaskAttachment,
  run: (baseUrl: string, signedPath: string) => Promise<void>,
): Promise<void> {
  const getAttachment = {
    async executeSigned() {
      return { attachment: item, data: { data: VIDEO, mimeType: item.mimeType } };
    },
    async execute() {
      throw new Error('authenticated path is not expected in this test');
    },
  } as unknown as GetTaskAttachment;
  const app = express();
  app.use('/api/attachments', attachmentBinaryRouter({ getAttachment, signingSecret: SECRET }));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const signed = signAttachmentUrl(
    baseUrl,
    `/api/attachments/${item.id}`,
    SECRET,
    60,
    Date.now(),
  );
  assert.ok(signed);
  const parsed = new URL(signed);
  try {
    await run(baseUrl, `${parsed.pathname}${parsed.search}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test('MP4 attachment is served inline and supports byte ranges for browser playback', async () => {
  await withAttachmentServer(attachment(), async (baseUrl, path) => {
    const full = await fetch(`${baseUrl}${path}`);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get('content-type'), 'video/mp4');
    assert.match(full.headers.get('content-disposition') ?? '', /^inline;/);
    assert.equal(full.headers.get('accept-ranges'), 'bytes');
    assert.equal(Buffer.from(await full.arrayBuffer()).toString(), '0123456789');

    const partial = await fetch(`${baseUrl}${path}`, { headers: { Range: 'bytes=2-5' } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(partial.headers.get('content-length'), '4');
    assert.equal(Buffer.from(await partial.arrayBuffer()).toString(), '2345');
  });
});

test('MP4 extension enables preview when the stored MIME type is generic', async () => {
  await withAttachmentServer(
    attachment('camera-export.MP4', 'application/octet-stream'),
    async (baseUrl, path) => {
      const response = await fetch(`${baseUrl}${path}`, { headers: { Range: 'bytes=50-' } });
      assert.equal(response.status, 416);
      assert.equal(response.headers.get('content-type'), 'video/mp4');
      assert.equal(response.headers.get('content-range'), 'bytes */10');
    },
  );
});

test('SVG with MIME parameters downloads, raster images stay inline, every file is sandboxed', async () => {
  const cases = [
    { item: attachment('picture.svg', 'image/svg+xml;charset=utf-8'), type: 'application/octet-stream', disposition: /^attachment;/ },
    { item: attachment('picture.png', 'image/png'), type: 'image/png', disposition: /^inline;/ },
    { item: attachment('photo.webp', 'application/octet-stream'), type: 'image/webp', disposition: /^inline;/ },
  ];
  for (const c of cases) {
    await withAttachmentServer(c.item, async (baseUrl, path) => {
      const response = await fetch(`${baseUrl}${path}`);
      assert.equal(response.headers.get('content-type'), c.type, c.item.filename);
      assert.match(response.headers.get('content-disposition') ?? '', c.disposition);
      assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'.*sandbox/);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    });
  }
});

test('FileSystemAttachmentStorage streams full and byte-range MP4 responses without readFile buffering', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pf-att-stream-'));
  try {
    const storage = new FileSystemAttachmentStorage(dir);
    await storage.put({ storageKey: 'video-1.bin', data: VIDEO, mimeType: 'video/mp4' });
    storage.read = async () => {
      throw new Error('read() must not be called when streaming is supported');
    };
    const item = attachment();
    const getAttachment = new GetTaskAttachment({
      projects: {} as never,
      members: {} as never,
      tasks: {} as never,
      attachments: { getById: async () => item } as never,
      storage,
    });
    const app = express();
    app.use('/api/attachments', attachmentBinaryRouter({ getAttachment, signingSecret: SECRET }));
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const signed = signAttachmentUrl(baseUrl, `/api/attachments/${item.id}`, SECRET, 60, Date.now());
    assert.ok(signed);
    const parsed = new URL(signed);
    const path = `${parsed.pathname}${parsed.search}`;
    try {
      const full = await fetch(`${baseUrl}${path}`);
      assert.equal(full.status, 200);
      assert.equal(full.headers.get('content-length'), '10');
      assert.equal(Buffer.from(await full.arrayBuffer()).toString(), '0123456789');

      const partial = await fetch(`${baseUrl}${path}`, { headers: { Range: 'bytes=3-6' } });
      assert.equal(partial.status, 206);
      assert.equal(partial.headers.get('content-range'), 'bytes 3-6/10');
      assert.equal(partial.headers.get('content-length'), '4');
      assert.equal(Buffer.from(await partial.arrayBuffer()).toString(), '3456');
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
