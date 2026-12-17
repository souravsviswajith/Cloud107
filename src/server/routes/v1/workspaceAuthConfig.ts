import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

export function resolveFirebaseClientConfig(
  env: NodeJS.ProcessEnv = process.env,
  configPath: string = path.join(process.cwd(), 'firebase-applet-config.json'),
  readFile: (targetPath: string) => string = (targetPath) => fs.readFileSync(targetPath, 'utf8'),
): FirebaseClientConfig | null {
  const envApiKey = env.FIREBASE_API_KEY?.trim() || env.VITE_FIREBASE_API_KEY?.trim();
  const envProjectId = env.FIREBASE_PROJECT_ID?.trim() || env.VITE_FIREBASE_PROJECT_ID?.trim();

  if (envApiKey && envProjectId) {
    return {
      apiKey: envApiKey,
      projectId: envProjectId,
      authDomain:
        env.FIREBASE_AUTH_DOMAIN?.trim() ||
        env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ||
        `${envProjectId}.firebaseapp.com`,
      firestoreDatabaseId:
        env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
        env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
        undefined,
      storageBucket:
        env.FIREBASE_STORAGE_BUCKET?.trim() ||
        env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ||
        undefined,
      messagingSenderId:
        env.FIREBASE_MESSAGING_SENDER_ID?.trim() ||
        env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
        undefined,
      appId: env.FIREBASE_APP_ID?.trim() || env.VITE_FIREBASE_APP_ID?.trim() || undefined,
    };
  }

  try {
    const raw = readFile(configPath);
    const parsed = JSON.parse(raw) as Partial<FirebaseClientConfig>;
    if (parsed.apiKey?.trim() && parsed.projectId?.trim()) {
      return {
        apiKey: parsed.apiKey.trim(),
        projectId: parsed.projectId.trim(),
        authDomain: parsed.authDomain?.trim() || `${parsed.projectId.trim()}.firebaseapp.com`,
        firestoreDatabaseId: parsed.firestoreDatabaseId?.trim() || undefined,
        storageBucket: parsed.storageBucket?.trim() || undefined,
        messagingSenderId: parsed.messagingSenderId?.trim() || undefined,
        appId: parsed.appId?.trim() || undefined,
      };
    }
  } catch {
    // Config file is optional and gitignored in open-source clones.
  }

  return null;
}

export const workspaceAuthRouter = Router();

workspaceAuthRouter.get('/config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const config = resolveFirebaseClientConfig();
  if (!config) {
    res.status(404).json({
      success: false,
      error:
        'Firebase client configuration is not set. Configure FIREBASE_* environment variables or provide a local firebase-applet-config.json file.',
    });
    return;
  }

  res.json({
    success: true,
    data: config,
  });
});
