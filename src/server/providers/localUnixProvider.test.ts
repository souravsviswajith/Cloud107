import { describe, expect, it } from 'vitest';
import { LocalUnixProvider, createWorkloadEnvironment } from './localUnixProvider';

describe('LocalUnixProvider execution boundary', () => {
  it('builds a minimal workload environment without host secrets', () => {
    const hostSecretName = 'CLOUD107_TEST_HOST_SECRET';
    process.env[hostSecretName] = 'must-not-be-inherited';

    try {
      const environment = createWorkloadEnvironment();

      expect(environment).toEqual({
        PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin',
        LANG: 'C',
        LC_ALL: 'C',
      });
      expect(environment).not.toHaveProperty(hostSecretName);
      expect(environment).not.toHaveProperty('HOME');
    } finally {
      delete process.env[hostSecretName];
    }
  });

  it('does not advertise native shell execution', async () => {
    const provider = new LocalUnixProvider();
    const capabilities = await provider.discoverCapabilities({ platform: 'linux' } as never);

    expect(capabilities.some((capability) => (capability as { id?: string }).id === 'process.execute')).toBe(false);
  });

  it('rejects stale native shell execution requests', async () => {
    const provider = new LocalUnixProvider();

    await expect(
      provider.executeCapability(
        { platform: 'linux' } as never,
        { id: 'process.execute' } as never,
        { command: 'id' },
      ),
    ).rejects.toThrow(/Native shell execution is disabled/);
  });
});
