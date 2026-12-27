import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';

describe('POST /api/auth/register', () => {
  // One client shared by the app and the assertions, so every write
  // happens inside the test's transaction and is rolled back afterwards.
  const client = useTransactionalTestDatabase();

  it('creates a user and returns only its public fields', async () => {
    const app = buildTestApp(client);
    const uniquePart = randomUUID();
    const password = 'correct-horse-battery';

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Asha Rao',
        email: `  Asha.${uniquePart}@Example.COM  `,
        password,
      });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String),
      name: 'Asha Rao',
      email: `asha.${uniquePart}@example.com`,
      role: 'user',
    });

    const { rows } = await client.query<{ email: string; password_hash: string }>(
      'SELECT email, password_hash FROM users WHERE id = $1',
      [response.body.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.email).toBe(response.body.email);
    expect(await bcrypt.compare(password, rows[0]?.password_hash ?? '')).toBe(true);
  });

  it('rejects an email that is already registered, ignoring case and surrounding spaces', async () => {
    const app = buildTestApp(client);
    const uniquePart = randomUUID();

    const first = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Asha Rao', email: `asha.${uniquePart}@example.com`, password: 'correct-horse-battery' });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Another Asha',
        email: `  ASHA.${uniquePart}@Example.COM  `,
        password: 'another-long-password',
      });

    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      error: { code: 'EMAIL_ALREADY_REGISTERED', message: 'Email is already registered' },
    });
  });

  it.each([
    ['71 ASCII bytes', 'a'.repeat(71), 201],
    ['72 ASCII bytes', 'a'.repeat(72), 201],
    ['73 ASCII bytes', 'a'.repeat(73), 400],
    ['71 UTF-8 bytes', 'é'.repeat(35) + 'a', 201],
    ['72 UTF-8 bytes', '🎟'.repeat(18), 201],
    ['73 UTF-8 bytes', '🎟'.repeat(18) + 'a', 400],
  ])('validates a password of %s', async (_description, password, expectedStatus) => {
    const email = `asha.${randomUUID()}@example.com`;
    const response = await request(buildTestApp(client))
      .post('/api/auth/register')
      .send({ name: 'Asha Rao', email, password });

    expect(response.status).toBe(expectedStatus);
    if (expectedStatus === 400) {
      expect(response.body).toEqual({
        error: { code: 'VALIDATION_FAILED', message: expect.stringMatching(/password.*72 bytes.*UTF-8/i) },
      });
    }
    const { rowCount } = await client.query('SELECT 1 FROM users WHERE email = $1', [email]);
    expect(rowCount).toBe(expectedStatus === 201 ? 1 : 0);
  });

  it.each([
    { field: 'name', change: { name: '   ' }, description: 'a blank name' },
    { field: 'email', change: { email: 'asha.example.com' }, description: 'a malformed email' },
    { field: 'password', change: { password: 'short77' }, description: 'a 7-character password' },
  ])('rejects $description with 400 and saves nothing', async ({ field, change }) => {
    const app = buildTestApp(client);
    const validRegistration = {
      name: 'Asha Rao',
      email: `asha.${randomUUID()}@example.com`,
      password: 'correct-horse-battery',
    };
    const usersBefore = await countUsers();

    const response = await request(app)
      .post('/api/auth/register')
      .send({ ...validRegistration, ...change });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'VALIDATION_FAILED', message: expect.stringContaining(field) },
    });
    expect(await countUsers()).toBe(usersBefore);
  });

  it('ignores a client-supplied role and registers the user with the "user" role', async () => {
    const app = buildTestApp(client);

    const response = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Asha Rao',
        email: `asha.${randomUUID()}@example.com`,
        password: 'correct-horse-battery',
        role: 'admin',
      });

    expect(response.status).toBe(201);
    expect(response.body.role).toBe('user');

    const { rows } = await client.query<{ role: string }>(
      'SELECT role FROM users WHERE id = $1',
      [response.body.id],
    );
    expect(rows).toEqual([{ role: 'user' }]);
  });

  async function countUsers(): Promise<number> {
    const { rows } = await client.query<{ count: string }>('SELECT count(*) FROM users');
    return Number(rows[0]?.count);
  }
});
