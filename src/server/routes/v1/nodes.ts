import { Router } from 'express';

export const nodesRouter = Router();

// Node registration and inventory are global today. Keep the API fail-closed
// until node ownership, enrollment, and provider-level authorization exist.
nodesRouter.use((_req, res) => {
  res.status(501).json({
    success: false,
    error: {
      code: 'NODE_OWNERSHIP_NOT_IMPLEMENTED',
      message: 'Node management is disabled until per-user node ownership and secure enrollment are implemented.',
    },
  });
});
