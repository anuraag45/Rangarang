import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const WEEK_MS = 7 * 86_400_000;
const INT4_MAX = 2_147_483_647;

const UNAUTHENTICATED_BODY = {
  error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
};
const FORBIDDEN_BODY = {
  error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action' },
};
const NOT_FOUND_BODY = { error: { code: 'EVENT_NOT_FOUND', message: 'Event not found' } };

function uniqueCode(): string {
  return `EVT-${randomUUID().slice(0, 12).toUpperCase()}`;
}

/** A complete set of descriptive fields. 18:00 in India is 12:30 UTC. */
function newDetails(code = uniqueCode()) {
  return {
    code,
    name: 'Indie Night Live: Encore',
    venue: 'NSCI Dome, Mumbai',
    category: 'Concert',
    startsAt: '2031-01-10T18:00:00+05:30',
    ticketPricePaise: 0,
  };
}

/** The three admin operations, called with a valid body so only auth or the id can fail. */
const OPERATIONS = [
  {
    label: 'PUT /api/events/:id',
    call: (app: Express, id: string) => request(app).put(`/api/events/${id}`).send(newDetails()),
  },
  {
    label: 'DELETE /api/events/:id',
    call: (app: Express, id: string) => request(app).delete(`/api/events/${id}`),
  },
  {
    label: 'POST /api/events/:id/add-seats',
    call: (app: Express, id: string) =>
      request(app).post(`/api/events/${id}/add-seats`).send({ seats: 50 }),
  },
];

describe('event management', () => {
  const client = useTransactionalTestDatabase();

  /** The stored row, including capacity, which the API never returns. */
  async function readEventRow(id: string) {
    const { rows } = await client.query(
      `SELECT code, name, venue, category, starts_at, ticket_price_paise, capacity, seats_available
       FROM events WHERE id = $1`,
      [id],
    );
    return rows[0] ?? null;
  }

  /** An upcoming event with 40 of its 100 seats already taken. */
  function insertPartlyBookedEvent() {
    return insertEvent(client, {
      startsAt: new Date(Date.now() + WEEK_MS),
      capacity: 100,
      seatsAvailable: 60,
    });
  }

  async function asAdmin() {
    const app = buildTestApp(client);
    const admin = await newAdminSession(app, client);
    return { app, authorization: `Bearer ${admin.accessToken}` };
  }

  describe('access control and missing events', () => {
    it.each(OPERATIONS)('$label rejects an unauthenticated request with 401 and changes nothing', async ({ call }) => {
      const event = await insertPartlyBookedEvent();
      const before = await readEventRow(event.id);

      const response = await call(buildTestApp(client), event.id);

      expect(response.status).toBe(401);
      expect(response.body).toEqual(UNAUTHENTICATED_BODY);
      expect(await readEventRow(event.id)).toEqual(before);
    });

    it.each(OPERATIONS)('$label rejects a regular user with 403 and changes nothing', async ({ call }) => {
      const app = buildTestApp(client);
      const user = await newUserSession(app);
      const event = await insertPartlyBookedEvent();
      const before = await readEventRow(event.id);

      const response = await call(app, event.id).set('Authorization', `Bearer ${user.accessToken}`);

      expect(response.status).toBe(403);
      expect(response.body).toEqual(FORBIDDEN_BODY);
      expect(await readEventRow(event.id)).toEqual(before);
    });

    it.each(
      OPERATIONS.flatMap((operation) =>
        ['999999999999', 'not-a-number'].map((id) => ({ ...operation, id })),
      ),
    )('$label returns 404 for event id "$id"', async ({ call, id }) => {
      const { app, authorization } = await asAdmin();

      const response = await call(app, id).set('Authorization', authorization);

      expect(response.status).toBe(404);
      expect(response.body).toEqual(NOT_FOUND_BODY);
    });
  });

  describe('PUT /api/events/:id', () => {
    it('updates every descriptive field and keeps the seat inventory', async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();
      const details = newDetails();

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', authorization)
        .send(details);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: event.id,
        ...details,
        startsAt: '2031-01-10T12:30:00.000Z',
        seatsAvailable: 60,
      });
      expect(await readEventRow(event.id)).toEqual({
        code: details.code,
        name: details.name,
        venue: details.venue,
        category: details.category,
        starts_at: new Date('2031-01-10T12:30:00.000Z'),
        ticket_price_paise: 0,
        capacity: 100,
        seats_available: 60,
      });
    });

    it('accepts the event keeping its own code', async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', authorization)
        .send(newDetails(event.code));

      expect(response.status).toBe(200);
      expect(response.body.code).toBe(event.code);
      expect((await readEventRow(event.id))?.name).toBe('Indie Night Live: Encore');
    });

    it('ignores seat fields, which change only through dedicated operations', async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', authorization)
        .send({ ...newDetails(), seatsAvailable: 999, capacity: 999 });

      expect(response.status).toBe(200);
      expect(response.body.seatsAvailable).toBe(60);
      expect(await readEventRow(event.id)).toMatchObject({ capacity: 100, seats_available: 60 });
    });

    it("rejects another event's code with 409 and changes nothing", async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();
      const other = await insertPartlyBookedEvent();
      const before = await readEventRow(event.id);

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', authorization)
        .send(newDetails(other.code));

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: { code: 'EVENT_CODE_ALREADY_EXISTS', message: 'Event code is already in use' },
      });
      expect(await readEventRow(event.id)).toEqual(before);
    });

    it.each([
      { description: 'a missing venue', field: 'venue', change: { venue: undefined } },
      { description: 'a blank name', field: 'name', change: { name: '   ' } },
      { description: 'a malformed start time', field: 'startsAt', change: { startsAt: 'next friday' } },
      { description: 'a negative price', field: 'ticketPricePaise', change: { ticketPricePaise: -1 } },
      { description: 'a fractional price', field: 'ticketPricePaise', change: { ticketPricePaise: 99.5 } },
    ])('rejects $description with 400 and changes nothing', async ({ field, change }) => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();
      const before = await readEventRow(event.id);

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', authorization)
        .send({ ...newDetails(), ...change });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: { code: 'VALIDATION_FAILED', message: expect.stringContaining(field) },
      });
      expect(await readEventRow(event.id)).toEqual(before);
    });
  });

  describe('DELETE /api/events/:id', () => {
    it('deletes an event that has no bookings', async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();
      const other = await insertPartlyBookedEvent();

      const response = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', authorization);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(await readEventRow(event.id)).toBeNull();
      expect(await readEventRow(other.id)).not.toBeNull();
    });
  });

  describe('POST /api/events/:id/add-seats', () => {
    it('adds seats to capacity and availability, keeping booked seats the same', async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', authorization)
        .send({ seats: 50 });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ...event, seatsAvailable: 110 });
      const row = await readEventRow(event.id);
      expect(row).toMatchObject({ capacity: 150, seats_available: 110 });
      expect(row.capacity - row.seats_available).toBe(40);
    });

    it.each([
      { description: 'zero seats', body: { seats: 0 } },
      { description: 'a negative number of seats', body: { seats: -5 } },
      { description: 'a fractional number of seats', body: { seats: 2.5 } },
      { description: 'a missing seats field', body: {} },
      { description: 'seats sent as text', body: { seats: '50' } },
      { description: 'seats sent as null', body: { seats: null } },
      { description: 'more seats than an integer column holds', body: { seats: INT4_MAX + 1 } },
    ])('rejects $description with 400 and changes nothing', async ({ body }) => {
      const { app, authorization } = await asAdmin();
      const event = await insertPartlyBookedEvent();
      const before = await readEventRow(event.id);

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', authorization)
        .send(body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: { code: 'VALIDATION_FAILED', message: expect.stringContaining('seats') },
      });
      expect(await readEventRow(event.id)).toEqual(before);
    });

    it('rejects an addition that would overflow capacity with 409 and changes nothing', async () => {
      const { app, authorization } = await asAdmin();
      const event = await insertEvent(client, {
        startsAt: new Date(Date.now() + WEEK_MS),
        capacity: INT4_MAX - 10,
        seatsAvailable: INT4_MAX - 50,
      });
      const before = await readEventRow(event.id);

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', authorization)
        .send({ seats: 11 });

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: {
          code: 'SEAT_CAPACITY_EXCEEDED',
          message: 'Adding these seats would exceed the maximum capacity',
        },
      });
      expect(await readEventRow(event.id)).toEqual(before);
    });
  });
});
