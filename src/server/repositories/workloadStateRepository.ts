import { db, isDbConfigured } from '../../db';
import { workloads } from '../../db/schema';
import { and, eq } from 'drizzle-orm';
import type { WorkloadRepresentation } from '../../core/workload';

interface OwnedWorkload {
  workload: WorkloadRepresentation;
  userId: number;
}

const memoryWorkloads = new Map<string, OwnedWorkload>();

export class WorkloadStateRepository {
  async create(workload: WorkloadRepresentation, userId: number): Promise<WorkloadRepresentation> {
    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new Error('A valid workload owner is required');
    }
    if (!isDbConfigured) {
      if (memoryWorkloads.has(workload.identity.id)) {
        throw new Error('duplicate key value violates unique constraint');
      }
      memoryWorkloads.set(workload.identity.id, { workload, userId });
      return workload;
    }
    const record = await db
      .insert(workloads)
      .values({
        id: workload.identity.id,
        userId,
        s1: workload,
      })
      .returning({ s1: workloads.s1 });

    return record[0].s1 as WorkloadRepresentation;
  }

  async findById(id: string, userId: number): Promise<WorkloadRepresentation | null> {
    if (!Number.isSafeInteger(userId) || userId <= 0) return null;
    if (!isDbConfigured) {
      const record = memoryWorkloads.get(id);
      return record?.userId === userId ? record.workload : null;
    }
    const records = await db
      .select({ s1: workloads.s1 })
      .from(workloads)
      .where(and(eq(workloads.id, id), eq(workloads.userId, userId)))
      .limit(1);

    return records.length > 0 ? (records[0].s1 as WorkloadRepresentation) : null;
  }
}
