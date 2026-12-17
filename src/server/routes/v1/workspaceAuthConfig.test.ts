import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveFirebaseClientConfig } from './workspaceAuthConfig';

test('resolveFirebaseClientConfig prefers environment variables over config file', () => {
  const result = resolveFirebaseClientConfig(
    {
      FIREBASE_API_KEY: 'env-key',
      FIREBASE_PROJECT_ID: 'env-proj',
      FIREBASE_AUTH_DOMAIN: 'env-proj.firebaseapp.com',
      FIREBASE_FIRESTORE_DATABASE_ID: 'ai-studio-db',
      FIREBASE_APP_ID: '1:123:web:abc',
    },
    '/nonexistent/firebase-applet-config.json',
    () => {
      throw new Error('should not read file when env vars are set');
    },
  );

  assert.deepEqual(result, {
    apiKey: 'env-key',
    projectId: 'env-proj',
    authDomain: 'env-proj.firebaseapp.com',
    firestoreDatabaseId: 'ai-studio-db',
    storageBucket: undefined,
    messagingSenderId: undefined,
    appId: '1:123:web:abc',
  });
});

test('resolveFirebaseClientConfig falls back to local config JSON and strips unrelated fields', () => {
  const result = resolveFirebaseClientConfig(
    {},
    '/app/firebase-applet-config.json',
    () =>
      JSON.stringify({
        projectId: 'local-proj',
        apiKey: 'local-key',
        authDomain: 'local-proj.firebaseapp.com',
        firestoreDatabaseId: 'local-db',
        oAuthClientId: 'should-not-be-exposed',
      }),
  );

  assert.deepEqual(result, {
    apiKey: 'local-key',
    projectId: 'local-proj',
    authDomain: 'local-proj.firebaseapp.com',
    firestoreDatabaseId: 'local-db',
    storageBucket: undefined,
    messagingSenderId: undefined,
    appId: undefined,
  });
});

test('resolveFirebaseClientConfig returns null when neither env nor file is present', () => {
  const result = resolveFirebaseClientConfig({}, '/missing.json', () => {
    throw new Error('ENOENT');
  });
  assert.equal(result, null);
});
