import { Router, type Request, type Response, type NextFunction } from 'express';
import { getDbUser } from '../../middleware/auth';
import { parseWorkload } from '../../../core/validation';
import { WorkloadStateRepository } from '../../repositories/workloadStateRepository';
import { ExecutionStateRepository } from '../../repositories/executionStateRepository';
import { successResponse, errorResponse } from '../../utils/response';

export const workloadsRouter = Router();

const workloadStateRepository = new WorkloadStateRepository();
const executionStateRepository = new ExecutionStateRepository();

workloadsRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await getDbUser(req);
    const workload = parseWorkload(req.body?.workload);
    const stored = await workloadStateRepository.create(workload, user.id);
    res.status(201).json(successResponse(stored, req));
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : '';
    if (msg.includes('duplicate key') || msg.includes('unique constraint')) {
      return res.status(409).json(errorResponse('Workload already exists', 409, req));
    }
    next(error);
  }
});

workloadsRouter.get('/:id/executions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await getDbUser(req);
    const workload = await workloadStateRepository.findById(req.params.id, user.id);
    if (!workload) {
      return res.status(404).json(errorResponse('Workload not found', 404, req));
    }
    const executions = await executionStateRepository.findByWorkloadId(req.params.id, user.id);
    res.json(successResponse({ workload, executions }, req));
  } catch (error) {
    next(error);
  }
});

workloadsRouter.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await getDbUser(req);
    const workload = await workloadStateRepository.findById(req.params.id, user.id);
    if (!workload) {
      return res.status(404).json(errorResponse('Workload not found', 404, req));
    }
    res.json(successResponse(workload, req));
  } catch (error) {
    next(error);
  }
});

function nodeOwnershipNotImplemented(req: Request, res: Response): void {
  res.status(501).json(
    errorResponse(
      'Node-targeted operations are disabled until node ownership, secure enrollment, and authenticated agent routing are implemented.',
      501,
      req,
    ),
  );
}

// Do not allow an authenticated user to target a shared or unowned node.
workloadsRouter.post('/deploy', nodeOwnershipNotImplemented);
workloadsRouter.get('/:nodeId/:workloadId', nodeOwnershipNotImplemented);
workloadsRouter.get('/:nodeId/:workloadId/logs', nodeOwnershipNotImplemented);
