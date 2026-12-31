import type { RequestContext } from './requestContext';

declare module 'express-serve-static-core' {
  interface Request {
    id: string;
    context: RequestContext;
    user?: {
      uid: string;
      email?: string;
    };
  }
}

export {};
