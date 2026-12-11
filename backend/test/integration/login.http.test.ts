import { randomUUID } from 'node:crypto';
import { jwtVerify } from 'jose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';
import { TEST_JWT_SECRET } from '../support/test-auth.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';

const PASSWORD = 'correct-horse-battery';

/** Both login failures must look identical, so callers can't tell which part was wrong. */
const INVALID_CREDENTIALS_BODY = {
  error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' },
};

describe('POST /api/auth/login', () => {
  const client = useTransactionalTestDatabase();

  function buildApp() {
    return createApp({ users: new PostgresUserRepository(client), jwtSecret: TEST_JWT_SECRET });
  }

  /** Registers a fresh user through the real endpoint and returns its public fields. */
  async function registerUser(app: ReturnType<typeof buildApp>) {
    const uniquePart = randomUUID();
    const response = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Asha Rao', email: `asha.${uniquePart}@example.com`, password: PASSWORD });
    expect(response.status).toBe(201);
    return { id: response.body.id as string, uniquePart };
  }

  it('returns a signed access token for valid credentials, ignoring email case and spaces', async () => {
    const app = buildApp();
    const registered = await registerUser(app);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: `  ASHA.${registered.uniquePart}@Example.COM  `, password: PASSWORD });

    expect(response.status).toBe(200);
    // Check the shape by key and type only, so a failure never prints the token itself.
    expect(Object.keys(response.body)).toEqual(['accessToken']);
    expect(typeof response.body.accessToken).toBe('string');

    const { payload } = await jwtVerify(
      response.body.accessToken,
      new TextEncoder().encode(TEST_JWT_SECRET),
      { algorithms: ['HS256'] },
    );
    expect(payload.sub).toBe(registered.id);
    expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it('rejects a wrong password with a generic 401 and no token', async () => {
    const app = buildApp();
    const registered = await registerUser(app);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: `asha.${registered.uniquePart}@example.com`, password: 'not-the-right-password' });

    expect(response.status).toBe(401);
    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
  });

  it('rejects an unknown email with the same 401 as a wrong password', async () => {
    const app = buildApp();

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: `nobody.${randomUUID()}@example.com`, password: PASSWORD });

    expect(response.status).toBe(401);
    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
  });
});
