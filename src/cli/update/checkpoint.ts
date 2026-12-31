import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Checkpoint } from './types';
import { isValidSemver } from './compatibility';

const C107_DIR = path.resolve(process.cwd(), '.c107');
const CHECKPOINTS_DIR = path.resolve(C107_DIR, 'checkpoints');
const STAGED_DIR = path.resolve(C107_DIR, 'staged');
const CHECKPOINT_ID_PATTERN = /^chk-\d+-[0-9a-f-]{36}$/i;
const CRITICAL_FILES = ['package.json', 'metadata.json', 'index.html'];

function assertContained(root: string, target: string): string {
  const fullRoot = path.resolve(root);
  const fullTarget = path.resolve(target);
  const relative = path.relative(fullRoot, fullTarget);
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('Checkpoint path escapes its configured root.');
  }
  return fullTarget;
}

function checkpointFilePath(id: string): string {
  if (!CHECKPOINT_ID_PATTERN.test(id)) throw new Error('Invalid checkpoint identifier.');
  return assertContained(CHECKPOINTS_DIR, path.resolve(CHECKPOINTS_DIR, id, 'checkpoint.json'));
}

function validateCheckpoint(checkpoint: Checkpoint): void {
  if (
    !checkpoint ||
    !CHECKPOINT_ID_PATTERN.test(checkpoint.id) ||
    !isValidSemver(checkpoint.currentVersion) ||
    !isValidSemver(checkpoint.targetVersion)
  ) {
    throw new Error('Checkpoint metadata is invalid.');
  }

  const expectedBackup = path.resolve(CHECKPOINTS_DIR, checkpoint.id, 'backup');
  const expectedStaged = path.resolve(STAGED_DIR, checkpoint.targetVersion);
  if (
    path.resolve(checkpoint.backupPath) !== expectedBackup ||
    path.resolve(checkpoint.stagedPath) !== expectedStaged
  ) {
    throw new Error('Checkpoint paths do not match the checkpoint identity.');
  }

  assertContained(CHECKPOINTS_DIR, checkpoint.backupPath);
  assertContained(STAGED_DIR, checkpoint.stagedPath);
}

export function ensureCheckpointDirectories(): void {
  fs.mkdirSync(CHECKPOINTS_DIR, { recursive: true, mode: 0o700 });
  fs.mkdirSync(STAGED_DIR, { recursive: true, mode: 0o700 });
}

export function createCheckpoint(currentVersion: string, targetVersion: string): Checkpoint {
  if (!isValidSemver(currentVersion) || !isValidSemver(targetVersion)) {
    throw new Error('Checkpoint versions must be valid semantic versions.');
  }
  ensureCheckpointDirectories();

  const timestamp = Date.now();
  const id = 'chk-' + timestamp + '-' + randomUUID();
  const checkpointRoot = assertContained(CHECKPOINTS_DIR, path.resolve(CHECKPOINTS_DIR, id));
  const backupPath = assertContained(CHECKPOINTS_DIR, path.resolve(checkpointRoot, 'backup'));
  const stagedPath = assertContained(STAGED_DIR, path.resolve(STAGED_DIR, targetVersion));

  fs.mkdirSync(checkpointRoot, { recursive: false, mode: 0o700 });
  fs.mkdirSync(backupPath, { recursive: false, mode: 0o700 });
  if (fs.existsSync(stagedPath)) fs.rmSync(stagedPath, { recursive: true, force: true });
  fs.mkdirSync(stagedPath, { recursive: false, mode: 0o700 });

  for (const file of CRITICAL_FILES) {
    const source = path.resolve(process.cwd(), file);
    if (fs.existsSync(source)) {
      const info = fs.lstatSync(source);
      if (!info.isFile() || info.isSymbolicLink()) {
        throw new Error('Checkpoint source is not a regular file: ' + file);
      }
      fs.copyFileSync(source, path.resolve(backupPath, file), fs.constants.COPYFILE_EXCL);
    }
  }

  const checkpoint: Checkpoint = {
    id,
    currentVersion,
    targetVersion,
    timestamp,
    backupPath,
    stagedPath,
    status: 'created',
    metadata: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
    },
  };

  fs.writeFileSync(checkpointFilePath(id), JSON.stringify(checkpoint, null, 2), {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600,
  });
  return checkpoint;
}

export function loadCheckpoint(id: string): Checkpoint | null {
  const file = checkpointFilePath(id);
  if (!fs.existsSync(file)) return null;
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Checkpoint descriptor must be a regular file.');

  const checkpoint = JSON.parse(fs.readFileSync(file, 'utf8')) as Checkpoint;
  validateCheckpoint(checkpoint);
  return checkpoint;
}

export function updateCheckpointStatus(
  checkpoint: Checkpoint,
  newStatus: Checkpoint['status'],
): Checkpoint {
  validateCheckpoint(checkpoint);
  const allowed = new Set<Checkpoint['status']>([
    'created',
    'staged',
    'activated',
    'committed',
    'rolled_back',
  ]);
  if (!allowed.has(newStatus)) throw new Error('Invalid checkpoint status.');

  checkpoint.status = newStatus;
  const destination = checkpointFilePath(checkpoint.id);
  const temporary = destination + '.tmp-' + randomUUID();
  fs.writeFileSync(temporary, JSON.stringify(checkpoint, null, 2), {
    encoding: 'utf8',
    flag: 'wx',
    mode: 0o600,
  });
  fs.renameSync(temporary, destination);
  return checkpoint;
}

export function rollbackToCheckpoint(checkpoint: Checkpoint): boolean {
  try {
    validateCheckpoint(checkpoint);
    if (!fs.existsSync(checkpoint.backupPath)) return false;

    for (const file of CRITICAL_FILES) {
      const source = path.resolve(checkpoint.backupPath, file);
      if (!fs.existsSync(source)) continue;
      const sourceInfo = fs.lstatSync(source);
      if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink()) return false;

      const destination = path.resolve(process.cwd(), file);
      const temporary = destination + '.restore-' + randomUUID();
      fs.copyFileSync(source, temporary, fs.constants.COPYFILE_EXCL);
      fs.renameSync(temporary, destination);
    }

    updateCheckpointStatus(checkpoint, 'rolled_back');
    return true;
  } catch {
    return false;
  }
}

export function listCheckpoints(): Checkpoint[] {
  ensureCheckpointDirectories();
  const checkpoints: Checkpoint[] = [];
  for (const entry of fs.readdirSync(CHECKPOINTS_DIR)) {
    try {
      const checkpoint = loadCheckpoint(entry);
      if (checkpoint) checkpoints.push(checkpoint);
    } catch {
      // Ignore invalid checkpoint directories; never follow their paths.
    }
  }
  return checkpoints.sort((a, b) => b.timestamp - a.timestamp);
}
