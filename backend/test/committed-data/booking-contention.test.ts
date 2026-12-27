import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { connectToTestDatabase, createTestPool } from '../support/test-database.js';
import { lockBookingRow, lockEventRow, waitForSessionsWaitingBehind } from '../support/lock-waits.js';
import { bookTickets, readBookingRow } from '../support/test-bookings.js';
import { newUserSession } from '../support/test-sessions.js';

/** Commits real rows through the pool, as production does, and deletes them afterwards. */
describe('booking through the connection pool', () => {
  let pool: pg.Pool;
  let locker: pg.Client;
  let observer: pg.Client;
  let pending: Promise<unknown>[] = [];
  const userIds: string[] = [];
  const eventIds: string[] = [];

  beforeAll(async () => {
    [pool, locker, observer] = await Promise.all([
      createTestPool(),
      connectToTestDatabase(),
      connectToTestDatabase(),
    ]);
  });

  afterEach(async () => {
    // Release any lock first, or the cleanup would wait on it.
    await locker.query('ROLLBACK');
    await Promise.allSettled(pending);
    pending = [];
    for (const id of eventIds.splice(0)) {
      await observer.query('DELETE FROM bookings WHERE event_id = $1', [id]);
      await observer.query('DELETE FROM events WHERE id = $1', [id]);
    }
    for (const id of userIds.splice(0)) {
      await observer.query('DELETE FROM bookings WHERE user_id = $1', [id]);
      await observer.query('DELETE FROM users WHERE id = $1', [id]);
    }
  });

  afterAll(async () => {
    await Promise.all([pool.end(), locker.end(), observer.end()]);
  });

  async function insertCommittedEvent(seats: number): Promise<string> {
    const { rows } = await observer.query<{ id: string }>(
      `INSERT INTO events
         (code, name, venue, category, starts_at, ticket_price_paise, capacity, seats_available)
       VALUES ($1, 'Contention Test', 'Test Venue', 'concert',
               clock_timestamp() + interval '1 day', 100000, $2, $2)
       RETURNING id`,
      [`EVT-${randomUUID().slice(0, 12).toUpperCase()}`, seats],
    );
    eventIds.push(rows[0]!.id);
    return rows[0]!.id;
  }

  async function committedState(eventId: string) {
    const { rows } = await observer.query<{ bookings: number; seatsAvailable: number }>(
      `SELECT (SELECT count(*)::int FROM bookings WHERE event_id = $1) AS bookings,
              seats_available AS "seatsAvailable"
       FROM events WHERE id = $1`,
      [eventId],
    );
    return rows[0];
  }

  it('gives the last seat to exactly one of two competing requests', async () => {
    const app = buildTestApp(pool);
    const users = await Promise.all([newUserSession(app), newUserSession(app)]);
    userIds.push(...users.map((user) => user.id));
    const eventId = await insertCommittedEvent(1);

    // Hold the row so both requests are queued on it before either can proceed.
    const lockerPid = await lockEventRow(locker, eventId);
    const attempts = users.map((user) =>
      request(app)
        .post(`/api/events/${eventId}/book`)
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ tickets: 1 })
        .then((response) => response),
    );
    pending = attempts;
    // Before releasing the lock: exactly these two requests are queued behind it,
    // and both are at the booking's lock step, so neither has checked a rule yet.
    const waiting = await waitForSessionsWaitingBehind(observer, lockerPid, 2);
    expect(waiting).toHaveLength(2);
    for (const session of waiting) {
      expect(session.query).toContain('SELECT 1 FROM events WHERE id = $1 FOR UPDATE');
    }
    await locker.query('COMMIT');

    const responses = await Promise.all(attempts);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(responses.find((response) => response.status === 409)?.body).toEqual({
      error: { code: 'INSUFFICIENT_SEATS', message: 'Not enough seats are available' },
    });
    expect(await committedState(eventId)).toEqual({ bookings: 1, seatsAvailable: 0 });
  });

  it('rolls back the seat decrement when the booking insert fails', async () => {
    const app = buildTestApp(pool);
    const user = await newUserSession(app);
    userIds.push(user.id);
    const eventId = await insertCommittedEvent(10);
    // The token stays valid, but the user row is gone, so the INSERT fails its
    // foreign key after the seats have been taken in the same statement.
    await observer.query('DELETE FROM users WHERE id = $1', [user.id]);

    const response = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ tickets: 3 });

    expect(response.status).toBe(500);
    expect(await committedState(eventId)).toEqual({ bookings: 0, seatsAvailable: 10 });
  });

  it('returns the seats exactly once when two cancellations race', async () => {
    const app = buildTestApp(pool);
    const owner = await newUserSession(app);
    userIds.push(owner.id);
    const eventId = await insertCommittedEvent(10);
    const booking = await bookTickets(app, owner, eventId, 3);
    expect(await committedState(eventId)).toEqual({ bookings: 1, seatsAvailable: 7 });

    // Hold the booking row so both cancellations are queued on it.
    const lockerPid = await lockBookingRow(locker, booking.id);
    const attempts = [1, 2].map(() =>
      request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .then((response) => response),
    );
    pending = attempts;
    const waiting = await waitForSessionsWaitingBehind(observer, lockerPid, 2);
    expect(waiting).toHaveLength(2);
    await locker.query('COMMIT');

    const responses = await Promise.all(attempts);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(responses.find((response) => response.status === 409)?.body).toEqual({
      error: { code: 'BOOKING_ALREADY_CANCELLED', message: 'Booking is already cancelled' },
    });
    expect(await committedState(eventId)).toEqual({ bookings: 1, seatsAvailable: 10 });
    expect((await readBookingRow(observer, booking.id))?.status).toBe('cancelled');
  });

  it('issues one stable identifier per booking when ticket requests arrive concurrently', async () => {
    const app = buildTestApp(pool);
    const owner = await newUserSession(app);
    userIds.push(owner.id);
    const eventId = await insertCommittedEvent(10);
    const first = await bookTickets(app, owner, eventId, 2);
    const second = await bookTickets(app, owner, eventId, 3);

    const ids = [first.id, second.id, first.id, second.id, first.id, second.id];
    const responses = await Promise.all(ids.map((id) => request(app)
      .get(`/api/bookings/${id}/ticket`).auth(owner.accessToken, { type: 'bearer' })));
    for (const [index, response] of responses.entries()) {
      expect(response.status).toBe(200);
      expect(response.body.reference).toBe(`RR-${ids[index]}`);
      expect(response.body.qrPayload).toBe(responses[index % 2]?.body.qrPayload);
    }
    expect(responses[0]?.body.qrPayload).toMatch(/^rangarang:ticket:v1:/);
    expect(responses[1]?.body.qrPayload).toMatch(/^rangarang:ticket:v1:/);
    expect(responses[0]?.body.qrPayload).not.toEqual(responses[1]?.body.qrPayload);
    expect(await committedState(eventId)).toEqual({ bookings: 2, seatsAvailable: 5 });
  });
});
