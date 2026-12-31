import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCheckpoint, loadCheckpoint } from './checkpoint';

const created: Array<{ id: string; stagedPath: string }> = [];

afterEach(() => {
  for (const checkpoint of created.splice(0)) {
    fs.rmSync(path.resolve(process.cwd(), '.c107', 'checkpoints', checkpoint.id), { recursive: true, force: true });
    fs.rmSync(checkpoint.stagedPath, { recursive: true, force: true });
  }
});

describe('update checkpoint path validation', () => {
  it('creates and reloads a checkpoint using a generated identifier', () => {
    const checkpoint = createCheckpoint('1.0.7', '1.0.8');
    created.push({ id: checkpoint.id, stagedPath: checkpoint.stagedPath });
    expect(loadCheckpoint(checkpoint.id)?.id).toBe(checkpoint.id);
  });
  it('rejects traversal and malformed checkpoint IDs', () => {
    expect(() => loadCheckpoint('../package.json')).toThrow(/identifier/);
    expect(() => loadCheckpoint('chk-1-../../outside')).toThrow(/identifier/);
  });
  it('rejects non-semver target versions before creating paths', () => {
    expect(() => createCheckpoint('1.0.7', '../outside')).toThrow(/semantic versions/);
  });
});
