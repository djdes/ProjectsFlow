import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ResetPassword } from './ResetPassword.js';
import { ApproveAgentDeviceCode } from '../agent/ApproveAgentDeviceCode.js';

test('a password reset drops sessions and tokens issued by device approval', async () => {
  const calls: string[] = [];
  const reset = new ResetPassword({
    users: { async updatePasswordHash(id: string) { calls.push(`password:${id}`); } },
    tokens: {
      async findValidByToken() { return { id: 'r', userId: 'u' }; },
      async markUsed() {},
    },
    sessions: { async deleteAllForUser(id: string) { calls.push(`sessions:${id}`); } },
    agentTokens: { async revokeDeviceIssued(id: string) { calls.push(`device-tokens:${id}`); } },
    passwordHasher: { async hash() { return 'hash'; } },
    now: () => new Date(),
  } as unknown as ConstructorParameters<typeof ResetPassword>[0]);

  await reset.execute('token', 'new-password');
  assert.deepEqual(calls, ['password:u', 'sessions:u', 'device-tokens:u']);
});

test('a token issued by device approval is marked as such', async () => {
  const created: unknown[] = [];
  const approve = new ApproveAgentDeviceCode({
    store: {
      getByUserCode: () => ({ status: 'pending', deviceCode: 'd', expiresAt: new Date(Date.now() + 60_000) }),
      approve: () => {},
      expire: () => {},
    },
    createAgentToken: {
      async execute(input: unknown) { created.push(input); return { token: { id: 't', name: 'n' }, plaintext: 'p' }; },
    },
    now: () => new Date(),
  } as unknown as ConstructorParameters<typeof ApproveAgentDeviceCode>[0]);

  await approve.execute({ userCode: 'ABCD-1234', userId: 'u', tokenName: 'n' });
  assert.deepEqual(created, [{ userId: 'u', name: 'n', issuedVia: 'device' }]);
});
