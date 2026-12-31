import { afterEach, describe, expect, it } from 'vitest';
import { AuthenticationService } from './authenticationService';

const originalProjectId = process.env.FIREBASE_PROJECT_ID;

afterEach(() => {
  if (originalProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
  else process.env.FIREBASE_PROJECT_ID = originalProjectId;
});

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('AuthenticationService', () => {
  const service = new AuthenticationService();

  it.each(['dev-token', 'c107-dev-token', 'c107-token-e30=', 'c107-webauthn-e30='])(
    'rejects legacy unsigned token %s',
    async (token) => {
      process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
      await expect(service.verifyToken(token)).rejects.toThrow(/Unauthorized/);
    },
  );

  it('fails with a service configuration error when Firebase project ID is missing', async () => {
    delete process.env.FIREBASE_PROJECT_ID;
    await expect(service.verifyToken('a.b.c')).rejects.toThrow(/not configured/);
  });

  it('rejects expired Firebase ID tokens before certificate retrieval', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    const now = Math.floor(Date.now() / 1000);
    const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key' });
    const payload = encode({
      aud: 'cloud107-test',
      iss: 'https://securetoken.google.com/cloud107-test',
      sub: 'user-123',
      exp: now - 120,
      iat: now - 3600,
      auth_time: now - 3600,
    });
    await expect(service.verifyToken(header + '.' + payload + '.invalid')).rejects.toThrow(/Unauthorized/);
  });

  it('rejects an incorrect Firebase token audience', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    const now = Math.floor(Date.now() / 1000);
    const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key' });
    const payload = encode({
      aud: 'another-project',
      iss: 'https://securetoken.google.com/cloud107-test',
      sub: 'user-123',
      exp: now + 300,
      iat: now,
      auth_time: now,
    });
    await expect(service.verifyToken(header + '.' + payload + '.invalid')).rejects.toThrow(/Unauthorized/);
  });
});
