import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { ensureFirebaseServices } from './firebase';

// Request only file-scoped access. Gmail, Drive-wide, script, and sharing scopes
// are not required by the current Cloud107 workspace integration.
export const WORKSPACE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

interface CachedWorkspaceToken {
  uid: string;
  accessToken: string;
  expiresAt: number;
}

const ACCESS_TOKEN_TTL_MS = 50 * 60 * 1000;
let firebaseAuth: Auth | null = null;
const provider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) provider.addScope(scope);

// Access tokens remain memory-only, are bound to the Firebase UID, and expire
// conservatively before Google's normal OAuth access-token lifetime.
let isSigningIn = false;
let cachedAccessToken: CachedWorkspaceToken | null = null;

function getValidCachedToken(uid: string, now = Date.now()): string | null {
  if (
    !cachedAccessToken ||
    cachedAccessToken.uid !== uid ||
    cachedAccessToken.expiresAt <= now
  ) {
    cachedAccessToken = null;
    return null;
  }
  return cachedAccessToken.accessToken;
}

async function ensureFirebaseAuth(): Promise<Auth> {
  if (firebaseAuth) return firebaseAuth;
  const { auth } = await ensureFirebaseServices();
  firebaseAuth = auth;
  return firebaseAuth;
}

export function initWorkspaceAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
): () => void {
  let cancelled = false;
  let unsubscribe: (() => void) | null = null;

  void ensureFirebaseAuth()
    .then((authInstance) => {
      if (cancelled) return;
      unsubscribe = onAuthStateChanged(authInstance, (user: User | null) => {
        if (cancelled) return;
        if (user) {
          const token = getValidCachedToken(user.uid);
          if (token) {
            onAuthSuccess?.(user, token);
          } else if (!isSigningIn) {
            cachedAccessToken = null;
            onAuthFailure?.();
          }
        } else {
          cachedAccessToken = null;
          onAuthFailure?.();
        }
      });
    })
    .catch(() => {
      if (!cancelled) onAuthFailure?.();
    });

  return () => {
    cancelled = true;
    unsubscribe?.();
  };
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  const authInstance = firebaseAuth ?? (await ensureFirebaseAuth());
  try {
    isSigningIn = true;
    const result = await signInWithPopup(authInstance, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Workspace access token from sign-in.');
    }
    const accessToken = credential.accessToken;
    cachedAccessToken = {
      uid: result.user.uid,
      accessToken,
      expiresAt: Date.now() + ACCESS_TOKEN_TTL_MS,
    };
    return { user: result.user, accessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function getWorkspaceAccessToken(): Promise<string | null> {
  const authInstance = firebaseAuth ?? (await ensureFirebaseAuth());
  const user = authInstance.currentUser;
  if (!user) {
    cachedAccessToken = null;
    return null;
  }
  return getValidCachedToken(user.uid);
}

export async function googleSignOut(): Promise<void> {
  const authInstance = firebaseAuth ?? (await ensureFirebaseAuth());
  cachedAccessToken = null;
  await signOut(authInstance);
}
