import express, { type Request } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cors from 'cors';
import morgan from 'morgan';
import routes from './routes';
import { errorHandler } from './middleware/error';
import { requestContextMiddleware } from './middleware/context';
import { apiRateLimitMiddleware } from './middleware/rateLimit';

export const app = express();

const isProduction = process.env.NODE_ENV === 'production';
const configuredOrigins = (process.env.C107_ALLOWED_ORIGINS || process.env.APP_URL || 'http://localhost:3000')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)
  .map((value) => {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('C107_ALLOWED_ORIGINS entries must use HTTP or HTTPS.');
    }
    return parsed.origin;
  });
const allowedOrigins = new Set(configuredOrigins);

// Request context is initialized before logging, limits, and routing.
app.use(requestContextMiddleware);

morgan.token('id', (req) => (req as Request).context?.correlationId || (req as Request).id);
morgan.token('path', (req) => (req as Request).path);
app.use(
  morgan(':id :method :path :status :res[content-length] - :response-time ms', {
    skip: (req) => !(req.url || '').startsWith('/api'),
  }),
);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        scriptSrc: [
          "'self'",
          ...(isProduction ? [] : ["'unsafe-eval'"]),
          'https://apis.google.com',
          'https://www.gstatic.com',
        ],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: [
          "'self'",
          'https://*.googleapis.com',
          'https://*.firebaseio.com',
          'https://securetoken.googleapis.com',
          'https://identitytoolkit.googleapis.com',
          'wss:',
          ...(isProduction ? [] : ['ws:']),
        ],
        frameSrc: ["'self'", 'https://*.firebaseapp.com', 'https://accounts.google.com'],
        upgradeInsecureRequests: isProduction ? [] : null,
      },
    },
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginEmbedderPolicy: false,
  }),
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Correlation-ID'],
    exposedHeaders: ['X-Correlation-ID', 'X-Request-ID', 'Retry-After'],
    credentials: false,
    maxAge: 600,
  }),
);

app.use(compression());
app.use(express.json({ limit: '1mb', strict: true }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));
app.use('/api', apiRateLimitMiddleware);
app.use('/api', routes);
app.use(errorHandler);
