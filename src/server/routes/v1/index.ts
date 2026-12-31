import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { healthRouter } from './health';
import { usersRouter } from './users';
import { workspacesRouter } from './workspaces';
import { applicationsRouter } from './applications';
import { nodesRouter } from './nodes';
import { workloadsRouter } from './workloads';
import { schedulingRouter } from './scheduling';
import { capabilitiesRouter, invocationsRouter } from './capabilities';
import { aiRouter } from './ai';
import { ecosystemRouter } from './ecosystem';
import billingRouter from './billing';
import updatesRouter from './updates';
import { workspaceAuthRouter } from './workspaceAuthConfig';

const router = Router();

// Only these bootstrap endpoints are intentionally public.
router.use('/health', healthRouter);
router.use('/workspace-auth', workspaceAuthRouter);

// All application, execution, billing, update and user routes require a
// verified Firebase ID token. Route-level checks may add authorization rules.
router.use(requireAuth);

router.use('/users', usersRouter);
router.use('/workspaces', workspacesRouter);
router.use('/applications', applicationsRouter);
router.use('/nodes', nodesRouter);
router.use('/workloads', workloadsRouter);
router.use('/execution', schedulingRouter);
router.use('/107/capabilities', capabilitiesRouter);
router.use('/107/invocations', invocationsRouter);
router.use('/107/ecosystem', ecosystemRouter);
router.use('/ai', aiRouter);
router.use('/billing', billingRouter);
router.use('/updates', updatesRouter);

export default router;
