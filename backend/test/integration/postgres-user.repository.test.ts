import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EmailAlreadyRegisteredError } from '../../src/auth/email-already-registered.error.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';

describe('PostgresUserRepository.create', () => {
  const client = useTransactionalTestDatabase();

  it('rejects an email that is already registered', async () => {
    const email = `asha.${randomUUID()}@example.com`;
    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)`,
      ['Asha Rao', email, 'hashed:first-password', 'user'],
    );
    const repository = new PostgresUserRepository(client);

    await expect(
      repository.create({
        name: 'Another Asha',
        email,
        passwordHash: 'hashed:second-password',
        role: 'user',
      }),
    ).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });
});
