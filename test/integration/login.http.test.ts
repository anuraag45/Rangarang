import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { jwtVerify } from 'jose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { TEST_JWT_SECRET } from '../support/test-auth.js';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertAdmin } from '../support/test-users.js';

const PASSWORD = 'correct-horse-battery';

/** Both login failures must look identical, so callers can't tell which part was wrong. */
const INVALID_CREDENTIALS_BODY = {
  error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' },
};

describe('POST /api/auth/login', () => {
  const client = useTransactionalTestDatabase();

  function buildApp() {
    return buildTestApp(client);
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

  it('authenticates an existing user with a long password without changing the stored hash', async () => {
    const email = `legacy.${randomUUID()}@example.com`;
    const password = '🎟'.repeat(19);
    const hash = await bcrypt.hash(password, 4);
    await client.query('INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
      ['Existing account', email, hash]);

    const response = await request(buildApp()).post('/api/auth/login').send({ email, password });

    expect(response.status).toBe(200);
    const { rows } = await client.query('SELECT password_hash FROM users WHERE email = $1', [email]);
    expect(rows).toEqual([{ password_hash: hash }]);
  });

  it('rejects an unknown email with the same 401 as a wrong password', async () => {
    const app = buildApp();

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: `nobody.${randomUUID()}@example.com`, password: PASSWORD });

    expect(response.status).toBe(401);
    expect(response.body).toEqual(INVALID_CREDENTIALS_BODY);
  });

  async function roleClaimOf(accessToken: string) {
    const { payload } = await jwtVerify(accessToken, new TextEncoder().encode(TEST_JWT_SECRET), {
      algorithms: ['HS256'],
    });
    return payload.role;
  }

  it('signs a "user" role claim for a registered user', async () => {
    const app = buildApp();
    const registered = await registerUser(app);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: `asha.${registered.uniquePart}@example.com`, password: PASSWORD });

    expect(response.status).toBe(200);
    expect(await roleClaimOf(response.body.accessToken)).toBe('user');
  });

  it('signs an "admin" role claim for an admin stored in the database', async () => {
    const app = buildApp();
    const admin = await insertAdmin(client, PASSWORD);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: admin.email, password: PASSWORD });

    expect(response.status).toBe(200);
    expect(await roleClaimOf(response.body.accessToken)).toBe('admin');
  });

  it.each([
    { description: 'a missing email', field: 'email', body: { password: PASSWORD } },
    { description: 'a missing password', field: 'password', body: { email: 'asha@example.com' } },
    { description: 'a numeric email', field: 'email', body: { email: 42, password: PASSWORD } },
    {
      description: 'an array password',
      field: 'password',
      body: { email: 'asha@example.com', password: [PASSWORD] },
    },
  ])('rejects $description with 400', async ({ field, body }) => {
    const response = await request(buildApp()).post('/api/auth/login').send(body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'VALIDATION_FAILED', message: expect.stringContaining(field) },
    });
  });
});
