import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { useTransactionalTestDatabase } from '../support/test-database.js';

describe('users table (PostgreSQL)', () => {
  const client = useTransactionalTestDatabase();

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