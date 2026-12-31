import { randomUUID } from 'node:crypto';
import {
  DEFAULT_SECURITY_POLICY,
  evaluateSecurityEvent,
  type SecurityPolicy,
  type SecurityEvent,
  type SecuritySeverity,
} from './security-policy';
import type { SaaSProviderReporter } from './saas-provider';

export interface NodeHookContext {
  subjectId: string;
  nodeId: string;
  action: string;
  source?: SecurityEvent['source'];
  severity?: SecuritySeverity;
  reason?: string;
  evidence?: Record<string, unknown>;
}

export interface NodeHook {
  before(context: NodeHookContext): Promise<void>;
  after(context: NodeHookContext, error?: unknown): Promise<void>;
}

export class SecurityNodeHook implements NodeHook {
  constructor(
    private readonly policy: SecurityPolicy = DEFAULT_SECURITY_POLICY,
    private readonly reporter?: SaaSProviderReporter,
  ) {}

  private createEvent(context: NodeHookContext, fallbackReason: string): SecurityEvent {
    if (
      !context.subjectId ||
      context.subjectId.length > 128 ||
      !context.nodeId ||
      context.nodeId.length > 128 ||
      !/^[A-Za-z0-9._:-]{1,128}$/.test(context.action)
    ) {
      throw new Error('Security hook context is invalid.');
    }

    return {
      eventId: randomUUID(),
      timestamp: new Date().toISOString(),
      subjectId: context.subjectId,
      nodeId: context.nodeId,
      source: context.source ?? 'node-hook',
      action: context.action,
      severity: context.severity ?? 'medium',
      reason: (context.reason || fallbackReason).replace(/[\r\n\0-\x1f\x7f]/g, '').slice(0, 512),
      evidence: context.evidence,
    };
  }

  private async applyDecision(event: SecurityEvent): Promise<void> {
    const decision = evaluateSecurityEvent(event, this.policy);

    if (decision.reportRequired && !this.reporter && this.policy.failClosed) {
      throw new Error('Security reporting is required but no reporter is configured; action blocked by fail-closed policy.');
    }

    if (decision.reportRequired && this.reporter) {
      try {
        await this.reporter.report(event, decision);
      } catch (error) {
        if (this.policy.failClosed) {
          throw new Error('Security event reporting failed; action blocked by fail-closed policy.', { cause: error });
        }
      }
    }

    if (decision.decision === 'block' || decision.decision === 'ban') {
      if (this.policy.failClosed) {
        throw new Error('Security policy blocked node action: ' + event.action);
      }
    }
  }

  async before(context: NodeHookContext): Promise<void> {
    if (!this.policy.enabled) return;
    const event = this.createEvent(context, 'Pre-action security policy evaluation.');
    await this.applyDecision(event);
  }

  async after(context: NodeHookContext, error?: unknown): Promise<void> {
    if (!this.policy.enabled || !error) return;
    const reason = error instanceof Error ? error.message : 'Node action failed.';
    const event = this.createEvent(context, reason);
    await this.applyDecision(event);
  }
}
