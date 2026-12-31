import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync, sign } from 'node:crypto';
import { AuthenticationService } from './authenticationService';

const originalProjectId = process.env.FIREBASE_PROJECT_ID;
const service = new AuthenticationService();
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: wrongPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicCertificate = publicKey.export({ type: 'spki', format: 'pem' }).toString();

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalProjectId === undefined) delete process.env.FIREBASE_PROJECT_ID;
  else process.env.FIREBASE_PROJECT_ID = originalProjectId;
});

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function makeToken(
  key = privateKey,
  claims: Record<string, unknown> = {},
  headerOverrides: Record<string, unknown> = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'cloud107-test-key', ...headerOverrides });
  const payload = encode({
    aud: 'cloud107-test',
    iss: 'https://securetoken.google.com/cloud107-test',
    sub: 'firebase-user-123',
    exp: now + 3600,
    iat: now,
    auth_time: now,
    email: 'operator@example.test',
    ...claims,
  });
  const signature = sign('RSA-SHA256', Buffer.from(header + '.' + payload), key).toString('base64url');
  return header + '.' + payload + '.' + signature;
}

function stubCertificateFetch(): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(
    JSON.stringify({ 'cloud107-test-key': publicCertificate }),
    { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } },
  )));
}

describe('AuthenticationService', () => {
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

  it('verifies a valid Firebase ID token and maps identity claims', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    stubCertificateFetch();
    const result = await service.verifyToken(makeToken());
    expect(result).toMatchObject({
      uid: 'firebase-user-123',
      email: 'operator@example.test',
      roles: ['operator'],
      iss: 'https://securetoken.google.com/cloud107-test',
    });
  });

  it('rejects a token signed by an untrusted private key', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    stubCertificateFetch();
    await expect(service.verifyToken(makeToken(wrongPrivateKey))).rejects.toThrow(/Unauthorized/);
  });

  it('rejects an unsupported algorithm before certificate retrieval', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    await expect(service.verifyToken(makeToken(privateKey, {}, { alg: 'HS256' }))).rejects.toThrow(/Unauthorized/);
  });

  it('rejects an expired Firebase ID token before certificate retrieval', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    const now = Math.floor(Date.now() / 1000);
    await expect(service.verifyToken(makeToken(privateKey, {
      exp: now - 120,
      iat: now - 3600,
      auth_time: now - 3600,
    }))).rejects.toThrow(/Unauthorized/);
  });

  it('rejects tokens with an incorrect audience', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    await expect(service.verifyToken(makeToken(privateKey, { aud: 'another-project' }))).rejects.toThrow(/Unauthorized/);
  });

  it('rejects token lifetimes longer than Firebase ID token policy', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    const now = Math.floor(Date.now() / 1000);
    await expect(service.verifyToken(makeToken(privateKey, {
      iat: now - 10,
      exp: now + 7200,
      auth_time: now - 10,
    }))).rejects.toThrow(/Unauthorized/);
  });

  it('rejects malformed signatures and unknown key IDs', async () => {
    process.env.FIREBASE_PROJECT_ID = 'cloud107-test';
    stubCertificateFetch();
    const valid = makeToken();
    const parts = valid.split('.');
    await expect(service.verifyToken(parts[0] + '.' + parts[1] + '.%%%')).rejects.toThrow(/Unauthorized/);
    await expect(service.verifyToken(makeToken(privateKey, {}, { kid: 'unknown-key' }))).rejects.toThrow(/Unauthorized/);
  });
});
