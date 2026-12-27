import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { createApiClient, type ApiClient } from '../api/client';
import { BookingRecoveryProvider } from '../bookings/recovery';
import { clearStoredToken, readStoredToken, roleOf, storeToken, type Role } from './token-storage';

interface Session {
  signedIn: boolean;
  /** The role the session's token claims, for deciding what to show. Null when signed out. */
  role: Role | null;
  /** True after the server rejected the session, until the next sign-in. */
  expired: boolean;
  signIn(token: string): void;
  signOut(): void;
  api: ApiClient;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState(readStoredToken);
  const [expired, setExpired] = useState(false);

  const signIn = useCallback((newToken: string) => {
    storeToken(newToken);
    setToken(newToken);
    setExpired(false);
  }, []);

  const signOut = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setExpired(false);
  }, []);

  const expire = useCallback(() => {
    clearStoredToken();
    setToken(null);
    setExpired(true);
  }, []);

  const api = useMemo(() => createApiClient({ token, onUnauthenticated: expire }), [token, expire]);

  const value = useMemo(
    () => ({ signedIn: token !== null, role: token ? roleOf(token) : null, expired, signIn, signOut, api }),
    [token, expired, signIn, signOut, api],
  );
  return (
    <SessionContext.Provider value={value}>
      <BookingRecoveryProvider key={token}>{children}</BookingRecoveryProvider>
    </SessionContext.Provider>
  );
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return session;
}
