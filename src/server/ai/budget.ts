import { randomUUID } from 'node:crypto';
export interface BudgetConfig { dailyUsd: number; requestUsd: number; }
export interface UsageRecord { date: string; spentUsd: number; requests: number; inputTokens: number; outputTokens: number; }
interface Reservation { key: string; estimatedUsd: number; }
const records = new Map<string, UsageRecord>();
const reservations = new Map<string, Reservation>();
export function utcDay(now = new Date()): string { return now.toISOString().slice(0, 10); }

export function estimateCost(inputTokens: number, outputTokens: number, inputCostPerMillion: number, outputCostPerMillion: number): number {
  if (!Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens) ||
      inputTokens < 0 || outputTokens < 0 ||
      !Number.isFinite(inputCostPerMillion) || !Number.isFinite(outputCostPerMillion) ||
      inputCostPerMillion <= 0 || outputCostPerMillion <= 0) {
    throw new Error('AI token counts and positive provider price rates must be configured.');
  }
  const cost = (inputTokens * inputCostPerMillion + outputTokens * outputCostPerMillion) / 1_000_000;
  if (!Number.isFinite(cost) || cost <= 0) throw new Error('AI request cost could not be estimated safely.');
  return cost;
}

/** Process-local synchronous reservations prevent concurrent preflight races in one Node process.
 * This is not a distributed billing ledger; multiple replicas require a transactional shared store.
 */
export class BudgetLedger {
  constructor(private readonly config: BudgetConfig) {
    if (!Number.isFinite(config.dailyUsd) || !Number.isFinite(config.requestUsd) ||
        config.dailyUsd < 0 || config.requestUsd < 0) {
      throw new Error('AI budget limits must be finite non-negative USD values.');
    }
  }

  get(userId: string, now = new Date()): UsageRecord {
    this.assertUser(userId);
    return records.get(this.key(userId, now)) ?? {
      date: utcDay(now), spentUsd: 0, requests: 0, inputTokens: 0, outputTokens: 0,
    };
  }

  assertCanSpend(userId: string, estimatedUsd: number, now = new Date()): void {
    this.assertUser(userId);
    if (!Number.isFinite(estimatedUsd) || estimatedUsd <= 0) throw new Error('Invalid or unpriced AI request estimate.');
    if (estimatedUsd > this.config.requestUsd) throw new BudgetExceededError('Per-request AI budget exceeded');
    if (this.get(userId, now).spentUsd + estimatedUsd > this.config.dailyUsd) {
      throw new BudgetExceededError('Daily AI budget exceeded');
    }
  }

  reserve(userId: string, estimatedUsd: number, now = new Date()): string {
    this.assertCanSpend(userId, estimatedUsd, now);
    const key = this.key(userId, now);
    const current = this.get(userId, now);
    records.set(key, { ...current, spentUsd: current.spentUsd + estimatedUsd, requests: current.requests + 1 });
    const id = randomUUID();
    reservations.set(id, { key, estimatedUsd });
    return id;
  }

  settle(id: string, actualUsd: number, inputTokens: number, outputTokens: number): UsageRecord {
    const reservation = reservations.get(id);
    if (!reservation) throw new Error('AI budget reservation is missing or already settled.');
    if (!Number.isFinite(actualUsd) || actualUsd < 0 ||
        !Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens) ||
        inputTokens < 0 || outputTokens < 0) {
      throw new Error('AI provider returned invalid usage values.');
    }
    const current = records.get(reservation.key);
    if (!current) throw new Error('AI budget usage record is missing.');
    const next = {
      ...current,
      spentUsd: Math.max(0, current.spentUsd + actualUsd - reservation.estimatedUsd),
      inputTokens: current.inputTokens + inputTokens,
      outputTokens: current.outputTokens + outputTokens,
    };
    records.set(reservation.key, next);
    reservations.delete(id);
    return next;
  }

  record(userId: string, actualUsd: number, inputTokens: number, outputTokens: number, now = new Date()): UsageRecord {
    this.assertUser(userId);
    if (!Number.isFinite(actualUsd) || actualUsd < 0 ||
        !Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens) ||
        inputTokens < 0 || outputTokens < 0) throw new Error('Invalid actual AI usage values.');
    const key = this.key(userId, now);
    const current = this.get(userId, now);
    const next = {
      ...current,
      spentUsd: current.spentUsd + actualUsd,
      requests: current.requests + 1,
      inputTokens: current.inputTokens + inputTokens,
      outputTokens: current.outputTokens + outputTokens,
    };
    records.set(key, next);
    return next;
  }

  private assertUser(userId: string): void {
    if (typeof userId !== 'string' || userId.length < 1 || userId.length > 128) {
      throw new Error('Invalid AI budget user identifier.');
    }
  }
  private key(userId: string, now: Date): string { return utcDay(now) + ':' + userId; }
}

export class BudgetExceededError extends Error {
  constructor(message: string) { super(message); this.name = 'BudgetExceededError'; }
}
