export interface RequestContext {
  correlationId: string;
  requestId: string;
  userId?: string;
  email?: string;
  startTime: number;
  ip?: string;
  userAgent?: string;
}
