import type { NextFunction, Request, Response } from 'express';

interface WindowEntry {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 300;
const MAX_TRACKED_CLIENTS = 50_000;
const clients = new Map<string, WindowEntry>();

function pruneExpired(now: number): void {
  for (const [key, entry] of clients) {
    if (entry.resetAt <= now) clients.delete(key);
  }
}

export function apiRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.path === '/v1/health') {
    next();
    return;
  }

  const now = Date.now();
  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  let entry = clients.get(clientKey);

  if (!entry || entry.resetAt <= now) {
    if (clients.size >= MAX_TRACKED_CLIENTS) pruneExpired(now);
    if (clients.size >= MAX_TRACKED_CLIENTS) {
      const oldestKey = clients.keys().next().value;
      if (oldestKey) clients.delete(oldestKey);
    }
    entry = { count: 0, resetAt: now + WINDOW_MS };
    clients.set(clientKey, entry);
  }

  entry.count += 1;
  if (entry.count > MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      success: false,
      error: 'Too many requests. Please retry later.',
      requestId: req.context?.requestId,
    });
    return;
  }

  next();
}
