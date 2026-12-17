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
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore';
import {
  isValidBlueprintId,
  MAX_ACTION_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_EMAIL_LENGTH,
  MAX_TARGET_LENGTH,
  sanitizeBoundedString,
  validateWorkspaceProfileInput,
  type WorkspaceProfileInput,
  type WorkspaceProfileStatus,
  type WorkspaceRegion,
} from './firebaseValidation';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface RuntimeFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export interface CloudWorkspaceProfile {
  id: string;
  ownerId: string;
  name: string;
  region: WorkspaceRegion;
  cpuCores: number;
  memoryGb: number;
  notes: string;
  status: WorkspaceProfileStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CloudActivityLog {
  id: string;
  ownerId: string;
  action: string;
  target: string;
  status: 'Completed' | 'Running' | 'Failed';
  createdAtMs: number;
}

interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  config: RuntimeFirebaseConfig;
}

let cachedServices: FirebaseServices | null = null;
let initPromise: Promise<FirebaseServices> | null = null;
let connectionTested = false;

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function readBuildTimeConfig(): RuntimeFirebaseConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (!apiKey || !projectId) {
    return null;
  }
  return {
    apiKey,
    projectId,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || `${projectId}.firebaseapp.com`,
    firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() || undefined,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || undefined,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || undefined,
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || undefined,
  };
}

export async function fetchFirebaseRuntimeConfig(): Promise<RuntimeFirebaseConfig> {
  const envConfig = readBuildTimeConfig();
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
        'Firebase client configuration is not set. Configure FIREBASE_* environment variables or add firebase-applet-config.json on the server.',
    );
  }

  return payload.data;
}

async function testConnection(db: Firestore): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function ensureFirebaseServices(): Promise<FirebaseServices> {
  if (cachedServices) {
    return cachedServices;
  }
  if (!initPromise) {
    initPromise = (async () => {
      const config = await fetchFirebaseRuntimeConfig();
      const app = getApps().length ? getApp() : initializeApp(config);
      const auth = getAuth(app);
      const db = config.firestoreDatabaseId
        ? getFirestore(app, config.firestoreDatabaseId)
        : getFirestore(app);

      await testConnection(db);

      cachedServices = { app, auth, db, config };
      return cachedServices;
    })().catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = cachedServices?.auth.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const inFlightProfileSync = new Map<string, Promise<void>>();
const syncedProfileKeys = new Map<string, string>();

export async function signInWithGoogle(): Promise<User> {
  const { auth } = await ensureFirebaseServices();
  const result = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  const { auth } = await ensureFirebaseServices();
  const uid = auth.currentUser?.uid;
  await signOut(auth);
  if (uid) {
    syncedProfileKeys.delete(uid);
  }
}

export function subscribeFirebaseAuth(
  onUpdate: (state: {
    ready: boolean;
    user: User | null;
    configured: boolean;
    projectId: string | null;
    firestoreDatabaseId: string | null;
    error: string | null;
  }) => void,
): () => void {
  let cancelled = false;
  let unsubscribeAuth: (() => void) | null = null;

  void ensureFirebaseServices()
    .then(({ auth, config }) => {
      if (cancelled) return;
      unsubscribeAuth = onAuthStateChanged(auth, (user) => {
        if (cancelled) return;
        onUpdate({
          ready: true,
          user,
          configured: true,
          projectId: config.projectId,
          firestoreDatabaseId: config.firestoreDatabaseId ?? '(default)',
          error: null,
        });
      });
    })
    .catch((error) => {
      if (cancelled) return;
      onUpdate({
        ready: true,
        user: null,
        configured: false,
        projectId: null,
        firestoreDatabaseId: null,
        error: error instanceof Error ? error.message : 'Firebase is not configured.',
      });
    });

  return () => {
    cancelled = true;
    unsubscribeAuth?.();
  };
}

function toEpochMs(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis();
  }
  return Date.now();
}

export async function ensureUserProfile(user: User): Promise<void> {
  if (!isValidBlueprintId(user.uid)) {
    throw new Error('Invalid Firebase user ID.');
  }
  const email = sanitizeBoundedString(user.email || 'operator@cloud107.local', MAX_EMAIL_LENGTH);
  const displayName = sanitizeBoundedString(
    user.displayName || email.split('@')[0] || 'Cloud107 Operator',
    MAX_DISPLAY_NAME_LENGTH,
  );
  const syncKey = `${user.uid}:${email}:${displayName}`;
  if (syncedProfileKeys.get(user.uid) === syncKey) {
    return;
  }

  const existingInFlight = inFlightProfileSync.get(user.uid);
  if (existingInFlight) {
    return existingInFlight;
  }

  const syncPromise = (async () => {
    const { db } = await ensureFirebaseServices();
    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);

    let snapshot;
    try {
      snapshot = await getDoc(userRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, userPath);
    }

    if (!snapshot.exists()) {
      try {
        await setDoc(userRef, {
          uid: user.uid,
          email,
          displayName,
          role: 'operator',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, userPath);
      }
    } else {
      const existingData = snapshot.data();
      if (existingData.email !== email || existingData.displayName !== displayName) {
        try {
          await updateDoc(userRef, {
            email,
            displayName,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, userPath);
        }
      }
    }

    syncedProfileKeys.set(user.uid, syncKey);
  })().finally(() => {
    inFlightProfileSync.delete(user.uid);
  });

  inFlightProfileSync.set(user.uid, syncPromise);
  return syncPromise;
}

export async function listWorkspaceProfiles(uid: string): Promise<CloudWorkspaceProfile[]> {
  if (!isValidBlueprintId(uid)) return [];
  const { db } = await ensureFirebaseServices();
  const path = `users/${uid}/workspaces`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map((item) => {
        const data = item.data();
        return {
          id: String(data.id ?? item.id),
          ownerId: String(data.ownerId ?? uid),
          name: String(data.name ?? 'Workspace'),
          region: (data.region as WorkspaceRegion) ?? 'asia-south1',
          cpuCores: Number(data.cpuCores ?? 2),
          memoryGb: Number(data.memoryGb ?? 8),
          notes: String(data.notes ?? ''),
          status: (data.status as WorkspaceProfileStatus) ?? 'ready',
          createdAtMs: toEpochMs(data.createdAt),
          updatedAtMs: toEpochMs(data.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createWorkspaceProfile(
  uid: string,
  rawInput: WorkspaceProfileInput,
): Promise<string> {
  if (!isValidBlueprintId(uid)) {
    throw new Error('Invalid owner UID.');
  }
  const validation = validateWorkspaceProfileInput(rawInput);
  if (!validation.valid || !validation.value) {
    throw new Error(validation.error || 'Invalid workspace profile input.');
  }
  const { auth, db } = await ensureFirebaseServices();
  if (auth.currentUser?.uid === uid) {
    await ensureUserProfile(auth.currentUser);
  }
  const workspaceId = `ws-${crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
  const path = `users/${uid}/workspaces/${workspaceId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'workspaces', workspaceId), {
      id: workspaceId,
      ownerId: uid,
      name: validation.value.name,
      region: validation.value.region,
      cpuCores: validation.value.cpuCores,
      memoryGb: validation.value.memoryGb,
      notes: validation.value.notes,
      status: 'ready',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return workspaceId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWorkspaceProfileConfig(
  uid: string,
  workspaceId: string,
  rawInput: WorkspaceProfileInput,
): Promise<void> {
  if (!isValidBlueprintId(uid) || !isValidBlueprintId(workspaceId)) {
    throw new Error('Invalid workspace identifier.');
  }
  const validation = validateWorkspaceProfileInput(rawInput);
  if (!validation.valid || !validation.value) {
    throw new Error(validation.error || 'Invalid workspace profile input.');
  }
  const { db } = await ensureFirebaseServices();
  const path = `users/${uid}/workspaces/${workspaceId}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'workspaces', workspaceId), {
      name: validation.value.name,
      region: validation.value.region,
      cpuCores: validation.value.cpuCores,
      memoryGb: validation.value.memoryGb,
      notes: validation.value.notes,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateWorkspaceProfileStatus(
  uid: string,
  workspaceId: string,
  status: WorkspaceProfileStatus,
): Promise<void> {
  if (!isValidBlueprintId(uid) || !isValidBlueprintId(workspaceId)) {
    throw new Error('Invalid workspace identifier.');
  }
  const { db } = await ensureFirebaseServices();
  const path = `users/${uid}/workspaces/${workspaceId}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'workspaces', workspaceId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWorkspaceProfile(uid: string, workspaceId: string): Promise<void> {
  if (!isValidBlueprintId(uid) || !isValidBlueprintId(workspaceId)) {
    throw new Error('Invalid workspace identifier.');
  }
  const { db } = await ensureFirebaseServices();
  const path = `users/${uid}/workspaces/${workspaceId}`;

  try {
    await deleteDoc(doc(db, 'users', uid, 'workspaces', workspaceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listActivityLogs(uid: string): Promise<CloudActivityLog[]> {
  if (!isValidBlueprintId(uid)) return [];
  const { db } = await ensureFirebaseServices();
  const path = `users/${uid}/activity`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map((item) => {
        const data = item.data();
        return {
          id: String(data.id ?? item.id),
          ownerId: String(data.ownerId ?? uid),
          action: String(data.action ?? ''),
          target: String(data.target ?? ''),
          status: (data.status as 'Completed' | 'Running' | 'Failed') ?? 'Completed',
          createdAtMs: toEpochMs(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function recordActivityLog(
  uid: string,
  action: string,
  target: string,
  status: 'Completed' | 'Running' | 'Failed',
): Promise<void> {
  if (!isValidBlueprintId(uid)) return;
  const { auth, db } = await ensureFirebaseServices();
  if (auth.currentUser?.uid === uid) {
    await ensureUserProfile(auth.currentUser);
  }
  const activityId = `act-${crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
  const path = `users/${uid}/activity/${activityId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'activity', activityId), {
      id: activityId,
      ownerId: uid,
      action: sanitizeBoundedString(action || 'Workspace event', MAX_ACTION_LENGTH),
      target: sanitizeBoundedString(target || 'System', MAX_TARGET_LENGTH),
      status,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
