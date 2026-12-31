import { mkdir, access, realpath, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { artifactReferenceSchema, type ArtifactReference } from './artifact';
import type { ArtifactStore } from './artifact-store';
import type { NodeCapability } from './node-registry';

export interface ArtifactDistributionResult {
  available: boolean;
  distributed: boolean;
  path: string;
}

function resolveContainedPath(root: string, relativePath: string): string {
  const resolvedRoot = resolve(root);
  const target = resolve(resolvedRoot, relativePath);
  const rel = relative(resolvedRoot, target);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error('Artifact destination escapes node artifact root');
  }
  return target;
}

export async function ensureArtifact(
  ref: ArtifactReference,
  node: NodeCapability,
  store: ArtifactStore,
): Promise<ArtifactDistributionResult> {
  const artifact = artifactReferenceSchema.parse(ref);
  if (!node.artifactRoot) {
    throw new Error(`Node ${node.id} does not expose an artifact root`);
  }

  const requestedRoot = resolve(node.artifactRoot);
  await mkdir(requestedRoot, { recursive: true });
  const root = await realpath(requestedRoot);
  const target = resolveContainedPath(root, artifact.path);

  try {
    await access(target);
    const existingRealPath = await realpath(target);
    const existingRelativePath = relative(root, existingRealPath);
    if (
      existingRelativePath === '..' ||
      existingRelativePath.startsWith(`..${sep}`) ||
      isAbsolute(existingRelativePath)
    ) {
      throw new Error('Existing artifact resolves outside node artifact root');
    }
    const existingData = await import('node:fs/promises').then(({ readFile }) => readFile(existingRealPath));
    const existingHash = `sha256:${createHash('sha256').update(existingData).digest('hex')}`;
    if (existingHash.toLowerCase() === artifact.hash.toLowerCase()) {
      return { available: true, distributed: false, path: target };
    }
    throw new Error('Existing node artifact failed integrity verification');
  } catch (error) {
    if (error instanceof Error && error.message.includes('outside node artifact root')) throw error;
    if (error instanceof Error && error.message.includes('failed integrity verification')) {
      throw error;
    }
    // Missing artifact: continue with distribution.
  }

  if (!(await store.exists(artifact))) {
    throw new Error(`Artifact ${artifact.id}@${artifact.version} is not present in the artifact store`);
  }

  await mkdir(dirname(target), { recursive: true });
  const realParent = await realpath(dirname(target));
  const parentRelativePath = relative(root, realParent);
  if (
    parentRelativePath === '..' ||
    parentRelativePath.startsWith(`..${sep}`) ||
    isAbsolute(parentRelativePath)
  ) {
    throw new Error('Artifact parent directory resolves outside node artifact root');
  }
  const data = await store.get(artifact);
  const temporaryPath = `${target}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(temporaryPath, data, { flag: 'wx', mode: 0o600 });
    await rename(temporaryPath, target);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }

  return { available: true, distributed: true, path: target };
}
