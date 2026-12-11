import { storeToken } from '../../src/session/token-storage';
import { fakeAccessToken } from './access-token';

/** Starts a test with a live session, as if the user had signed in earlier in this tab. */
export function signedInAs(claims: { sub: string; role: 'user' | 'admin' }): string {
  const accessToken = fakeAccessToken(claims);
  storeToken(accessToken);
  return accessToken;
}
