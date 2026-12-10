import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// Connection settings come from the standard PG* variables in .env.test.
process.loadEnvFile(fileURLToPath(new URL('../../.env.test', import.meta.url)));

const EXPECTED_DATABASE = 'etb_test';

describe('users table (PostgreSQL)', () => {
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

  it('stores a registered user and reads back the email, password hash and role', async () => {
    const email = `asha.${randomUUID()}@example.com`;

    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)`,
      ['Asha Rao', email, 'hashed:correct-horse-battery', 'user'],
    );

    const { rows } = await client.query(
      'SELECT email, password_hash, role FROM users WHERE email = $1',
      [email],
    );

    expect(rows).toEqual([
      { email, password_hash: 'hashed:correct-horse-battery', role: 'user' },
    ]);
  });
});