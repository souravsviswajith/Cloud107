import { describe, expect, it } from 'vitest';
import { executeUnixProcess } from './execute';
import type { UnixProcessSpec } from './process-spec';

const baseSpec: UnixProcessSpec = {
  executable: '/bin/echo',
  argv: ['/bin/echo', 'Hello from Cloud107'],
  environ: { WORKLOAD_VAR: 'value' },
  cwd: process.cwd(),
  stdio: { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' },
  resources: {},
};

describe('T₄: Unix Process Execution', () => {
  it('executes an allowlisted process and captures output', async () => {
    const result = await executeUnixProcess(baseSpec);

    expect(result.exitCode).toBe(0);
    expect(result.signal).toBeNull();
    expect(result.stdout).toContain('Hello from Cloud107');
    expect(result.pid).toBeGreaterThan(0);
  });

  it('rejects executables outside the explicit allowlist', async () => {
    await expect(executeUnixProcess({
      ...baseSpec,
      executable: '/bin/sh',
      argv: ['/bin/sh', '-c', 'id'],
    })).rejects.toThrow(/not allowlisted/);
  });

  it('rejects resource limits that this executor cannot enforce', async () => {
    await expect(executeUnixProcess({
      ...baseSpec,
      resources: { memoryLimit: 1024 },
    })).rejects.toThrow(/cannot enforce memoryLimit or cpuCores/);

    await expect(executeUnixProcess({
      ...baseSpec,
      resources: { cpuCores: 1 },
    })).rejects.toThrow(/cannot enforce memoryLimit or cpuCores/);
  });

  it('maps null stdio to an ignored stream', async () => {
    const result = await executeUnixProcess({
      ...baseSpec,
      stdio: { stdin: 'null', stdout: 'null', stderr: 'null' },
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });
});
