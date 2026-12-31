import test from 'node:test';
import assert from 'node:assert/strict';
import { auth } from './auth';
import { validateEnv } from '../server/env';

test('legacy local token authentication is disabled', async () => {
  assert.equal(auth.currentUser, null);
  await assert.rejects(() => auth.getIdToken(), /Legacy local tokens are disabled/);
});

test('automatic local operator authentication is disabled', async () => {
  await assert.rejects(
    () => auth.signInAsLocalOperator(),
    /Automatic local operator authentication is disabled/,
  );
  assert.equal(auth.currentUser, null);
});

test('validateEnv passes when SQL and Firebase configuration are omitted in development', () => {
  const result = validateEnv({ NODE_ENV: 'development' });
  assert.equal(result.success, true);
});

test('validateEnv rejects partial SQL configuration', () => {
  const result = validateEnv({ NODE_ENV: 'development', SQL_HOST: 'localhost' });
  assert.equal(result.success, false);
});

test('validateEnv requires Firebase project ID in production', () => {
  const result = validateEnv({
    NODE_ENV: 'production',
    SQL_HOST: 'localhost',
    SQL_USER: 'postgres',
    SQL_PASSWORD: 'secret',
    SQL_DB_NAME: 'cloud107',
  });
  assert.equal(result.success, false);
});

test('validateEnv accepts complete production configuration', () => {
  const result = validateEnv({
    NODE_ENV: 'production',
    FIREBASE_PROJECT_ID: 'cloud107-test',
    SQL_HOST: 'localhost',
    SQL_USER: 'postgres',
    SQL_PASSWORD: 'secret',
    SQL_DB_NAME: 'cloud107',
  });
  assert.equal(result.success, true);
});
