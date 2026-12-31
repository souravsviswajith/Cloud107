import { describe, expect, it } from 'vitest';
import { WorkloadStateRepository } from './workloadStateRepository';
import type { WorkloadRepresentation } from '../../core/workload';

function makeWorkload(id: string): WorkloadRepresentation {
  return ({
    identity: {
      id,
      name: 'test workload',
      version: '1.0.0',
      provenance: {
        source: 'unit-test',
        hash: 'sha256:' + 'b'.repeat(64),
      },
    },
    operation: { entrypoint: '/bin/true' },
    resources: {},
    capabilities: {},
    constraints: [],
    dependencies: [],
  } as unknown) as WorkloadRepresentation;
}

describe('WorkloadStateRepository ownership', () => {
  it('returns a workload only to its owning user', async () => {
    const repository = new WorkloadStateRepository();
    const id = 'ownership-test-' + crypto.randomUUID();
    const workload = makeWorkload(id);

    await repository.create(workload, 101);

    await expect(repository.findById(id, 101)).resolves.toEqual(workload);
    await expect(repository.findById(id, 202)).resolves.toBeNull();
  });

  it('rejects writes without a valid owner ID', async () => {
    const repository = new WorkloadStateRepository();
    const workload = makeWorkload('invalid-owner-' + crypto.randomUUID());

    await expect(repository.create(workload, 0)).rejects.toThrow(/owner is required/);
    await expect(repository.create(workload, Number.NaN)).rejects.toThrow(/owner is required/);
  });
});
