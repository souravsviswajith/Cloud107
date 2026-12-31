import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ArtifactEntry, UpdateManifest } from './types';

const MAX_ARTIFACT_BYTES = 512 * 1024 * 1024;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.keys(record)
      .filter((key) => key !== 'signature')
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = canonicalize(record[key]);
        return result;
      }, {});
  }
  return value;
}

/**
 * Canonical JSON representation used by release signing and verification.
 * All object keys are recursively sorted; array order is preserved; signature
 * is omitted from the signed payload.
 */
export function getCanonicalManifestPayload(manifest: Omit<UpdateManifest, 'signature'>): string {
  return JSON.stringify(canonicalize(manifest));
}

export function computeSha256(content: Buffer | string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

export function computeFileSha256(filePath: string): string {
  if (!fs.existsSync(filePath)) throw new Error('File not found for hash calculation');
  const fileInfo = fs.statSync(filePath);
  if (!fileInfo.isFile() || fileInfo.size > MAX_ARTIFACT_BYTES) {
    throw new Error('Artifact is not a regular file or exceeds the permitted size');
  }
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead: number;
    let position = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, position)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Verify an Ed25519 manifest using either an explicitly supplied test key map
 * or the configured production key. Production has no embedded placeholder
 * keys and fails closed when key ID or public key is absent.
 */
export function verifyManifestSignature(
  manifest: UpdateManifest,
  trustedKeys?: Record<string, string>,
): { valid: boolean; keyId?: string; error?: string } {
  try {
    const keyId = manifest.signingKeyId;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(keyId)) {
      return { valid: false, error: 'Invalid update signing key identifier.' };
    }

    const signature = Buffer.from(manifest.signature, 'base64');
    if (signature.length !== 64 || signature.toString('base64') !== manifest.signature) {
      return { valid: false, error: 'Ed25519 signature encoding or length is invalid.' };
    }

    let publicKey: crypto.KeyObject;
    if (trustedKeys) {
      const publicKeyPem = trustedKeys[keyId];
      if (!publicKeyPem) return { valid: false, keyId, error: 'Untrusted update signing key identifier.' };
      publicKey = crypto.createPublicKey(publicKeyPem);
    } else {
      const configuredKeyId = process.env.C107_UPDATE_KEY_ID;
      const encodedPublicKey = process.env.C107_UPDATE_ED25519_PUBLIC_KEY;
      if (!configuredKeyId || !encodedPublicKey || configuredKeyId !== keyId) {
        return { valid: false, keyId, error: 'No matching trusted update verification key is configured.' };
      }
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encodedPublicKey)) {
        return { valid: false, keyId, error: 'Configured Ed25519 public key is not valid Base64.' };
      }
      const der = Buffer.from(encodedPublicKey, 'base64');
      if (der.length < 40 || der.length > 128 || der.toString('base64') !== encodedPublicKey) {
        return { valid: false, keyId, error: 'Configured Ed25519 public key has an invalid DER length or encoding.' };
      }
      publicKey = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    }

    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return { valid: false, keyId, error: 'Configured update public key is not Ed25519.' };
    }

    const payload = getCanonicalManifestPayload(manifest);
    const valid = crypto.verify(null, Buffer.from(payload, 'utf8'), publicKey, signature);
    return {
      valid,
      keyId,
      error: valid ? undefined : 'Ed25519 signature does not match the canonical manifest payload.',
    };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Cryptographic verification failed.',
    };
  }
}

export function generateEd25519KeyPair(): {
  publicKeyPem: string;
  publicKeyBase64: string;
  privateKeyPem: string;
  keyId: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const publicKeyObject = crypto.createPublicKey(publicKey);
  const publicKeyDer = publicKeyObject.export({ type: 'spki', format: 'der' });
  const keyId = 'c107-' + computeSha256(publicKeyDer).substring(0, 12);
  return {
    publicKeyPem: publicKey,
    publicKeyBase64: publicKeyDer.toString('base64'),
    privateKeyPem: privateKey,
    keyId,
  };
}

export function signManifest(
  manifestWithoutSignature: Omit<UpdateManifest, 'signature'>,
  privateKeyPem: string,
): string {
  const payload = getCanonicalManifestPayload(manifestWithoutSignature);
  const signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKeyPem);
  return signature.toString('base64');
}

export function verifyArtifactHashes(
  artifacts: ArtifactEntry[],
  baseDirectory: string,
): { valid: boolean; mismatchedFiles: string[]; missingFiles: string[] } {
  const mismatchedFiles: string[] = [];
  const missingFiles: string[] = [];
  const root = path.resolve(baseDirectory);

  for (const artifact of artifacts) {
    const relativePath = artifact.path;
    if (
      typeof relativePath !== 'string' ||
      !relativePath ||
      relativePath.includes('\\') ||
      path.isAbsolute(relativePath) ||
      /^[A-Za-z]:/.test(relativePath) ||
      relativePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')
    ) {
      mismatchedFiles.push(String(relativePath) + ' (unsafe artifact path)');
      continue;
    }

    const fullPath = path.resolve(root, relativePath);
    const relative = path.relative(root, fullPath);
    if (
      relative === '' ||
      relative === '..' ||
      relative.startsWith('..' + path.sep) ||
      path.isAbsolute(relative)
    ) {
      mismatchedFiles.push(relativePath + ' (path escapes artifact root)');
      continue;
    }

    if (!fs.existsSync(fullPath)) {
      missingFiles.push(relativePath);
      continue;
    }

    try {
      const linkInfo = fs.lstatSync(fullPath);
      const realPath = fs.realpathSync(fullPath);
      const realRelative = path.relative(root, realPath);
      if (
        linkInfo.isSymbolicLink() ||
        !linkInfo.isFile() ||
        realRelative === '..' ||
        realRelative.startsWith('..' + path.sep) ||
        path.isAbsolute(realRelative)
      ) {
        mismatchedFiles.push(relativePath + ' (symlink or path escape)');
        continue;
      }
      const fileInfo = fs.statSync(fullPath);
      if (!fileInfo.isFile() || fileInfo.size !== artifact.size || fileInfo.size > MAX_ARTIFACT_BYTES) {
        mismatchedFiles.push(relativePath + ' (file type or size mismatch)');
        continue;
      }
      const actualHash = computeFileSha256(fullPath);
      if (actualHash.toLowerCase() !== artifact.sha256.toLowerCase()) {
        mismatchedFiles.push(relativePath + ' (SHA-256 mismatch)');
      }
    } catch {
      mismatchedFiles.push(relativePath + ' (could not be verified)');
    }
  }

  return {
    valid: mismatchedFiles.length === 0 && missingFiles.length === 0,
    mismatchedFiles,
    missingFiles,
  };
}
