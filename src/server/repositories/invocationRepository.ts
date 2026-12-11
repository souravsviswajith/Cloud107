import { and, eq } from 'drizzle-orm';
import { db, isDbConfigured } from '../../db';
import { invocations } from '../../db/schema';
import {
  createInvocationId,
  type CapabilityInvocation,
  type CapabilityInvocationStatus,
} from '../../core/invocation';

interface MemoryInvocationRecord {
  id: string;
  capability: string;
  status: CapabilityInvocationStatus;
  s1Id: string;
  userId?: number;
  planId?: string;
  result: unknown | null;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

const memoryInvocations = new Map<string, MemoryInvocationRecord>();

export class InvocationRepository {
  async create(
    capability: string,
    s1Id: string,
    userId?: number,
  ): Promise<CapabilityInvocation> {
    const invocationId = createInvocationId();
    const createdAt = new Date();

    if (!isDbConfigured) {
      memoryInvocations.set(invocationId, {
        id: invocationId,
        capability,
        status: 'accepted',
        s1Id,
        userId,
        result: null,
        error: null,
        createdAt,
        startedAt: null,
        completedAt: null,
      });
    } else {
      await db.insert(invocations).values({
        id: invocationId,
        capability,
        status: 'accepted',
        s1Id,
        ...(userId !== undefined ? { userId } : {}),
        createdAt,
      });
    }

    return {
      invocationId,
      capability,
      status: 'accepted',
      createdAt: createdAt.getTime(),
    };
  }

  async get(invocationId: string): Promise<CapabilityInvocation | null> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      return record ? this.toInvocation(record) : null;
    }
    const records = await db
      .select()
      .from(invocations)
      .where(eq(invocations.id, invocationId))
      .limit(1);

    const record = records[0];
    if (!record) return null;

    return this.toInvocation(record);
  }

  async getForUser(invocationId: string, userId: number): Promise<CapabilityInvocation | null> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      return record && record.userId === userId ? this.toInvocation(record) : null;
    }
    const records = await db
      .select()
      .from(invocations)
      .where(and(eq(invocations.id, invocationId), eq(invocations.userId, userId)))
      .limit(1);

    const record = records[0];
    return record ? this.toInvocation(record) : null;
  }

  async updatePlanId(invocationId: string, planId: string): Promise<void> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      if (record) record.planId = planId;
      return;
    }
    await db
      .update(invocations)
      .set({ planId })
      .where(eq(invocations.id, invocationId));
  }

  async updateStatus(
    invocationId: string,
    status: CapabilityInvocationStatus,
  ): Promise<void> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      if (record) record.status = status;
      return;
    }
    await db
      .update(invocations)
      .set({ status })
      .where(eq(invocations.id, invocationId));
  }

  async setResult(invocationId: string, result: unknown): Promise<void> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      if (record) {
        record.result = result;
        record.error = null;
      }
      return;
    }
    await db
      .update(invocations)
      .set({ result, error: null })
      .where(eq(invocations.id, invocationId));
  }

  async setError(invocationId: string, error: string): Promise<void> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      if (record) record.error = error;
      return;
    }
    await db
      .update(invocations)
      .set({ error })
      .where(eq(invocations.id, invocationId));
  }

  async markStarted(invocationId: string): Promise<void> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      if (record) {
        record.status = 'running';
        record.startedAt = new Date();
      }
      return;
    }
    await db
      .update(invocations)
      .set({
        status: 'running',
        startedAt: new Date(),
      })
      .where(eq(invocations.id, invocationId));
  }

  async markCompleted(invocationId: string): Promise<void> {
    if (!isDbConfigured) {
      const record = memoryInvocations.get(invocationId);
      if (record) record.completedAt = new Date();
      return;
    }
    await db
      .update(invocations)
      .set({
        completedAt: new Date(),
      })
      .where(eq(invocations.id, invocationId));
  }

  private toInvocation(
    record: typeof invocations.$inferSelect | MemoryInvocationRecord,
  ): CapabilityInvocation {
    return {
      invocationId: record.id,
      capability: record.capability,
      status: record.status as CapabilityInvocationStatus,
      ...(record.result !== null ? { result: record.result } : {}),
      ...(record.error !== null ? { error: record.error } : {}),
      createdAt: record.createdAt.getTime(),
      ...(record.startedAt
        ? { startedAt: record.startedAt.getTime() }
        : {}),
      ...(record.completedAt
        ? { completedAt: record.completedAt.getTime() }
        : {}),
    };
  }
}
