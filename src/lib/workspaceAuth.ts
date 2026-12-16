import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
] as const;

interface RuntimeFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

let app: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let authInitPromise: Promise<Auth> | null = null;
const provider = new GoogleAuthProvider();

for (const scope of WORKSPACE_SCOPES) {
  provider.addScope(scope);
}

// Keep OAuth access tokens strictly in memory — never persist in localStorage or sessionStorage.
let isSigningIn = false;
let cachedAccessToken: string | null = null;

function readBuildTimeEnvConfig(): RuntimeFirebaseConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (!apiKey || !projectId) {
    return null;
  }
  return {
    apiKey,
    projectId,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || undefined,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || undefined,
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || undefined,
  };
}

async function fetchRuntimeConfig(): Promise<RuntimeFirebaseConfig> {
  const envConfig = readBuildTimeEnvConfig();
  if (envConfig) {
    return envConfig;
  }

  const response = await fetch('/api/v1/workspace-auth/config', {
    cache: 'no-store',
  });
  const payload = (await response.json().catch(() => null)) as {
    success?: boolean;
    data?: RuntimeFirebaseConfig;
    error?: string;
  } | null;

  if (!response.ok || !payload?.success || !payload.data?.apiKey || !payload.data?.projectId) {
    throw new Error(
      payload?.error ||
        'Google Workspace sign-in is not configured. Set FIREBASE_* environment variables or add firebase-applet-config.json on the server.',
    );
  }

  return payload.data;
}

async function ensureFirebaseAuth(): Promise<Auth> {
  if (firebaseAuth) return firebaseAuth;
  if (!authInitPromise) {
    authInitPromise = (async () => {
      const config = await fetchRuntimeConfig();
      app = getApps().length ? getApp() : initializeApp(config);
      firebaseAuth = getAuth(app);
      return firebaseAuth;
    })().catch((error) => {
      authInitPromise = null;
      throw error;
    });
  }
  return authInitPromise;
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
        if (user) {
          if (cachedAccessToken) {
            onAuthSuccess?.(user, cachedAccessToken);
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
      if (!cancelled) {
        onAuthFailure?.();
      }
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
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function getWorkspaceAccessToken(): Promise<string | null> {
  return cachedAccessToken;
}

export async function googleSignOut(): Promise<void> {
  const authInstance = firebaseAuth ?? (await ensureFirebaseAuth());
  await signOut(authInstance);
  cachedAccessToken = null;
}
