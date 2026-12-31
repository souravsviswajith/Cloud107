import { describe, expect, it } from 'vitest';
import { artifactReferenceSchema } from './artifact';

const valid = {
  id: 'runtime-binary',
  version: '1.2.3',
  hash: 'sha256:' + 'a'.repeat(64),
  path: 'bin/runtime',
};

describe('artifactReferenceSchema', () => {
  it('accepts normalized relative artifact paths', () => {
    expect(artifactReferenceSchema.parse(valid).path).toBe('bin/runtime');
  });

  it.each([
    '../secret',
    'bin/../../secret',
    '/etc/passwd',
    'C:/Windows/System32/cmd.exe',
    'C:\\Windows\\System32\\cmd.exe',
    './bin/runtime',
    'bin//runtime',
  ])('rejects unsafe artifact path %s', (path) => {
    expect(artifactReferenceSchema.safeParse({ ...valid, path }).success).toBe(false);
  });
});
