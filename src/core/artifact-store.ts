import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { artifactReferenceSchema, type ArtifactReference } from './artifact';

const MAX_ARTIFACT_BYTES = 512 * 1024 * 1024;

export interface ArtifactStore {
  get(ref: ArtifactReference): Promise<Buffer>;
  exists(ref: ArtifactReference): Promise<boolean>;
  put(ref: ArtifactReference, sourcePath: string): Promise<void>;
}

export class FileSystemArtifactStore implements ArtifactStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private pathFor(ref: ArtifactReference): string {
    const validated = artifactReferenceSchema.parse(ref);
    const destination = resolve(
      this.root,
      validated.id,
      validated.version,
      validated.hash.slice('sha256:'.length),
    );
    const relativePath = relative(this.root, destination);
    if (
      relativePath === '' ||
      relativePath === '..' ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath)
    ) {
      throw new Error('Artifact storage path escapes configured root');
    }
    return destination;
  }

  async get(ref: ArtifactReference): Promise<Buffer> {
    const data = await readFile(this.pathFor(ref));
    if (data.byteLength > MAX_ARTIFACT_BYTES) {
      throw new Error('Artifact exceeds maximum permitted size');
    }
    const actual = `sha256:${createHash('sha256').update(data).digest('hex')}`;
    if (actual.toLowerCase() !== ref.hash.toLowerCase()) {
      throw new Error('Stored artifact failed integrity verification');
    }
    return data;
  }

  async exists(ref: ArtifactReference): Promise<boolean> {
    try {
      await access(this.pathFor(ref));
      return true;
    } catch {
      return false;
    }
  }

  async put(ref: ArtifactReference, sourcePath: string): Promise<void> {
    const destination = this.pathFor(ref);
    const data = await readFile(sourcePath);
    if (data.byteLength > MAX_ARTIFACT_BYTES) {
      throw new Error('Artifact exceeds maximum permitted size');
    }
    const actual = `sha256:${createHash('sha256').update(data).digest('hex')}`;
    if (actual.toLowerCase() !== ref.hash.toLowerCase()) {
      throw new Error(`Artifact hash mismatch: expected ${ref.hash}, computed ${actual}`);
    }

    const directory = resolve(destination, '..');
    await mkdir(directory, { recursive: true });
    const temporaryPath = `${destination}.tmp-${randomUUID()}`;
    try {
      await writeFile(temporaryPath, data, { flag: 'wx', mode: 0o600 });
      await rename(temporaryPath, destination);
    } catch (error) {
      await import('node:fs/promises').then(({ rm }) => rm(temporaryPath, { force: true }));
      throw error;
    }
  }
}
