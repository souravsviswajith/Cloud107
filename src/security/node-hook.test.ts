import { describe, expect, it, vi } from 'vitest';
import { SecurityNodeHook } from './node-hook';
import type { SecurityPolicy } from './security-policy';

const criticalPolicy: SecurityPolicy = {
  enabled: true,
  failClosed: true,
  autoBanSeverities: ['critical'],
  autoReportSeverities: ['high', 'critical'],
  flagSeverities: ['medium', 'high', 'critical'],
};

describe('SecurityNodeHook', () => {
  it('evaluates pre-action events and blocks critical actions', async () => {
    const hook = new SecurityNodeHook(criticalPolicy);
    await expect(hook.before({
      subjectId: 'user-1',
      nodeId: 'node-1',
      action: 'execute',
      severity: 'critical',
      reason: 'Critical policy violation',
    })).rejects.toThrow(/blocked node action/);
  });

  it('does not automatically ban ordinary action failures', async () => {
    const hook = new SecurityNodeHook();
    await expect(hook.after({
      subjectId: 'user-1',
      nodeId: 'node-1',
      action: 'execute',
    }, new Error('ordinary process failure'))).resolves.toBeUndefined();
  });

  it('fails closed when required reporting fails', async () => {
    const reporter = { report: vi.fn().mockRejectedValue(new Error('network failure')) };
    const hook = new SecurityNodeHook(criticalPolicy, reporter);
    await expect(hook.before({
      subjectId: 'user-1',
      nodeId: 'node-1',
      action: 'execute',
      severity: 'high',
    })).rejects.toThrow(/reporting failed/);
  });
});
