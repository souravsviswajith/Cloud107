import test from 'node:test';
import assert from 'node:assert/strict';
import { auth } from './auth';
import { validateEnv } from '../server/env';

test('auth.getIdToken returns valid token even in node/server contexts', async () => {
  const token = await auth.getIdToken();
  assert.equal(typeof token, 'string');
  assert.ok(token.length > 0);
});

test('auth.signInAsLocalOperator populates currentUser without user.getIdToken dependency', async () => {
  const user = await auth.signInAsLocalOperator();
  assert.equal(user.uid, 'c107-local-operator-001');
  const token = await auth.getIdToken(true);
  assert.equal(token, user.token);
});

test('validateEnv passes when SQL env vars are omitted for in-memory mode', () => {
  const result = validateEnv({ NODE_ENV: 'development' });
  assert.equal(result.success, true);
});

test('validateEnv rejects partial SQL configuration', () => {
  const result = validateEnv({ NODE_ENV: 'development', SQL_HOST: 'localhost' });
  assert.equal(result.success, false);
});

test('validateEnv accepts complete SQL configuration', () => {
  const result = validateEnv({
    NODE_ENV: 'production',
    SQL_HOST: 'localhost',
    SQL_USER: 'postgres',
    SQL_PASSWORD: 'secret',
    SQL_DB_NAME: 'cloud107',
  });
  assert.equal(result.success, true);
});
