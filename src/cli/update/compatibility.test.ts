import { describe, expect, it } from 'vitest';
import { compareSemver, isValidSemver } from './compatibility';

describe('strict semantic version handling', () => {
  it('compares stable versions numerically', () => {
    expect(compareSemver('1.10.0', '1.9.9')).toBe(1);
    expect(compareSemver('2.0.0', '2.0.1')).toBe(-1);
  });
  it('orders prereleases before stable releases', () => {
    expect(compareSemver('1.0.0-rc.1', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10')).toBe(-1);
  });
  it.each(['latest', '../1.2.3', '1.2', '01.2.3', '1.2.3-01'])('rejects invalid version %s', (version) => {
    expect(isValidSemver(version)).toBe(false);
    expect(() => compareSemver(version, '1.0.0')).toThrow();
  });
});
