import crypto from 'node:crypto';
import { logger } from '../utils/logger';
import { ApiError, ErrorCode } from '../errors/ApiError';

export interface DecodedCloud107Token {
  uid: string;
  email?: string;
  roles: string[];
  auth_time: number;
  iss: string;
  [key: string]: unknown;
}

interface FirebaseTokenHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface FirebaseTokenPayload {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
}

interface CertificateCache {
  certificates: Record<string, string>;
  expiresAt: number;
}

const CERTIFICATE_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_SECONDS = 60;
const MAX_TOKEN_LENGTH = 16_384;
const MAX_TOKEN_LIFETIME_SECONDS = 3_600;
const MAX_CERTIFICATE_RESPONSE_BYTES = 64 * 1024;
let certificateCache: CertificateCache | null = null;

/**
 * Verifies Firebase Authentication ID tokens using Google's published
 * Secure Token signing certificates. No unsigned local/development token
 * formats are accepted by this server.
 *
 * Production deployments should prefer Firebase Admin SDK verifyIdToken()
 * when a service identity can be provisioned securely. This verifier exists
 * for self-hosted deployments that intentionally avoid service-account keys.
 */
export class AuthenticationService {
  async verifyToken(token: string): Promise<DecodedCloud107Token> {
    try {
      if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
        throw new Error('Invalid token length');
      }

      const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
      if (!projectId) {
        throw new ApiError(
          'Authentication is not configured on this server',
          503,
          ErrorCode.SYSTEM_ERROR,
        );
      }

      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT structure');

      const [encodedHeader, encodedPayload, encodedSignature] = parts;
      if (!/^[A-Za-z0-9_-]+$/.test(encodedSignature)) {
        throw new Error('Invalid signature encoding');
      }

      const header = this.decodeJson<FirebaseTokenHeader>(encodedHeader);
      const payload = this.decodeJson<FirebaseTokenPayload>(encodedPayload);

      if (
        header.alg !== 'RS256' ||
        (header.typ !== undefined && header.typ !== 'JWT') ||
        typeof header.kid !== 'string' ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(header.kid)
      ) {
        throw new Error('Unsupported token algorithm or invalid key ID');
      }

      const now = Math.floor(Date.now() / 1000);
      const expectedIssuer = `https://securetoken.google.com/${projectId}`;
      const exp = payload.exp;
      const iat = payload.iat;
      const authTime = payload.auth_time;

      if (
        payload.aud !== projectId ||
        payload.iss !== expectedIssuer ||
        typeof payload.sub !== 'string' ||
        payload.sub.length === 0 ||
        payload.sub.length > 128 ||
        !Number.isSafeInteger(exp) ||
        !Number.isSafeInteger(iat) ||
        !Number.isSafeInteger(authTime) ||
        (exp as number) <= now - CLOCK_SKEW_SECONDS ||
        (iat as number) > now + CLOCK_SKEW_SECONDS ||
        (authTime as number) > now + CLOCK_SKEW_SECONDS ||
        (authTime as number) > (iat as number) + CLOCK_SKEW_SECONDS ||
        (iat as number) > (exp as number) ||
        (exp as number) - (iat as number) > MAX_TOKEN_LIFETIME_SECONDS ||
        (typeof payload.email === 'string' && payload.email.length > 320)
      ) {
        throw new Error('Token claims are invalid or expired');
      }

      let certificates: Record<string, string>;
      try {
        certificates = await this.getCertificates();
      } catch {
        throw new ApiError(
          'Authentication provider is temporarily unavailable',
          503,
          ErrorCode.SYSTEM_ERROR,
        );
      }
      const certificate = certificates[header.kid];
      if (typeof certificate !== 'string' || certificate.length === 0 || certificate.length > 16_384) {
        throw new Error('Unknown or invalid signing certificate');
      }

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${encodedHeader}.${encodedPayload}`);
      verifier.end();

      const signature = Buffer.from(encodedSignature, 'base64url');
      if (signature.length === 0 || !verifier.verify(certificate, signature)) {
        throw new Error('Invalid token signature');
      }

      return {
        uid: payload.sub,
        ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
        roles: ['operator'],
        auth_time: authTime as number,
        iss: payload.iss,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logger.warn('Firebase ID token verification failed', {
        reason: error instanceof Error ? error.message : 'Unknown verification error',
      });
      throw new ApiError('Unauthorized: Invalid or expired token', 401, ErrorCode.AUTHENTICATION_FAILED);
    }
  }

  private decodeJson<T>(value: string): T {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid base64url encoding');
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid JWT JSON object');
    }
    return parsed as T;
  }

  private async getCertificates(): Promise<Record<string, string>> {
    if (certificateCache && certificateCache.expiresAt > Date.now()) {
      return certificateCache.certificates;
    }

    const response = await fetch(CERTIFICATE_URL, {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error('Unable to retrieve Firebase signing certificates');

    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_CERTIFICATE_RESPONSE_BYTES) {
      throw new Error('Firebase signing certificate response is too large');
    }
    const rawBody = await response.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_CERTIFICATE_RESPONSE_BYTES) {
      throw new Error('Firebase signing certificate response is too large');
    }

    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Firebase signing certificate response is invalid');
    }

    const certificates: Record<string, string> = {};
    for (const [keyId, certificate] of Object.entries(parsed)) {
      if (
        !/^[A-Za-z0-9_-]{1,128}$/.test(keyId) ||
        typeof certificate !== 'string' ||
        certificate.length === 0 ||
        certificate.length > 16_384
      ) {
        throw new Error('Firebase signing certificate response contains an invalid entry');
      }
      certificates[keyId] = certificate;
    }
    if (Object.keys(certificates).length === 0) {
      throw new Error('Firebase signing certificate response is empty');
    }

    const cacheControl = response.headers.get('cache-control') || '';
    const maxAgeMatch = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 300;
    certificateCache = {
      certificates,
      expiresAt: Date.now() + Math.max(0, Math.min(maxAgeSeconds, 3_600)) * 1000,
    };
    return certificates;
  }
}
