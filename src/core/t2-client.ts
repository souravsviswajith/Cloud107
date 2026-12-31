import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ExecutionPlan } from './execution-plan';
import type { NodeCapabilities } from './node-capabilities';
import type { WorkloadRepresentation } from './workload';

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

export function verifyPlannerSignature(plan: ExecutionPlan, sharedSecret: string): boolean {
  if (!plan || typeof plan.signature !== 'string' || !sharedSecret || Buffer.byteLength(sharedSecret, 'utf8') < 32) {
    return false;
  }
  let supplied: Buffer;
  try {
    supplied = Buffer.from(plan.signature, 'base64');
  } catch {
    return false;
  }
  if (supplied.length !== 32 || supplied.toString('base64') !== plan.signature) return false;

  const unsignedPlan = { ...plan, signature: undefined };
  const canonicalPayload = JSON.stringify(canonicalize(unsignedPlan));
  const expected = createHmac('sha256', sharedSecret).update(canonicalPayload, 'utf8').digest();
  return timingSafeEqual(expected, supplied);
}

export async function planWorkload(
  workload: WorkloadRepresentation,
  node: NodeCapabilities,
  endpoint = process.env.C107_PLANNER_ENDPOINT ?? 'http://127.0.0.1:5107',
): Promise<ExecutionPlan> {
  const plannerSecret = process.env.C107_PLANNER_SHARED_SECRET;
  if (!plannerSecret || Buffer.byteLength(plannerSecret, 'utf8') < 32) {
    throw new Error('C107_PLANNER_SHARED_SECRET must contain at least 32 UTF-8 bytes.');
  }

  const plannerUrl = new URL(endpoint);
  const localHosts = new Set(['localhost', '127.0.0.1', '::1']);
  const isolatedPlannerHosts = new Set(['core107-planner']);
  const isAllowedHttpHost = localHosts.has(plannerUrl.hostname) || isolatedPlannerHosts.has(plannerUrl.hostname);
  if (plannerUrl.protocol !== 'https:' && !(plannerUrl.protocol === 'http:' && isAllowedHttpHost)) {
    throw new Error('Remote planner endpoints must use HTTPS.');
  }

  const response = await fetch(new URL('/plan', plannerUrl), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + plannerSecret,
    },
    body: JSON.stringify({ workload, node }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error('T₂ planning request failed: ' + response.status);
  }

  const plan = (await response.json()) as ExecutionPlan;
  if (!verifyPlannerSignature(plan, plannerSecret)) {
    throw new Error('Planner response signature is invalid; execution plan rejected.');
  }
  return plan;
}
