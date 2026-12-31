import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeFileSha256,
  generateEd25519KeyPair,
  signManifest,
  verifyArtifactHashes,
  verifyManifestSignature,
} from './crypto';
import type { UpdateManifest } from './types';

describe('Ed25519 update manifest verification', () => {
  it('verifies a canonical manifest and rejects tampering', () => {
    const keys = generateEd25519KeyPair();
    const packagePath = path.resolve(process.cwd(), 'package.json');
    const unsigned: Omit<UpdateManifest, 'signature'> = {
      version: '1.0.8',
      revision: 'a'.repeat(40),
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
    const manifest: UpdateManifest = { ...unsigned, signature: signManifest(unsigned, keys.privateKeyPem) };
    expect(verifyManifestSignature(manifest, { [keys.keyId]: keys.publicKeyPem }).valid).toBe(true);
    expect(verifyManifestSignature({ ...manifest, version: '1.0.9' }, { [keys.keyId]: keys.publicKeyPem }).valid).toBe(false);
  });
});

describe('artifact hash path validation', () => {
  it('rejects path traversal before reading outside the artifact root', () => {
    const result = verifyArtifactHashes([{ path: '../package.json', sha256: 'a'.repeat(64), size: 1 }], process.cwd());
    expect(result.valid).toBe(false);
    expect(result.mismatchedFiles[0]).toContain('unsafe artifact path');
  });
});
