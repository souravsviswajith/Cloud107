import { Router } from 'express';
import { NodeService } from '../../services/nodeService';
import { ProviderResolver } from '../../providers/providerResolver';
import { successResponse, errorResponse } from '../../utils/response';

export const nodesRouter = Router();

const providerResolver = new ProviderResolver();
const nodeService = new NodeService(providerResolver);

nodesRouter.get('/', async (req, res, next) => {
  try {
    const nodes = await nodeService.listNodes();
    res.json(successResponse(nodes, req));
  } catch (error) {
    next(error);
  }
});

nodesRouter.get('/:id', async (req, res, next) => {
  try {
    const node = await nodeService.getNode(req.params.id);
    if (!node) {
      res.status(404).json(errorResponse(`Node ${req.params.id} not found`, 404, req));
      return;
    }
    res.json(successResponse(node, req));
  } catch (error) {
    next(error);
  }
});

nodesRouter.get('/:id/capabilities', async (req, res, next) => {
  try {
    const capabilities = await nodeService.discoverCapabilities(req.params.id);
    res.json(successResponse(capabilities, req));
  } catch (error: unknown) {
    const msg = (error as Error).message;
    if (msg.includes('not found')) {
      res.status(404).json(errorResponse(msg, 404, req));
      return;
    }
    next(error);
  }
});
