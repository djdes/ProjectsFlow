import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deployedBuildFile } from './deployedBuildFile.js';

// A wrong depth silently leaves the update notice stuck on «Подтверждаем публикацию».
test('deployedBuildFile points at client/dist in the repo root', () => {
  const file = fileURLToPath(deployedBuildFile);
  const root = resolve(dirname(file), '../..');
  assert.equal(file, resolve(root, 'client', 'dist', 'build.json'));
  assert.ok(existsSync(resolve(root, 'server', 'package.json')), `repo root expected at ${root}`);
  assert.ok(existsSync(resolve(root, 'client', 'package.json')), `repo root expected at ${root}`);
});
