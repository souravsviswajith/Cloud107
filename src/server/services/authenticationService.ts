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
  email_verified?: boolean;
}

interface CertificateCache {
  certificates: Record<string, string>;
  expiresAt: number;
}

const CERTIFICATE_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_SECONDS = 60;
const MAX_TOKEN_LENGTH = 16_384;
let certificateCache: CertificateCache | null = null;

/**
 * Verifies Firebase Authentication ID tokens using Google's published
 * Secure Token signing certificates. No unsigned local/development token
 * formats are accepted by this server.
 *
 * Firebase project ID must be configured as FIREBASE_PROJECT_ID.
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
      const header = this.decodeJson<FirebaseTokenHeader>(encodedHeader);
      const payload = this.decodeJson<FirebaseTokenPayload>(encodedPayload);

      if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length === 0) {
        throw new Error('Unsupported token algorithm or missing key ID');
      }

      const now = Math.floor(Date.now() / 1000);
      const expectedIssuer = `https://securetoken.google.com/${projectId}`;

      if (
        payload.aud !== projectId ||
        payload.iss !== expectedIssuer ||
        typeof payload.sub !== 'string' ||
        payload.sub.length === 0 ||
        payload.sub.length > 128 ||
        !Number.isInteger(payload.exp) ||
        !Number.isInteger(payload.iat) ||
        !Number.isInteger(payload.auth_time) ||
        (payload.exp as number) <= now - CLOCK_SKEW_SECONDS ||
        (payload.iat as number) > now + CLOCK_SKEW_SECONDS ||
        (payload.auth_time as number) > now + CLOCK_SKEW_SECONDS ||
        (payload.iat as number) > (payload.exp as number)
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
      if (!certificate) throw new Error('Unknown signing key');

      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(`${encodedHeader}.${encodedPayload}`);
      verifier.end();

      const signature = Buffer.from(encodedSignature, 'base64url');
      if (!verifier.verify(certificate, signature)) {
        throw new Error('Invalid token signature');
      }

      return {
        uid: payload.sub,
        ...(typeof payload.email === 'string' ? { email: payload.email } : {}),
        roles: ['operator'],
        auth_time: payload.auth_time as number,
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
    return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as T;
  }

  private async getCertificates(): Promise<Record<string, string>> {
    if (certificateCache && certificateCache.expiresAt > Date.now()) {
      return certificateCache.certificates;
    }

    const response = await fetch(CERTIFICATE_URL, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error('Unable to retrieve Firebase signing certificates');

    const certificates = (await response.json()) as Record<string, string>;
    if (!certificates || typeof certificates !== 'object' || Object.keys(certificates).length === 0) {
      throw new Error('Firebase signing certificate response is invalid');
    }

    const cacheControl = response.headers.get('cache-control') || '';
    const maxAgeMatch = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 300;
    certificateCache = {
      certificates,
      expiresAt: Date.now() + Math.max(60, Math.min(maxAgeSeconds, 3_600)) * 1000,
    };
    return certificates;
  }
}
