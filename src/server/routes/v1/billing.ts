import { Router } from 'express';
import { errorResponse } from '../../utils/response';

const router = Router();

// Provider billing is tenant-sensitive. Keep it unavailable until each provider
// can prove resource ownership and enforce per-user account/compartment scope.
router.use((req, res) => {
  return res.status(501).json(
    errorResponse(
      'Billing is disabled until provider resource ownership and tenant-scoped cost attribution are implemented.',
      501,
      req,
    ),
  );
});

export default router;
