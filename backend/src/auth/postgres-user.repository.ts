import type { ClientBase, Pool } from 'pg';
import type { NewUser, UserRepository } from './auth.service.js';

/** Stores users in the PostgreSQL users table. */
export class PostgresUserRepository implements UserRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  async create(user: NewUser): Promise<void> {
    // Not implemented yet: the duplicate-email integration test drives this.
  }
}
