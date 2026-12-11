import type { Express } from 'express';
import type { ClientBase } from 'pg';
import { createApp } from '../../src/app.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';
import { PostgresEventRepository } from '../../src/events/postgres-event.repository.js';
import { TEST_JWT_SECRET } from './test-auth.js';

/** Builds the real app on the suite's transaction-bound client. */
export function buildTestApp(client: ClientBase): Express {
  return createApp({
    users: new PostgresUserRepository(client),
    events: new PostgresEventRepository(client),
    jwtSecret: TEST_JWT_SECRET,
  });
}
