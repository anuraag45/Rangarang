import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { connectToTestDatabase, createTestPool } from '../support/test-database.js';
import { newUserSession } from '../support/test-sessions.js';

/**
 * These tests commit real rows, because a competing transaction can only see
 * committed data. They run after the transactional suites (see the npm test
 * script) and delete everything they create.
 */
describe('booking at the event start boundary', () => {
  let appDb: pg.Pool;
  let locker: pg.Client;
  let observer: pg.Client;
  let pendingBooking: Promise<unknown> | undefined;
  const created: { userId?: string; eventId?: string } = {};

  beforeAll(async () => {
    [appDb, locker, observer] = await Promise.all([
      createTestPool(),
      connectToTestDatabase(),
      connectToTestDatabase(),
    ]);
  });

  afterAll(async () => {
    // Release the lock first, or the cleanup below would wait on it.
    await locker.query('ROLLBACK');
    await pendingBooking?.catch(() => undefined);
    if (created.eventId) {
      await observer.query('DELETE FROM bookings WHERE event_id = $1', [created.eventId]);
      await observer.query('DELETE FROM events WHERE id = $1', [created.eventId]);
    }
    if (created.userId) {
      await observer.query('DELETE FROM bookings WHERE user_id = $1', [created.userId]);
      await observer.query('DELETE FROM users WHERE id = $1', [created.userId]);
    }
    await Promise.all([appDb.end(), locker.end(), observer.end()]);
  });

  async function waitUntil(condition: () => Promise<boolean>, timeoutMs: number, what: string) {
    const deadline = Date.now() + timeoutMs;
    while (!(await condition())) {
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  /** Uses the database clock, the same clock the booking statement uses. */
  async function hasStarted(eventId: string): Promise<boolean> {
    const { rows } = await observer.query<{ started: boolean }>(
      'SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1',
      [eventId],
    );
    return rows[0]?.started === true;
  }

  it(
    'rejects a booking whose wait on a lock-only transaction outlasts the event start',
    async () => {
      const app = buildTestApp(appDb);
      const user = await newUserSession(app);
      created.userId = user.id;

      const { rows: eventRows } = await observer.query<{ id: string }>(
        `INSERT INTO events
           (code, name, venue, category, starts_at, ticket_price_paise, capacity, seats_available)
         VALUES ($1, 'Lock Boundary', 'Test Venue', 'concert',
                 clock_timestamp() + interval '2 seconds', 100000, 10, 10)
         RETURNING id`,
        [`EVT-${randomUUID().slice(0, 12).toUpperCase()}`],
      );
      const eventId = eventRows[0]!.id;
      created.eventId = eventId;

      // A transaction that only locks the row. It never updates it, so it creates
      // no new row version for PostgreSQL's re-check to evaluate.
      await locker.query('BEGIN');
      await locker.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [eventId]);
      const { rows: pidRows } = await locker.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const lockerPid = pidRows[0]!.pid;

      const booking = request(app)
        .post(`/api/events/${eventId}/book`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ tickets: 1 })
        .then((response) => response);
      pendingBooking = booking;

      await waitUntil(
        async () => {
          const { rows } = await observer.query<{ waiting: number }>(
            'SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))',
            [lockerPid],
          );
          return (rows[0]?.waiting ?? 0) > 0;
        },
        1_500,
        'the booking to wait on the row lock',
      );
      // The booking evaluated its WHERE clause before it began waiting, so this
      // proves it judged the event as not yet started.
      expect(await hasStarted(eventId)).toBe(false);

      await waitUntil(() => hasStarted(eventId), 5_000, 'the event to start');
      await locker.query('COMMIT');

      const response = await booking;

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: { code: 'EVENT_ALREADY_STARTED', message: 'This event has already started' },
      });
      const { rows: bookingRows } = await observer.query<{ count: string }>(
        'SELECT count(*) FROM bookings WHERE event_id = $1',
        [eventId],
      );
      expect(Number(bookingRows[0]?.count)).toBe(0);
      const { rows: seatRows } = await observer.query<{ seatsAvailable: number }>(
        'SELECT seats_available AS "seatsAvailable" FROM events WHERE id = $1',
        [eventId],
      );
      expect(seatRows[0]?.seatsAvailable).toBe(10);
    },
    15_000,
  );
});
