import { createContext, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { auth, Cloud107User } from '../lib/auth';
import {
  ensureUserProfile,
  signInWithGoogle,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../lib/firebase';

export interface FirebaseAuthContextValue {
  firebaseReady: boolean;
  firebaseUser: User | null;
  firebaseConfigured: boolean;
  firebaseError: string | null;
  projectId: string | null;
  firestoreDatabaseId: string | null;
  signInBusy: boolean;
  signInError: string | null;
  signInWithGoogle: () => Promise<User | null>;
  signOutFirebase: () => Promise<void>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [, setUser] = useState<Cloud107User | null>(null);
  const [loading, setLoading] = useState(true);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseConfigured, setFirebaseConfigured] = useState(false);
  const [firebaseError, setFirebaseError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [firestoreDatabaseId, setFirestoreDatabaseId] = useState<string | null>(null);
  const [signInBusy, setSignInBusy] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((currentUser) => {
      if (currentUser) {
        setUser(currentUser);
        setLoading(false);
      } else {
        // Automatically establish self-hosted operator session
        auth
          .signInAsLocalOperator()
          .then((op) => {
            setUser(op);
            setLoading(false);
          })
          .catch(() => {
            setLoading(false);
          });
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((state) => {
      setFirebaseReady(state.ready);
      setFirebaseUser(state.user);
      setFirebaseConfigured(state.configured);
      setProjectId(state.projectId);
      setFirestoreDatabaseId(state.firestoreDatabaseId);
      setFirebaseError(state.error);
      if (state.user) {
        void ensureUserProfile(state.user).catch((err) => {
          setSignInError(err instanceof Error ? err.message : 'Failed to sync operator profile.');
        });
      }
    });

    return () => unsubscribe();
  }, []);

  const handleSignInWithGoogle = async (): Promise<User | null> => {
    setSignInBusy(true);
    setSignInError(null);
    try {
      const user = await signInWithGoogle();
      return user;
    } catch (error) {
      setSignInError(error instanceof Error ? error.message : 'Google sign-in failed.');
      return null;
    } finally {
      setSignInBusy(false);
    }
  };

  const handleSignOutFirebase = async (): Promise<void> => {
    setSignInError(null);
    await signOutFirebase();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center text-white">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-neutral-400 font-medium">Connecting to Cloud107 Node...</p>
        </div>
      </div>
    );
  }

  return (
    <FirebaseAuthContext.Provider
      value={{
        firebaseReady,
        firebaseUser,
        firebaseConfigured,
        firebaseError,
        projectId,
        firestoreDatabaseId,
        signInBusy,
        signInError,
        signInWithGoogle: handleSignInWithGoogle,
        signOutFirebase: handleSignOutFirebase,
      }}
    >
      {children}
    </FirebaseAuthContext.Provider>
  );
}

export function useFirebaseAuth() {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used within an AuthProvider');
  }
  return ctx;
}
