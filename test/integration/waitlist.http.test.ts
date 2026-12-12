import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { bookTickets, readBookingRow } from '../support/test-bookings.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent, readInventory } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const BEARER = { type: 'bearer' } as const;
const PATH = '/api/waitlist';

function join(app: Express, token: string, eventId: string) {
  return request(app).post(`${PATH}/${eventId}`).auth(token, BEARER);
}

function leave(app: Express, token: string, eventId: string) {
  return request(app).delete(`${PATH}/${eventId}`).auth(token, BEARER);
}

function list(app: Express, token: string) {
  return request(app).get(PATH).auth(token, BEARER);
}

describe('the sold-out waitlist', () => {
  const db = useTransactionalTestDatabase();

  async function soldOut(seatsAvailable = 0) {
    const app = buildTestApp(db);
    const user = await newUserSession(app);
    const event = await insertEvent(db, { startsAt: new Date(Date.now() + 86_400_000), seatsAvailable });
    return { app, user, event };
  }

  it('joins a sold-out upcoming event once without changing the booking or inventory', async () => {
    const { app, user, event } = await soldOut(3);
    const attendee = await newUserSession(app);
    const booking = await bookTickets(app, attendee, event.id, 3);
    const original = await readBookingRow(db, booking.id);

    const first = await join(app, user.accessToken, event.id);
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ joined: true });
    const initial = await list(app, user.accessToken);
    expect(initial.status).toBe(200);
    expect(initial.headers['cache-control']).toContain('no-store');
    expect(initial.body).toEqual([{ ...event, seatsAvailable: 0, joinedAt: expect.any(String) }]);

    const duplicate = await join(app, user.accessToken, event.id);
    expect(duplicate.status).toBe(200);
    expect((await list(app, user.accessToken)).body).toEqual(initial.body);
    expect(await readInventory(db, event.id)).toEqual({ capacity: 3, seatsAvailable: 0 });
    expect(await readBookingRow(db, booking.id)).toEqual(original);
    expect((await request(app).get('/api/bookings/me').auth(user.accessToken, BEARER)).body).toEqual([]);
  });

  it('requires authentication for join, leave and list', async () => {
    const { app, event } = await soldOut();
    for (const response of await Promise.all([
      request(app).get(PATH), request(app).post(`${PATH}/${event.id}`), request(app).delete(`${PATH}/${event.id}`),
    ])) {
      expect(response.status).toBe(401);
    }
  });

  it('ignores another user ID and allows only the owner to read or remove their membership', async () => {
    const { app, user, event } = await soldOut();
    const other = await newUserSession(app);
    expect((await join(app, user.accessToken, event.id).send({ userId: other.id })).status).toBe(201);
    const guess = await request(app).get(`${PATH}?userId=${user.id}`).auth(other.accessToken, BEARER);
    expect(guess.body).toEqual([]);
    expect((await leave(app, other.accessToken, event.id).send({ userId: user.id })).status).toBe(204);
    expect((await list(app, user.accessToken)).body).toEqual([expect.objectContaining({ id: event.id })]);
    expect((await join(app, other.accessToken, event.id)).status).toBe(201);
    expect((await leave(app, user.accessToken, event.id)).status).toBe(204);
    expect((await leave(app, user.accessToken, event.id)).status).toBe(204);
    expect((await list(app, user.accessToken)).body).toEqual([]);
    expect((await list(app, other.accessToken)).body).toEqual([expect.objectContaining({ id: event.id })]);
  });

  it('rejects a new join when seats are available or the event already started', async () => {
    const { app, user, event } = await soldOut(3);
    const past = await insertEvent(db, { startsAt: new Date(0), seatsAvailable: 0 });
    for (const [id, code] of [[event.id, 'EVENT_HAS_AVAILABLE_SEATS'], [past.id, 'EVENT_ALREADY_STARTED']] as const) {
      const rejected = await join(app, user.accessToken, id);
      expect(rejected.status).toBe(409);
      expect(rejected.body.error.code).toBe(code);
    }
    expect((await list(app, user.accessToken)).body).toEqual([]);
  });

  it('reflects returned seats after cancellation and gives non-members the same booking access', async () => {
    const { app, user, event } = await soldOut(2);
    const attendee = await newUserSession(app);
    const booking = await bookTickets(app, attendee, event.id, 2);
    expect((await join(app, user.accessToken, event.id)).status).toBe(201);
    expect((await request(app).post(`/api/bookings/${booking.id}/cancel`).auth(attendee.accessToken, BEARER)).status).toBe(200);
    expect((await list(app, user.accessToken)).body).toEqual([expect.objectContaining({ id: event.id, seatsAvailable: 2 })]);
    const outsideMember = await newUserSession(app);
    await bookTickets(app, outsideMember, event.id, 2);
    expect((await list(app, user.accessToken)).body).toEqual([expect.objectContaining({ id: event.id, seatsAvailable: 0 })]);
  });

  it('reflects admin-added seats and lets the member book with the regular endpoint', async () => {
    const { app, user, event } = await soldOut();
    const admin = await newAdminSession(app, db);
    expect((await join(app, user.accessToken, event.id)).status).toBe(201);
    const addition = await request(app).post(`/api/events/${event.id}/add-seats`).auth(admin.accessToken, BEARER).send({ seats: 4 });
    expect(addition.status).toBe(200);
    expect((await list(app, user.accessToken)).body).toEqual([expect.objectContaining({ id: event.id, seatsAvailable: 4 })]);
    const booking = await bookTickets(app, user, event.id, 2);
    expect(booking.totalPricePaise).toBe(String(2 * event.ticketPricePaise));
    expect((await list(app, user.accessToken)).body).toEqual([expect.objectContaining({ id: event.id, seatsAvailable: 2 })]);
  });

  it('allows a past entry to be removed and handles an admin-deleted event cleanly', async () => {
    const { app, user, event } = await soldOut();
    const admin = await newAdminSession(app, db);
    const deleted = await insertEvent(db, { startsAt: new Date(event.startsAt), seatsAvailable: 0 });
    expect((await join(app, user.accessToken, event.id)).status).toBe(201);
    expect((await join(app, user.accessToken, deleted.id)).status).toBe(201);
    const old = '2000-01-01T00:00:00.000Z';
    await db.query('UPDATE events SET starts_at = $2 WHERE id = $1', [event.id, old]);
    expect((await request(app).delete(`/api/events/${deleted.id}`).auth(admin.accessToken, BEARER)).status).toBe(204);
    expect((await list(app, user.accessToken)).body).toEqual([expect.objectContaining({ id: event.id, startsAt: old })]);
    expect((await join(app, user.accessToken, deleted.id)).status).toBe(404);
    expect((await join(app, user.accessToken, 'invalid')).status).toBe(404);
    expect((await leave(app, user.accessToken, deleted.id)).status).toBe(204);
    expect((await leave(app, user.accessToken, event.id)).status).toBe(204);
    expect((await list(app, user.accessToken)).body).toEqual([]);
  });
});
