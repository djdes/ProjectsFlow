import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets } from './redactSecrets.js';

test('env assignments and URL credentials are redacted', () => {
  const out = redactSecrets(
    'DB_PASSWORD=hunter2\nLLM_TOKEN_KEY=abc123\nmysql://app:s3cret@127.0.0.1:3306/db\n',
  );
  for (const secret of ['hunter2', 'abc123', 's3cret']) assert.ok(!out.includes(secret), secret);
});
