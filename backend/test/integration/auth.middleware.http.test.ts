import { randomBytes, randomUUID } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { SignJWT } from 'jose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createAuthenticate, requireRole } from '../../src/auth/auth.middleware.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';
import { TEST_JWT_SECRET } from '../support/test-auth.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertAdmin } from '../support/test-users.js';

const PASSWORD = 'correct-horse-battery';

/** Every authentication failure looks the same, so callers learn nothing about why. */
const UNAUTHENTICATED_BODY = {
  error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
};
const FORBIDDEN_BODY = {
  error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action' },
};

/** Test-only routes, so the middleware can be checked before any event endpoints exist. */
function buildProtectedApp() {
  const app = express();
  const authenticate = createAuthenticate(TEST_JWT_SECRET);
  const echoCaller: RequestHandler = (_req, res) => {
    res.status(200).json({ user: res.locals.auth ?? null });
  };
  app.get('/test/protected', authenticate, echoCaller);
  app.get('/test/admin', authenticate, requireRole('admin'), echoCaller);
  return app;
}

const testKey = new TextEncoder().encode(TEST_JWT_SECRET);
const nowInSeconds = () => Math.floor(Date.now() / 1000);

function expiredToken() {
  return new SignJWT({ role: 'user' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('1')
    .setIssuedAt(nowInSeconds() - 7200)
    .setExpirationTime(nowInSeconds() - 3600)
    .sign(testKey);
}

function tokenSignedWithAnotherKey() {
  return new SignJWT({ role: 'user' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject('1')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(new TextEncoder().encode(randomBytes(32).toString('base64url')));
}

describe('authentication and authorization middleware', () => {
  const client = useTransactionalTestDatabase();

  function buildAuthApp() {
    return createApp({ users: new PostgresUserRepository(client), jwtSecret: TEST_JWT_SECRET });
  }

  async function logIn(email: string) {
    const response = await request(buildAuthApp())
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });
    expect(response.status).toBe(200);
    return response.body.accessToken as string;
  }

  /** Registers and logs in a regular user through the real endpoints. */
  async function newUserSession() {
    const email = `asha.${randomUUID()}@example.com`;
    const registered = await request(buildAuthApp())
      .post('/api/auth/register')
      .send({ name: 'Asha Rao', email, password: PASSWORD });
    expect(registered.status).toBe(201);
    return { id: registered.body.id as string, accessToken: await logIn(email) };
  }

  async function newAdminSession() {
    const admin = await insertAdmin(client, PASSWORD);
    return { id: admin.id, accessToken: await logIn(admin.email) };
  }

  it.each([
    { description: 'no Authorization header', authorization: async () => undefined },
    { description: 'a malformed bearer token', authorization: async () => 'Bearer not-a-jwt' },
    { description: 'an expired token', authorization: async () => `Bearer ${await expiredToken()}` },
    {
      description: 'a token signed with another key',
      authorization: async () => `Bearer ${await tokenSignedWithAnotherKey()}`,
    },
  ])('rejects $description with 401', async ({ authorization }) => {
    const header = await authorization();
    const call = request(buildProtectedApp()).get('/test/protected');
    const response = await (header === undefined ? call : call.set('Authorization', header));

    expect(response.status).toBe(401);
    expect(response.body).toEqual(UNAUTHENTICATED_BODY);
  });

  it('lets a valid user token through and exposes the caller to the handler', async () => {
    const user = await newUserSession();

    const response = await request(buildProtectedApp())
      .get('/test/protected')
      .set('Authorization', `Bearer ${user.accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: { id: user.id, role: 'user' } });
  });

  it('rejects a regular user on an admin-only route with 403', async () => {
    const user = await newUserSession();

    const response = await request(buildProtectedApp())
      .get('/test/admin')
      .set('Authorization', `Bearer ${user.accessToken}`);

    expect(response.status).toBe(403);
    expect(response.body).toEqual(FORBIDDEN_BODY);
  });

  it('lets an admin through an admin-only route', async () => {
    const admin = await newAdminSession();

    const response = await request(buildProtectedApp())
      .get('/test/admin')
      .set('Authorization', `Bearer ${admin.accessToken}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ user: { id: admin.id, role: 'admin' } });
  });
});
