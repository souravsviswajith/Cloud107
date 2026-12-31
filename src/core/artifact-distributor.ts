import { mkdir, access, realpath, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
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

  const root = await realpath(node.artifactRoot);
  const target = resolveContainedPath(root, artifact.path);

  try {
    await access(target);
    return { available: true, distributed: false, path: target };
  } catch {
    // Continue with distribution.
  }

  if (!(await store.exists(artifact))) {
    throw new Error(`Artifact ${artifact.id}@${artifact.version} is not present in the artifact store`);
  }

  await mkdir(dirname(target), { recursive: true });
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
