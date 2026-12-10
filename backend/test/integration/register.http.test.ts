import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';

// Connection settings come from the standard PG* variables in .env.test.
process.loadEnvFile(fileURLToPath(new URL('../../.env.test', import.meta.url)));

const EXPECTED_DATABASE = 'etb_test';

describe('POST /api/auth/register', () => {
  // One client shared by the app and the assertions, so every write
  // happens inside the test's transaction and is rolled back afterwards.
  const client = new pg.Client();

  beforeAll(async () => {
    await client.connect();

    // Guard: never write to anything except the dedicated test database.
    const { rows } = await client.query<{ name: string }>('SELECT current_database() AS name');
    if (rows[0]?.name !== EXPECTED_DATABASE) {
      throw new Error(
        `Refusing to run: connected to "${rows[0]?.name}", expected "${EXPECTED_DATABASE}"`,
      );
    }
  });

  beforeEach(async () => {
    await client.query('BEGIN');
  });

  afterEach(async () => {
    await client.query('ROLLBACK');
  });

  afterAll(async () => {
    await client.end();
  });

  it('creates a user and returns only its public fields', async () => {
    const app = createApp({ users: new PostgresUserRepository(client) });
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
    const app = createApp({ users: new PostgresUserRepository(client) });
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
    { field: 'name', change: { name: '   ' }, description: 'a blank name' },
    { field: 'email', change: { email: 'asha.example.com' }, description: 'a malformed email' },
    { field: 'password', change: { password: 'short77' }, description: 'a 7-character password' },
  ])('rejects $description with 400 and saves nothing', async ({ field, change }) => {
    const app = createApp({ users: new PostgresUserRepository(client) });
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
    const app = createApp({ users: new PostgresUserRepository(client) });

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
