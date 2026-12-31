import { afterEach, describe, expect, it } from 'vitest';
import { auth } from './auth';
import { validateEnv } from '../server/env';

describe('legacy browser authentication', () => {
  it('does not create a local identity or bearer token', async () => {
    expect(auth.currentUser).toBeNull();
    await expect(auth.getIdToken()).rejects.toThrow(/Legacy local tokens are disabled/);
  });

  it('does not establish an automatic local administrator session', async () => {
    await expect(auth.signInAsLocalOperator()).rejects.toThrow(/Automatic local operator authentication is disabled/);
    expect(auth.currentUser).toBeNull();
  });
});

describe('server environment validation', () => {
  it('accepts omitted SQL and Firebase configuration in development', () => {
    expect(validateEnv({ NODE_ENV: 'development' }).success).toBe(true);
  });

  it('rejects partial SQL configuration', () => {
    expect(validateEnv({ NODE_ENV: 'development', SQL_HOST: 'localhost' }).success).toBe(false);
  });

  it('requires Firebase project and planner secret in production', () => {
    const result = validateEnv({
      NODE_ENV: 'production',
      SQL_HOST: 'localhost',
      SQL_USER: 'postgres',
      SQL_PASSWORD: 'database-secret',
      SQL_DB_NAME: 'cloud107',
      FIREBASE_PROJECT_ID: 'cloud107-test',
    });
    expect(result.success).toBe(false);
  });

  it('accepts complete production identity and planner configuration', () => {
    const result = validateEnv({
      NODE_ENV: 'production',
      FIREBASE_PROJECT_ID: 'cloud107-test',
      C107_PLANNER_SHARED_SECRET: '01234567890123456789012345678901',
      SQL_HOST: 'localhost',
      SQL_USER: 'postgres',
      SQL_PASSWORD: 'database-secret',
      SQL_DB_NAME: 'cloud107',
    });
    expect(result.success).toBe(true);
  });
});
