import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyPlannerSignature } from './t2-client';
import type { ExecutionPlan } from './execution-plan';

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.keys(record).sort().reduce<Record<string, unknown>>((result, key) => {
      if (key !== 'signature') result[key] = canonicalize(record[key]);
      return result;
    }, {});
  }
  return value;
}

describe('Core107 planner response verification', () => {
  const secret = 'planner-test-secret-with-at-least-32-bytes';

  function signedPlan(): ExecutionPlan {
    const unsigned = {
      workloadId: 'workload-1',
      nodeId: 'node-1',
      resolved: {
        dependencies: [],
        capabilities: { required: [], available: [], satisfied: true },
        resources: { memoryAvailable: 4096, memoryRequired: 1024, coresAvailable: 4, coresRequired: 2, satisfied: true },
      },
      authorization: { requiredPolicies: [], authorized: true, reason: null },
      executable: true,
      reasonNotExecutable: null,
      execution: {
        executablePath: '/usr/bin/true',
        arguments: [],
        environment: {},
        workingDirectory: '/',
        constraints: { memoryLimit: 1024, cpuCores: 2, timeoutSeconds: 30 },
      },
      planId: 'plan-1',
      createdAt: 123456789,
      validUntil: null,
    };
    const canonical = JSON.stringify(canonicalize(unsigned));
    const signature = createHmac('sha256', secret).update(canonical, 'utf8').digest('base64');
    return { ...unsigned, signature } as ExecutionPlan;
  }

  it('accepts a valid signed plan', () => {
    expect(verifyPlannerSignature(signedPlan(), secret)).toBe(true);
  });

  it('rejects a modified plan', () => {
    const plan = signedPlan();
    expect(verifyPlannerSignature({ ...plan, workloadId: 'workload-other' }, secret)).toBe(false);
  });

  it('rejects missing signatures and weak secrets', () => {
    const plan = signedPlan();
    expect(verifyPlannerSignature({ ...plan, signature: undefined }, secret)).toBe(false);
    expect(verifyPlannerSignature(plan, 'weak')).toBe(false);
  });
});
