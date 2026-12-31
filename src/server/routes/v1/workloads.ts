import { Router, Request, Response, NextFunction } from 'express';
import { getDbUser } from '../../middleware/auth';
import { WorkloadService } from '../../services/workloadService';
import { NodeService } from '../../services/nodeService';
import { ProviderResolver } from '../../providers/providerResolver';
import { parseWorkload } from '../../../core/validation';
import { WorkloadStateRepository } from '../../repositories/workloadStateRepository';
import { ExecutionStateRepository } from '../../repositories/executionStateRepository';
import { successResponse, errorResponse } from '../../utils/response';

export const workloadsRouter = Router();

const providerResolver = new ProviderResolver();
const nodeService = new NodeService(providerResolver);
const workloadService = new WorkloadService(nodeService, providerResolver);
const workloadStateRepository = new WorkloadStateRepository();
const executionStateRepository = new ExecutionStateRepository();

workloadsRouter.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await getDbUser(req);
    const workload = parseWorkload(req.body?.workload);
    const stored = await workloadStateRepository.create(workload, user.id);
    res.status(201).json(successResponse(stored, req));
  } catch (error: unknown) {
    const msg = (error as Error).message;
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

// Node ownership is not implemented in the current data model. Keep deployment
// disabled rather than allowing an authenticated user to target another node.
workloadsRouter.post('/deploy', (_req: Request, res: Response) => {
  res.status(501).json(errorResponse('Workload deployment is disabled until node ownership and agent authorization are implemented.', 501, _req));
});

workloadsRouter.get('/:nodeId/:workloadId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await getDbUser(req);
    const workload = await workloadStateRepository.findById(req.params.workloadId, user.id);
    if (!workload) {
      return res.status(404).json(errorResponse('Workload not found', 404, req));
    }
    const status = await workloadService.inspectWorkload(req.params.nodeId, req.params.workloadId);
    res.json(successResponse(status, req));
  } catch (error: unknown) {
    next(error);
  }
});

workloadsRouter.get('/:nodeId/:workloadId/logs', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await getDbUser(req);
    const workload = await workloadStateRepository.findById(req.params.workloadId, user.id);
    if (!workload) {
      return res.status(404).json(errorResponse('Workload not found', 404, req));
    }
    const rawLines = req.query.lines;
    const lines = rawLines === undefined ? 100 : Number(rawLines);
    if (!Number.isInteger(lines) || lines < 1 || lines > 1000) {
      return res.status(400).json(errorResponse('lines must be an integer between 1 and 1000', 400, req));
    }
    const logs = await workloadService.getWorkloadLogs(req.params.nodeId, req.params.workloadId, lines);
    res.json(successResponse({ logs }, req));
  } catch (error: unknown) {
    next(error);
  }
});
