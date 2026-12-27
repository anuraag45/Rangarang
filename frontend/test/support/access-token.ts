function base64url(value: object): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * A token shaped like the API's HS256 JWT: { sub, role, iat, exp }. The browser never
 * verifies signatures, so the signature segment is a fixed placeholder.
 */
export function fakeAccessToken(claims: { sub: string; role: 'user' | 'admin'; expiresInSeconds?: number }) {
  const now = Math.floor(Date.now() / 1000);
  return [
    base64url({ alg: 'HS256' }),
    base64url({ sub: claims.sub, role: claims.role, iat: now, exp: now + (claims.expiresInSeconds ?? 3600) }),
    'test-signature',
  ].join('.');
}
