import type { Express } from 'express';
import type { ClientBase, Pool } from 'pg';
import { createApp } from '../../src/app.js';
import { BcryptPasswordHasher } from '../../src/auth/bcrypt-password.hasher.js';
import { PostgresUserRepository } from '../../src/auth/postgres-user.repository.js';
import { PostgresBookingRepository } from '../../src/bookings/postgres-booking.repository.js';
import { PostgresCheckInRepository } from '../../src/check-ins/postgres-check-in.repository.js';
import { PostgresEventRepository } from '../../src/events/postgres-event.repository.js';
import { PostgresWaitlistRepository } from '../../src/waitlist/postgres-waitlist.repository.js';
import { TEST_JWT_SECRET } from './test-auth.js';

/**
 * Real bcrypt with its lowest cost: hashes still verify exactly as in production, but
 * each registration takes milliseconds instead of ~250ms, so parallel suites stay fast.
 */
const FAST_TEST_HASHER = new BcryptPasswordHasher(4);

/** Builds the real app on the suite's transaction-bound client, or on a pool for committed-data tests. */
export function buildTestApp(client: ClientBase | Pool): Express {
  return createApp({
    users: new PostgresUserRepository(client),
    events: new PostgresEventRepository(client),
    bookings: new PostgresBookingRepository(client),
    checkIns: new PostgresCheckInRepository(client),
    waitlist: new PostgresWaitlistRepository(client),
    jwtSecret: TEST_JWT_SECRET,
    passwordHasher: FAST_TEST_HASHER,
  });
}
