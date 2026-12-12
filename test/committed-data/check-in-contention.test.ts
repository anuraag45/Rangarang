import type pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lockBookingRow, waitForSessionsWaitingBehind } from '../support/lock-waits.js';
import { buildTestApp } from '../support/test-app.js';
import { bookTickets, readBookingRow } from '../support/test-bookings.js';
import { connectToTestDatabase, createTestPool } from '../support/test-database.js';
import { insertEvent, readInventory } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

describe('check-in through the PostgreSQL pool', () => {
  let pool: pg.Pool;
  let locker: pg.Client;
  let observer: pg.Client;
  let attendanceTable: boolean;
  const users: string[] = [];
  const events: string[] = [];
  const pending: Promise<unknown>[] = [];

  beforeAll(async () => {
    [pool, locker, observer] = await Promise.all([createTestPool(), connectToTestDatabase(), connectToTestDatabase()]);
    const { rows } = await observer.query("SELECT to_regclass('public.booking_check_ins') IS NOT NULL AS present");
    attendanceTable = rows[0]?.present;
  });

  afterEach(async () => {
    await locker.query('ROLLBACK');
    await Promise.allSettled(pending.splice(0));
    for (const event of events.splice(0)) {
      if (attendanceTable) {
        await observer.query('DELETE FROM booking_check_ins WHERE booking_id IN (SELECT id FROM bookings WHERE event_id = $1)', [event]);
      }
      await observer.query('DELETE FROM bookings WHERE event_id = $1', [event]);
      await observer.query('DELETE FROM events WHERE id = $1', [event]);
    }
    for (const user of users.splice(0)) await observer.query('DELETE FROM users WHERE id = $1', [user]);
  });

  afterAll(async () => {
    await Promise.all([pool.end(), locker.end(), observer.end()]);
  });

  async function fixture() {
    const app = buildTestApp(pool);
    const owner = await newUserSession(app);
    const first = await newAdminSession(app, observer);
    const second = await newAdminSession(app, observer);
    users.push(owner.id, first.id, second.id);
    const event = await insertEvent(observer, { startsAt: new Date(Date.now() + 86_400_000), seatsAvailable: 7 });
    events.push(event.id);
    const booking = await bookTickets(app, owner, event.id, 3);
    const reference = `RR-${booking.id}`;
    const path = '/api/admin/check-ins';
    const bearer = { type: 'bearer' } as const;
    const lookup = () => request(app).post(`${path}/lookup`).auth(first.accessToken, bearer).send({ identifier: reference });
    expect((await lookup()).status).toBe(200);
    const admit = (token = first.accessToken) => request(app).post(path).auth(token, bearer).send({ reference });
    const cancel = () => request(app).post(`/api/bookings/${booking.id}/cancel`).auth(owner.accessToken, bearer);
    return { event, booking, first, second, admit, cancel, lookup };
  }

  async function queue<T>(id: string, stepOne: () => PromiseLike<T>, stepTwo: () => PromiseLike<T>) {
    const holder = await lockBookingRow(locker, id);
    const first = Promise.resolve(stepOne());
    pending.push(first);
    await waitForSessionsWaitingBehind(observer, holder, 1);
    const second = Promise.resolve(stepTwo());
    pending.push(second);
    await waitForSessionsWaitingBehind(observer, holder, 2);
    await locker.query('COMMIT');
    return Promise.all([first, second] as const);
  }

  it('admits one group and returns the original attendance to the competing admin', async () => {
    const f = await fixture();
    const [first, second] = await queue(f.booking.id, () => f.admit(), () => f.admit(f.second.accessToken));
    expect(first.status).toBe(201);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ outcome: 'already_checked_in', ticket: first.body.ticket });
    expect(first.body.ticket.attendance.checkedInBy).toBe(f.first.id);
    expect(await readInventory(observer, f.event.id)).toEqual({ capacity: 7, seatsAvailable: 4 });
  });

  it.each(['cancellation', 'check-in'] as const)('serializes the race when %s takes the booking lock first', async (winner) => {
    const f = await fixture();
    const cancelFirst = winner === 'cancellation';
    const [first, second] = await queue(f.booking.id, cancelFirst ? f.cancel : f.admit, cancelFirst ? f.admit : f.cancel);
    const cancel = cancelFirst ? first : second;
    const admit = cancelFirst ? second : first;
    expect(cancel.status).toBe(200);
    expect(admit.status).toBe(cancelFirst ? 409 : 201);
    expect(admit.body.outcome).toBe(cancelFirst ? 'cancelled' : 'checked_in');
    const { body: live } = await f.lookup();
    expect(live.bookingStatus).toBe('cancelled');
    expect(live.attendance).toEqual(cancelFirst ? null : admit.body.ticket.attendance);
    expect((await readBookingRow(observer, f.booking.id))?.totalPricePaise).toBe(f.booking.totalPricePaise);
    expect(await readInventory(observer, f.event.id)).toEqual({ capacity: 7, seatsAvailable: 7 });
  });
});
