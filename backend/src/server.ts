import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Pool } from 'pg';
import { createApp } from './app.js';
import { PostgresUserRepository } from './auth/postgres-user.repository.js';
import { PostgresBookingRepository } from './bookings/postgres-booking.repository.js';
import { PostgresCheckInRepository } from './check-ins/postgres-check-in.repository.js';
import { PostgresEventRepository } from './events/postgres-event.repository.js';
import { PostgresWaitlistRepository } from './waitlist/postgres-waitlist.repository.js';

export interface ServerOptions {
  pool: Pool;
  /** 0 picks a free port. */
  port: number;
  jwtSecret: string;
}

export interface RunningServer {
  port: number;
  /** Stops accepting connections, waits for open requests, then closes the pool. */
  stop(): Promise<void>;
}

/** Fails fast with a clear message instead of answering requests with 500s. */
async function assertSchemaReady(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ ready: boolean }>(
    `SELECT to_regclass('public.event_waitlist') IS NOT NULL AND
       to_regclass('public.booking_check_ins') IS NOT NULL AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'ticket_qr_id'
     ) AND (
       SELECT count(*) = 3 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'events'
         AND column_name IN ('description', 'ends_at', 'accessibility_info')
     ) AS ready`,
  );
  if (!rows[0]?.ready) {
    throw new Error('The database schema is missing or out of date. Run "npm run db:migrate" first.');
  }
}

function listen(app: ReturnType<typeof createApp>, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = app.listen(port);
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

/** Wires the real repositories to one shared pool and starts listening. */
export async function startServer({ pool, port, jwtSecret }: ServerOptions): Promise<RunningServer> {
  await assertSchemaReady(pool);
  const app = createApp({
    users: new PostgresUserRepository(pool),
    events: new PostgresEventRepository(pool),
    bookings: new PostgresBookingRepository(pool),
    checkIns: new PostgresCheckInRepository(pool),
    waitlist: new PostgresWaitlistRepository(pool),
    jwtSecret,
  });
  const server = await listen(app, port);

  let stopping: Promise<void> | undefined;
  return {
    port: (server.address() as AddressInfo).port,
    stop: () => {
      stopping ??= close(server).then(() => pool.end());
      return stopping;
    },
  };
}
