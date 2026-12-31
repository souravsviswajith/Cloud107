import { Router, type Request, type Response } from 'express';
import { InvocationRepository } from '../../repositories/invocationRepository';
import { getDbUser } from '../../middleware/auth';
import { successResponse, errorResponse } from '../../utils/response';

export function createCapabilitiesRouter(): Router {
  const router = Router();

  // Fail closed until authenticated service-to-service dispatch, node ownership,
  // and the server-side desktop-agent control plane are implemented.
  router.post('/:capability/invoke', (req: Request, res: Response) => {
    return res.status(501).json(
      errorResponse(
        'Capability invocation is disabled until service authentication, node ownership, and authenticated agent routing are implemented.',
        501,
        req,
      ),
    );
  });

  return router;
}

export function createInvocationsRouter(
  repository = new InvocationRepository(),
): Router {
  const router = Router();

  router.get(
    '/:invocationId',
    async (req: Request, res: Response, next) => {
      try {
        const user = await getDbUser(req);
        const invocation = await repository.getForUser(req.params.invocationId, user.id);

        if (!invocation) {
          return res
            .status(404)
            .json(errorResponse('Invocation not found', 404, req));
        }

        return res.json(successResponse(invocation, req));
      } catch (error) {
        return next(error);
      }
    },
  );

  return router;
}

export const capabilitiesRouter = createCapabilitiesRouter();
export const invocationsRouter = createInvocationsRouter();
