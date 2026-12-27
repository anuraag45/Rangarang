const TOKEN_KEY = 'etb.accessToken';

export type Role = 'user' | 'admin';

/** The token's payload, decoded but not verified. Only the server can verify it. */
function claimsOf(token: string): { exp?: unknown; role?: unknown } | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown; role?: unknown };
  } catch {
    return null;
  }
}

/** Seconds since the epoch at which the token expires, or null if it can't be read. */
function expiryOf(token: string): number | null {
  const exp = claimsOf(token)?.exp;
  return typeof exp === 'number' ? exp : null;
}

/**
 * The role the token claims. It only decides what the UI shows; the server checks
 * the signed role on every admin request.
 */
export function roleOf(token: string): Role | null {
  const role = claimsOf(token)?.role;
  return role === 'user' || role === 'admin' ? role : null;
}

/**
 * The stored token, unless it is unreadable or already past its expiry. The server
 * still verifies every token; this only avoids starting with a session known to be dead.
 */
export function readStoredToken(): string | null {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (!token) return null;
  const expiry = expiryOf(token);
  if (expiry === null || expiry * 1000 <= Date.now()) {
    sessionStorage.removeItem(TOKEN_KEY);
    return null;
  }
  return token;
}

export function storeToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}
