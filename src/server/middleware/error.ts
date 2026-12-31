import type { Request, Response, NextFunction } from 'express';
import { errorResponse } from '../utils/response';
import { ApiError, ErrorCode } from '../errors/ApiError';
import { logger } from '../utils/logger';

export const errorHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  if (err instanceof ApiError) {
    logger.error('API request failed', {
      code: err.code,
      statusCode: err.statusCode,
      details: err.details,
    }, req.context);

    const isClientError = err.statusCode >= 400 && err.statusCode < 500;
    const message = isClientError ? err.message : 'Internal server error';
    const details = isClientError && process.env.NODE_ENV !== 'production' ? err.details : undefined;
    res.status(err.statusCode).json(errorResponse(message, err.code, req, details));
    return;
  }

  const candidate = err as { status?: unknown; statusCode?: unknown; message?: unknown; stack?: unknown };
  const rawStatus = typeof candidate?.statusCode === 'number'
    ? candidate.statusCode
    : typeof candidate?.status === 'number'
      ? candidate.status
      : 500;
  const status = rawStatus >= 400 && rawStatus < 500 ? rawStatus : 500;
  const message = status < 500 ? 'Request could not be processed.' : 'Internal server error';

  logger.error('Unhandled request error', {
    statusCode: status,
    error: candidate?.message,
    stack: candidate?.stack,
  }, req.context);

  if (!res.headersSent) {
    res.status(status).json(errorResponse(message, ErrorCode.SYSTEM_ERROR, req));
  }
};
