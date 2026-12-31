import { Router } from 'express';
import { getCurrentEnvironment } from '../../../cli/update/pipeline';
import { listCheckpoints } from '../../../cli/update/checkpoint';

const router = Router();

router.get('/status', (_req, res, next) => {
  try {
    const environment = getCurrentEnvironment();
    const checkpoints = listCheckpoints();

    return res.json({
      success: true,
      data: {
        currentVersion: environment.version,
        platform: environment.platform,
        architecture: environment.arch,
        nodeVersion: environment.nodeVersion,
        schemaVersion: environment.schemaVersion,
        checkpointCount: checkpoints.length,
        latestCheckpoint: checkpoints[0]
          ? {
              id: checkpoints[0].id,
              targetVersion: checkpoints[0].targetVersion,
              status: checkpoints[0].status,
              timestamp: checkpoints[0].timestamp,
            }
          : null,
        updateManager: {
          mode: 'verification-only',
          verification: 'Configured Ed25519 manifest + SHA-256 artifact checks',
          rollback: 'checkpoint path validation; live TypeScript activation disabled',
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
