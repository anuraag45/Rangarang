import type { Express } from 'express';
import type { ClientBase, Pool } from 'pg';
import { createApp } from '../../src/app.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';
import { PostgresBookingRepository } from '../../src/bookings/postgres-booking.repository.js';
import { PostgresEventRepository } from '../../src/events/postgres-event.repository.js';
import { TEST_JWT_SECRET } from './test-auth.js';

/** Builds the real app on the suite's transaction-bound client, or on a pool for committed-data tests. */
export function buildTestApp(client: ClientBase | Pool): Express {
  return createApp({
    users: new PostgresUserRepository(client),
    events: new PostgresEventRepository(client),
    bookings: new PostgresBookingRepository(client),
    jwtSecret: TEST_JWT_SECRET,
  });
}
