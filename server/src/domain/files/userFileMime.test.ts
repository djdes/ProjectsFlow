import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseMimeType, inlineImageType, storedMimeType } from './userFileMime.js';

test('only raster image types render inline, whatever the case or parameters', () => {
  assert.equal(inlineImageType('image/png'), 'image/png');
  assert.equal(inlineImageType('IMAGE/JPEG; foo=bar'), 'image/jpeg');
  assert.equal(inlineImageType('image/jpg'), 'image/jpeg');
  for (const raw of [
    'image/svg+xml',
    'image/svg+xml;charset=utf-8',
    ' Image/SVG+XML ',
    'image/svg+xml ;x=1',
    'image/unknown',
    'text/html',
    'image/png, text/html',
    '',
  ]) {
    assert.equal(inlineImageType(raw), null, raw);
  }
});

test('stored type keeps files downloadable instead of guessing', () => {
  assert.equal(storedMimeType('image/svg+xml;charset=utf-8'), 'application/octet-stream');
  assert.equal(storedMimeType('image/webp'), 'image/webp');
  assert.equal(storedMimeType('video/mp4'), 'video/mp4');
  assert.equal(storedMimeType('text/plain; charset=cp1251'), 'text/plain');
  assert.equal(storedMimeType('garbage'), 'application/octet-stream');
  assert.equal(storedMimeType(`application/${'x'.repeat(200)}`), 'application/octet-stream');
  assert.equal(baseMimeType('Application/PDF'), 'application/pdf');
});
