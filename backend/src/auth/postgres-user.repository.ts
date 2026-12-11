import type { ClientBase, Pool } from 'pg';
import type { NewUser, PublicUser, UserCredentials, UserRepository } from './auth.service.js';
import { EmailAlreadyRegisteredError } from './email-already-registered.error.js';

const UNIQUE_VIOLATION = '23505';
const EMAIL_UNIQUE_CONSTRAINT = 'users_email_key';

/** Stores users in the PostgreSQL users table. */
export class PostgresUserRepository implements UserRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  async create(user: NewUser): Promise<PublicUser> {
    try {
      // pg returns bigint columns as strings, so id arrives as a string.
      const { rows } = await this.db.query<PublicUser>(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, role`,
        [user.name, user.email, user.passwordHash, user.role],
      );
      const [created] = rows;
      if (!created) {
        throw new Error('INSERT INTO users returned no row');
      }
      return created;
    } catch (error) {
      if (isEmailUniqueViolation(error)) {
        throw new EmailAlreadyRegisteredError();
      }
      throw error;
    }
  }

  async findByEmail(email: string): Promise<UserCredentials | null> {
    const { rows } = await this.db.query<UserCredentials>(
      `SELECT id, role, password_hash AS "passwordHash"
       FROM users
       WHERE email = $1`,
      [email],
    );
    return rows[0] ?? null;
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
