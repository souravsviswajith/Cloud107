import { describe, expect, it } from 'vitest';
import { HyperVCommandBuilder } from './HyperVCommandBuilder';

describe('HyperVCommandBuilder', () => {
  const validId = '550e8400-e29b-41d4-a716-446655440000';

  it('builds commands with a validated UUID and quoted literal', () => {
    const command = HyperVCommandBuilder.createVM(validId, 'Build workspace 01');
    expect(command).toContain("-Name '550e8400-e29b-41d4-a716-446655440000'");
    expect(command).toContain("-Notes 'Build workspace 01'");
  });

  it('rejects command expressions in workspace names', () => {
    expect(() => HyperVCommandBuilder.createVM(validId, '$(Start-Process calc)')).toThrow();
    expect(() => HyperVCommandBuilder.createVM(validId, 'name; Get-ChildItem')).toThrow();
  });

  it('rejects non-UUID identifiers in every VM command', () => {
    expect(() => HyperVCommandBuilder.startVM('vm; Remove-Item *')).toThrow();
    expect(() => HyperVCommandBuilder.stopVM('$(whoami)')).toThrow();
    expect(() => HyperVCommandBuilder.getVM('..\\..\\host')).toThrow();
  });
});
