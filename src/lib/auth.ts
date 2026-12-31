/**
 * Legacy Cloud107 local-token authentication has been retired.
 *
 * Browser identity is provided by Firebase Authentication. API requests must
 * use Firebase-issued ID tokens; this module intentionally creates no local
 * identity and never manufactures bearer credentials.
 */
export interface Cloud107User {
  uid: string;
  email: string;
  displayName?: string;
  roles: string[];
  token: string;
  credentialType: 'webauthn' | 'local_operator' | 'service_key';
  createdAt: number;
}

type AuthStateListener = (user: Cloud107User | null) => void;

class Cloud107Auth {
  private readonly listeners = new Set<AuthStateListener>();

  get currentUser(): Cloud107User | null {
    return null;
  }

  async getIdToken(): Promise<string> {
    throw new Error('Legacy local tokens are disabled. Use Firebase Authentication.');
  }

  onAuthStateChanged(callback: AuthStateListener): () => void {
    callback(null);
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  async signInWithWebAuthn(_username: string): Promise<Cloud107User> {
    throw new Error('WebAuthn is not implemented. Use the configured Firebase Authentication provider.');
  }

  async signInAsLocalOperator(): Promise<Cloud107User> {
    throw new Error('Automatic local operator authentication is disabled. Configure an authenticated identity provider.');
  }

  async signOut(): Promise<void> {
    for (const listener of this.listeners) listener(null);
  }
}

export const auth = new Cloud107Auth();
