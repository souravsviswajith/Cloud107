import type { ExecutionPlan } from './execution-plan';
import type { NodeCapabilities } from './node-capabilities';
import type { WorkloadRepresentation } from './workload';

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
      authorization: `Bearer ${plannerSecret}`,
    },
    body: JSON.stringify({ workload, node }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`T₂ planning request failed: ${response.status}`);
  }

  return (await response.json()) as ExecutionPlan;
}
