import type { SecurityEvent, SecurityDecisionResult } from './security-policy';

export interface SaaSProviderReporter {
  report(event: SecurityEvent, decision: SecurityDecisionResult): Promise<void>;
}

export class HttpSaaSProviderReporter implements SaaSProviderReporter {
  private readonly endpoint: URL;

  constructor(endpoint: string, private readonly token: string) {
    this.endpoint = new URL(endpoint);
    if (this.endpoint.username || this.endpoint.password || this.endpoint.hash) {
      throw new Error('Security reporting endpoint must not contain credentials or a fragment.');
    }
    if (
      this.endpoint.protocol !== 'https:' &&
      !(this.endpoint.protocol === 'http:' && this.endpoint.hostname === '127.0.0.1')
    ) {
      throw new Error('Security reporting endpoint must use HTTPS.');
    }
    if (!token || Buffer.byteLength(token, 'utf8') < 32) {
      throw new Error('Security reporting token must contain at least 32 UTF-8 bytes.');
    }
  }

  async report(event: SecurityEvent, decision: SecurityDecisionResult): Promise<void> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + this.token,
      },
      body: JSON.stringify({ event, decision }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error('Security report failed with HTTP ' + response.status);
    }
  }
}
