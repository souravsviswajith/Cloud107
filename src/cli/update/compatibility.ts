import { CompatibilityReport, SystemEnvironment, UpdateManifest } from './types';

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER_PATTERN =
  /^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$/;

function parseSemver(value: string): ParsedVersion {
  const match = SEMVER_PATTERN.exec(value);
  if (!match) throw new Error('Invalid semantic version: ' + value);
  const parts = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (parts.some((part) => !Number.isSafeInteger(part))) {
    throw new Error('Semantic version component exceeds safe integer range: ' + value);
  }
  const prerelease = match[4] ? match[4].split('.') : [];
  if (prerelease.some((part) => /^0[0-9]+$/.test(part))) {
    throw new Error('Numeric prerelease identifiers must not contain leading zeroes: ' + value);
  }
  return { major: parts[0], minor: parts[1], patch: parts[2], prerelease };
}

export function isValidSemver(value: string): boolean {
  try {
    parseSemver(value);
    return true;
  } catch {
    return false;
  }
}

function comparePrerelease(left: string[], right: string[]): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;

  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;

    const aNumeric = /^\\d+$/.test(a);
    const bNumeric = /^\\d+$/.test(b);
    if (aNumeric && bNumeric) {
      const aNumber = BigInt(a);
      const bNumber = BigInt(b);
      return aNumber > bNumber ? 1 : -1;
    }
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}

/** Strict semantic-version comparison. Invalid inputs throw instead of coercing. */
export function compareSemver(v1: string, v2: string): number {
  const a = parseSemver(v1);
  const b = parseSemver(v2);
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

export function verifyCompatibility(
  manifest: UpdateManifest,
  currentEnv: SystemEnvironment,
): CompatibilityReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  let targetVsCurrent = 0;
  let currentVsMin = 0;
  try {
    targetVsCurrent = compareSemver(manifest.version, currentEnv.version);
    currentVsMin = compareSemver(currentEnv.version, manifest.minSupportedVersion);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Invalid semantic version.');
  }

  if (targetVsCurrent <= 0) {
    errors.push('Update target must be a strictly newer version than the installed version.');
  }
  if (currentVsMin < 0) {
    errors.push(
      'Installed version ' + currentEnv.version +
      ' is below the minimum supported base version ' + manifest.minSupportedVersion + '.',
    );
  }

  const currentPlatformKey = currentEnv.platform + '-' + currentEnv.arch;
  let platformCompatible = true;
  if (manifest.targetPlatform !== 'any' && manifest.targetPlatform !== currentPlatformKey) {
    platformCompatible = false;
    errors.push('Update target platform ' + manifest.targetPlatform + ' does not match host ' + currentPlatformKey + '.');
  }

  const knownPlatforms = new Set(['linux-x64', 'darwin-arm64', 'win-x64', 'any']);
  if (!knownPlatforms.has(manifest.targetPlatform)) {
    platformCompatible = false;
    errors.push('Unsupported update target platform: ' + manifest.targetPlatform);
  }

  const knownArchitectures = new Set(['x64', 'arm64', 'any']);
  if (!knownArchitectures.has(manifest.targetArchitecture)) {
    platformCompatible = false;
    errors.push('Unsupported update target architecture: ' + manifest.targetArchitecture);
  }
  if (manifest.targetArchitecture !== 'any' && manifest.targetArchitecture !== currentEnv.arch) {
    platformCompatible = false;
    errors.push('Update target architecture ' + manifest.targetArchitecture + ' does not match host ' + currentEnv.arch + '.');
  }

  let schemaCompatible = true;
  if (!Number.isSafeInteger(manifest.schemaVersion) || manifest.schemaVersion < 1) {
    schemaCompatible = false;
    errors.push('Update manifest schema version must be a positive integer.');
  } else if (manifest.schemaVersion > currentEnv.schemaVersion + 2) {
    schemaCompatible = false;
    errors.push('Update manifest schema version is too far ahead of the current schema version.');
  } else if (manifest.schemaVersion > currentEnv.schemaVersion) {
    warnings.push('Database schema migration will be required.');
  }

  return {
    compatible: errors.length === 0,
    versionCompatible: targetVsCurrent > 0 && currentVsMin >= 0,
    platformCompatible,
    schemaCompatible,
    errors,
    warnings,
  };
}
