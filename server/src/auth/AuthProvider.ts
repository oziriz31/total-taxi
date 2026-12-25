// The auth seam (constitution II). Today only the local email+password strategy
// is implemented; the platform's shared identity/SSO module can later provide an
// alternative `AuthProvider` without changing routes or middleware.

export interface AuthProvider {
  /**
   * Verify a credential pair. Resolves to the matching employee id, or null for
   * any failure (unknown email, wrong password, disabled account) — callers must
   * not distinguish the reasons to the client.
   */
  verifyCredentials(email: string, password: string): Promise<{ employeeId: string } | null>;

  // Reserved for a future OIDC/SSO strategy:
  // beginSso?(): Promise<{ redirectUrl: string; state: string }>;
  // completeSso?(params: Record<string, string>): Promise<{ employeeId: string } | null>;
}

let active: AuthProvider | null = null;

export function setAuthProvider(provider: AuthProvider) {
  active = provider;
}

export function getAuthProvider(): AuthProvider {
  if (!active) throw new Error("No AuthProvider configured — call setAuthProvider() at startup");
  return active;
}
