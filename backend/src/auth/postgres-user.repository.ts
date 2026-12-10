import type { ClientBase, Pool } from 'pg';
import type { NewUser, UserRepository } from './auth.service.js';
import { EmailAlreadyRegisteredError } from './email-already-registered.error.js';

const UNIQUE_VIOLATION = '23505';
const EMAIL_UNIQUE_CONSTRAINT = 'users_email_key';

/** Stores users in the PostgreSQL users table. */
export class PostgresUserRepository implements UserRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  async create(user: NewUser): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)`,
        [user.name, user.email, user.passwordHash, user.role],
      );
    } catch (error) {
      if (isEmailUniqueViolation(error)) {
        throw new EmailAlreadyRegisteredError();
      }
      throw error;
    }
  }
}

/** True only when the unique constraint on users.email rejected the insert. */
function isEmailUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_VIOLATION &&
    'constraint' in error &&
    error.constraint === EMAIL_UNIQUE_CONSTRAINT
  );
}
