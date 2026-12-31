import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  SystemEnvironment,
  UpdateExecutionResult,
  UpdateManifest,
  UpdateOptions,
  UpdateStepLog,
} from './types';
import { computeFileSha256, verifyArtifactHashes, verifyManifestSignature } from './crypto';
import { isValidSemver, verifyCompatibility } from './compatibility';

export const CANONICAL_CLOUD107_ORIGIN = 'https://github.com/cloud107/cloud107.git';

export function getCurrentEnvironment(): SystemEnvironment {
  let version = '1.0.7';
  const pkgPath = path.resolve(process.cwd(), 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (typeof pkg.version === 'string' && isValidSemver(pkg.version)) version = pkg.version;
    } catch {
      // Retain the conservative fallback version.
    }
  }

  return {
    version,
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    schemaVersion: 1,
  };
}

/**
 * The TypeScript updater currently supports verification-only dry runs.
 * Live activation is disabled until signed remote artifact staging, atomic
 * directory activation, and integration tests are wired into this pipeline.
 */
export async function executeUpdatePipeline(
  options: UpdateOptions = {},
): Promise<UpdateExecutionResult> {
  const steps: UpdateStepLog[] = [];
  const currentEnv = getCurrentEnvironment();
  const previousVersion = currentEnv.version;

  const recordStep = (step: string, status: UpdateStepLog['status'], message: string) => {
    steps.push({ step, status, message, timestamp: new Date().toISOString() });
  };

  const fail = (step: string, message: string): UpdateExecutionResult => {
    recordStep(step, 'failed', message);
    return {
      success: false,
      previousVersion,
      currentVersion: previousVersion,
      rolledBack: false,
      error: message,
      steps,
    };
  };

  try {
    if (options.testFailStep === 'fetch_metadata') {
      return fail('fetch_metadata', 'Simulated metadata retrieval failure.');
    }

    if (!options.customManifest) {
      return fail(
        'fetch_metadata',
        'No signed update manifest was supplied. Automatic release discovery is not implemented; refusing to invent a release manifest.',
      );
    }

    const manifest: UpdateManifest = options.customManifest;
    const canonicalOrigin = CANONICAL_CLOUD107_ORIGIN;
    recordStep('fetch_metadata', 'success', 'Received caller-supplied update manifest for verification.');

    if (
      manifest.canonicalOrigin !== canonicalOrigin ||
      !isValidSemver(manifest.version) ||
      !isValidSemver(manifest.minSupportedVersion) ||
      !/^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(manifest.revision) ||
      !Number.isFinite(Date.parse(manifest.timestamp)) ||
      !['stable', 'beta', 'nightly'].includes(manifest.channel) ||
      !Array.isArray(manifest.artifacts) ||
      manifest.artifacts.length === 0 ||
      manifest.artifacts.length > 1000
    ) {
      return fail('verify_provenance', 'Update manifest contains invalid provenance or metadata.');
    }
    recordStep('verify_provenance', 'success', 'Manifest provenance and metadata passed structural validation.');

    if (options.testFailStep === 'verify_signature') {
      return fail('verify_signature', 'Simulated Ed25519 verification failure.');
    }
    const signatureResult = verifyManifestSignature(manifest);
    if (!signatureResult.valid) {
      return fail('verify_signature', signatureResult.error || 'Ed25519 signature verification failed.');
    }
    recordStep('verify_signature', 'success', 'Ed25519 signature verified with configured key ' + signatureResult.keyId + '.');

    if (options.testFailStep === 'verify_hashes') {
      return fail('verify_hashes', 'Simulated artifact hash verification failure.');
    }
    const hashResult = verifyArtifactHashes(manifest.artifacts, process.cwd());
    if (!hashResult.valid) {
      return fail(
        'verify_hashes',
        'Artifact verification failed. Mismatched: ' + hashResult.mismatchedFiles.join(', ') +
        '; missing: ' + hashResult.missingFiles.join(', '),
      );
    }
    recordStep('verify_hashes', 'success', 'All artifact sizes, paths, and SHA-256 checksums verified.');

    if (options.testFailStep === 'check_compatibility') {
      return fail('check_compatibility', 'Simulated compatibility failure.');
    }
    const compatibility = verifyCompatibility(manifest, currentEnv);
    if (!compatibility.compatible) {
      return fail('check_compatibility', compatibility.errors.join('; '));
    }
    recordStep('check_compatibility', 'success', 'Version, platform, architecture, and schema compatibility verified.');

    if (!options.dryRun) {
      return fail(
        'live_activation_disabled',
        'Live TypeScript update activation is disabled. This pipeline has not yet integrated a trusted remote artifact source and atomic installation swap. No files were modified.',
      );
    }

    recordStep('stage_version', 'skipped', 'Dry-run mode verifies local artifacts only; no files were staged.');
    recordStep('atomic_activation', 'skipped', 'Dry-run mode never modifies the installation.');
    recordStep('post_verify', 'skipped', 'No activation occurred.');
    recordStep('commit_update', 'success', 'Signed manifest and local artifacts verified; dry-run completed without modifying files.');

    return {
      success: true,
      previousVersion,
      currentVersion: previousVersion,
      rolledBack: false,
      steps,
    };
  } catch (error) {
    return fail(
      'unexpected_exception',
      error instanceof Error ? error.message : 'Unexpected update verification error.',
    );
  }
}
