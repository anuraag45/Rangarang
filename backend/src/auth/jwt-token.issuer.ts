import { SignJWT } from 'jose';
import type { TokenIssuer, UserCredentials } from './auth.service.js';

const ACCESS_TOKEN_LIFETIME = '1h';

/** Issues HS256-signed access tokens. Neither the secret nor the tokens are logged. */
export class JwtTokenIssuer implements TokenIssuer {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  issue(user: Pick<UserCredentials, 'id' | 'role'>): Promise<string> {
    return new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setExpirationTime(ACCESS_TOKEN_LIFETIME)
      .sign(this.key);
  }
}
