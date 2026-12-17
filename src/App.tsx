import { useState } from 'react';
import { LandingPage } from './pages/LandingPage';
import { WorkspaceShell } from './components/WorkspaceShell';
import { ShellProvider } from './contexts/ShellContext';
import { AuthProvider, useFirebaseAuth } from './components/AuthProvider';
import { ErrorBoundary } from './components/ErrorBoundary';

function AppContent() {
  const [isApproved, setIsApproved] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });
  const { firebaseUser, signInWithGoogle } = useFirebaseAuth();

  const handleSignInAndLaunch = async () => {
    if (firebaseUser) {
      setIsApproved(true);
      return;
    }
    const user = await signInWithGoogle();
    if (user) {
      setIsApproved(true);
    }
  };

  if (!isApproved) {
    return (
      <LandingPage
        onLaunch={() => setIsApproved(true)}
        onSignIn={() => void handleSignInAndLaunch()}
      />
    );
  }

  return (
    <ShellProvider>
      <WorkspaceShell />
    </ShellProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ErrorBoundary>
  );
}
