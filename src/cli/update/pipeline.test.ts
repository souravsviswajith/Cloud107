import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeUpdatePipeline } from './pipeline';
import { computeFileSha256, generateEd25519KeyPair, signManifest } from './crypto';
import type { UpdateManifest } from './types';

const originalKeyId = process.env.C107_UPDATE_KEY_ID;
const originalPublicKey = process.env.C107_UPDATE_ED25519_PUBLIC_KEY;

afterEach(() => {
  if (originalKeyId === undefined) delete process.env.C107_UPDATE_KEY_ID;
  else process.env.C107_UPDATE_KEY_ID = originalKeyId;
  if (originalPublicKey === undefined) delete process.env.C107_UPDATE_ED25519_PUBLIC_KEY;
  else process.env.C107_UPDATE_ED25519_PUBLIC_KEY = originalPublicKey;
});

function makeSignedManifest(): UpdateManifest {
  const keys = generateEd25519KeyPair();
  process.env.C107_UPDATE_KEY_ID = keys.keyId;
  process.env.C107_UPDATE_ED25519_PUBLIC_KEY = keys.publicKeyBase64;
  const packagePath = path.resolve(process.cwd(), 'package.json');
  const unsigned: Omit<UpdateManifest, 'signature'> = {
    version: '1.0.8',
    revision: 'b'.repeat(40),
    timestamp: new Date().toISOString(),
    channel: 'stable',
    minSupportedVersion: '1.0.0',
    schemaVersion: 1,
    targetPlatform: 'any',
    targetArchitecture: 'any',
    canonicalOrigin: 'https://github.com/cloud107/cloud107.git',
    artifacts: [{ path: 'package.json', sha256: computeFileSha256(packagePath), size: fs.statSync(packagePath).size }],
    signingKeyId: keys.keyId,
  };
  return { ...unsigned, signature: signManifest(unsigned, keys.privateKeyPem) };
}

describe('TypeScript updater safe mode', () => {
  it('refuses to invent a default release manifest', async () => {
    const result = await executeUpdatePipeline();
    expect(result.success).toBe(false);
    expect(result.error).toContain('No signed update manifest');
  });
  it('supports verification-only dry runs with a configured Ed25519 key', async () => {
    const result = await executeUpdatePipeline({ customManifest: makeSignedManifest(), dryRun: true });
    expect(result.success).toBe(true);
    expect(result.currentVersion).toBe(result.previousVersion);
    expect(result.steps.some((step) => step.step === 'atomic_activation' && step.status === 'skipped')).toBe(true);
  });
  it('refuses live activation even after successful verification', async () => {
    const result = await executeUpdatePipeline({ customManifest: makeSignedManifest(), dryRun: false });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Live TypeScript update activation is disabled');
  });
});
