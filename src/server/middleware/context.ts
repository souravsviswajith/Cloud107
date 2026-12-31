import type { Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { RequestContext } from '../types/requestContext';

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export const requestContextMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  const supplied = req.headers['x-correlation-id'];
  const correlationId =
    typeof supplied === 'string' && CORRELATION_ID_PATTERN.test(supplied)
      ? supplied
      : uuidv4();
  const requestId = uuidv4();
  const rawUserAgent = req.get('User-Agent') || '';

  const context: RequestContext = {
    correlationId,
    requestId,
    startTime: Date.now(),
    ip: req.ip,
    userAgent: rawUserAgent.replace(/[\\r\\n\\0-\\x1f\\x7f]/g, '').slice(0, 256),
  };

  req.context = context;
  req.id = correlationId;

  res.setHeader('X-Correlation-ID', correlationId);
  res.setHeader('X-Request-ID', requestId);
  next();
};
