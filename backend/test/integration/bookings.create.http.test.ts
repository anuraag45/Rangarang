import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent, readInventory, type EventFixture } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const PRICE = 149_900;

const INSUFFICIENT_SEATS_BODY = {
  error: { code: 'INSUFFICIENT_SEATS', message: 'Not enough seats are available' },
};
const EVENT_ALREADY_STARTED_BODY = {
  error: { code: 'EVENT_ALREADY_STARTED', message: 'This event has already started' },
};

/** bookedAt is set by the server; allow for clock differences between the app and PostgreSQL. */
function expectRecentTimestamp(value: unknown) {
  expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  expect(Math.abs(Date.parse(value as string) - Date.now())).toBeLessThan(5 * 60_000);
}

describe('POST /api/events/:id/book', () => {
  const client = useTransactionalTestDatabase();

  async function asUser() {
    const app = buildTestApp(client);
    const user = await newUserSession(app);
    return { app, user, authorization: `Bearer ${user.accessToken}` };
  }

  /** Next week's event with 6 of its 10 seats still available. */
  function insertBookableEvent(overrides: Partial<EventFixture> = {}) {
    return insertEvent(client, {
      startsAt: new Date(Date.now() + 7 * DAY_MS),
      ticketPricePaise: PRICE,
      capacity: 10,
      seatsAvailable: 6,
      ...overrides,
    });
  }

  function book(app: Express, eventId: string, body: unknown, authorization?: string) {
    const call = request(app).post(`/api/events/${eventId}/book`);
    return (authorization ? call.set('Authorization', authorization) : call).send(body as object);
  }

  /** The stored row must match the response exactly; bigint columns come back as strings. */
  async function expectStored(booking: Record<string, unknown>) {
    const { rows } = await client.query(
      `SELECT id, user_id AS "userId", event_id AS "eventId", tickets,
              unit_price_paise AS "unitPricePaise", total_price_paise AS "totalPricePaise",
              status, booked_at AS "bookedAt"
       FROM bookings WHERE id = $1`,
      [booking.id],
    );
    expect(rows).toEqual([{ ...booking, bookedAt: new Date(booking.bookedAt as string) }]);
  }

  async function countBookings(column: 'event_id' | 'user_id', id: string): Promise<number> {
    const { rows } = await client.query<{ count: string }>(
      `SELECT count(*) FROM bookings WHERE ${column} = $1`,
      [id],
    );
    return Number(rows[0]?.count);
  }

  describe('successful bookings', () => {
    it.each([
      { tickets: 1, totalPricePaise: '149900', seatsLeft: 5 },
      { tickets: 3, totalPricePaise: '449700', seatsLeft: 3 },
    ])(
      'books $tickets ticket(s) at the current price and takes them from availability only',
      async ({ tickets, totalPricePaise, seatsLeft }) => {
        const { app, user, authorization } = await asUser();
        const event = await insertBookableEvent();

        const response = await book(app, event.id, { tickets }, authorization);

        expect(response.status).toBe(201);
        expect(response.body).toEqual({
          id: expect.stringMatching(/^\d+$/),
          userId: user.id,
          eventId: event.id,
          tickets,
          unitPricePaise: PRICE,
          totalPricePaise,
          status: 'confirmed',
          bookedAt: expect.any(String),
        });
        expectRecentTimestamp(response.body.bookedAt);
        await expectStored(response.body);
        expect(await readInventory(client, event.id)).toEqual({ capacity: 10, seatsAvailable: seatsLeft });
      },
    );

    it('books exactly the remaining seats', async () => {
      const { app, authorization } = await asUser();
      const event = await insertBookableEvent();

      const response = await book(app, event.id, { tickets: 6 }, authorization);

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ tickets: 6, totalPricePaise: '899400' });
      await expectStored(response.body);
      expect(await readInventory(client, event.id)).toEqual({ capacity: 10, seatsAvailable: 0 });
    });

    it('books a free event with a zero total', async () => {
      const { app, authorization } = await asUser();
      const event = await insertBookableEvent({ ticketPricePaise: 0 });

      const response = await book(app, event.id, { tickets: 2 }, authorization);

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ unitPricePaise: 0, totalPricePaise: '0' });
      await expectStored(response.body);
    });

    it('keeps totals beyond the JavaScript safe integer range exact', async () => {
      const { app, authorization } = await asUser();
      // 2,147,483,647 × 4,194,305 = 2^53 + 2,143,289,343: odd, so a double would round it.
      const event = await insertBookableEvent({
        ticketPricePaise: 2_147_483_647,
        capacity: 4_194_305,
        seatsAvailable: 4_194_305,
      });

      const response = await book(app, event.id, { tickets: 4_194_305 }, authorization);

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        unitPricePaise: 2_147_483_647,
        totalPricePaise: '9007201398030335',
      });
      expect(BigInt(response.body.totalPricePaise)).toBeGreaterThan(BigInt(Number.MAX_SAFE_INTEGER));
      await expectStored(response.body);
    });

    it('ignores client-supplied identity, price and status fields', async () => {
      const { app, user, authorization } = await asUser();
      const event = await insertBookableEvent();

      const response = await book(
        app,
        event.id,
        {
          tickets: 2,
          userId: '1',
          eventId: '1',
          unitPricePaise: 1,
          totalPricePaise: '1',
          status: 'cancelled',
          bookedAt: '2000-01-01T00:00:00.000Z',
        },
        authorization,
      );

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        userId: user.id,
        eventId: event.id,
        unitPricePaise: PRICE,
        totalPricePaise: '299800',
        status: 'confirmed',
      });
      expectRecentTimestamp(response.body.bookedAt);
      await expectStored(response.body);
    });
  });

  describe('rejected bookings store nothing and leave the seat inventory unchanged', () => {
    it.each([
      {
        description: 'a sold-out event',
        fixture: { seatsAvailable: 0 },
        tickets: 1,
        expected: INSUFFICIENT_SEATS_BODY,
      },
      {
        description: 'more tickets than are available',
        fixture: {},
        tickets: 7,
        expected: INSUFFICIENT_SEATS_BODY,
      },
      {
        description: 'an event that ended yesterday',
        fixture: { startsAt: new Date(Date.now() - DAY_MS) },
        tickets: 1,
        expected: EVENT_ALREADY_STARTED_BODY,
      },
      {
        description: 'an event that started an hour ago',
        fixture: { startsAt: new Date(Date.now() - HOUR_MS) },
        tickets: 1,
        expected: EVENT_ALREADY_STARTED_BODY,
      },
    ])('rejects booking $description with 409', async ({ fixture, tickets, expected }) => {
      const { app, authorization } = await asUser();
      const event = await insertBookableEvent(fixture);
      const before = await readInventory(client, event.id);

      const response = await book(app, event.id, { tickets }, authorization);

      expect(response.status).toBe(409);
      expect(response.body).toEqual(expected);
      expect(await countBookings('event_id', event.id)).toBe(0);
      expect(await readInventory(client, event.id)).toEqual(before);
    });

    it('rejects an unauthenticated request with 401', async () => {
      const event = await insertBookableEvent();
      const before = await readInventory(client, event.id);

      const response = await book(buildTestApp(client), event.id, { tickets: 1 });

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
      });
      expect(await countBookings('event_id', event.id)).toBe(0);
      expect(await readInventory(client, event.id)).toEqual(before);
    });

    it.each([
      { description: 'zero tickets', body: { tickets: 0 } },
      { description: 'a negative number of tickets', body: { tickets: -1 } },
      { description: 'a fractional number of tickets', body: { tickets: 1.5 } },
      { description: 'a missing tickets field', body: {} },
      { description: 'tickets sent as null', body: { tickets: null } },
      { description: 'tickets sent as text', body: { tickets: '2' } },
      { description: 'tickets sent as an array', body: { tickets: [2] } },
      { description: 'tickets sent as a boolean', body: { tickets: true } },
    ])('rejects $description with 400', async ({ body }) => {
      const { app, authorization } = await asUser();
      const event = await insertBookableEvent();
      const before = await readInventory(client, event.id);

      const response = await book(app, event.id, body, authorization);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: { code: 'VALIDATION_FAILED', message: expect.stringContaining('tickets') },
      });
      expect(await countBookings('event_id', event.id)).toBe(0);
      expect(await readInventory(client, event.id)).toEqual(before);
    });

    it.each(['999999999999', 'not-a-number'])('returns 404 for event id "%s"', async (id) => {
      const { app, user, authorization } = await asUser();

      const response = await book(app, id, { tickets: 1 }, authorization);

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: { code: 'EVENT_NOT_FOUND', message: 'Event not found' } });
      expect(await countBookings('user_id', user.id)).toBe(0);
    });
  });

  describe('failures inside the booking transaction', () => {
    it('rolls back the seat decrement and keeps the outer transaction usable', async () => {
      const { app, user, authorization } = await asUser();
      const event = await insertBookableEvent();
      const before = await readInventory(client, event.id);
      // The token stays valid, but the user row is gone, so the INSERT fails its foreign key.
      await client.query('DELETE FROM users WHERE id = $1', [user.id]);

      const response = await book(app, event.id, { tickets: 2 }, authorization);

      expect(response.status).toBe(500);
      // These queries run on the test's own transaction, so they also prove it was not aborted.
      expect(await countBookings('event_id', event.id)).toBe(0);
      expect(await readInventory(client, event.id)).toEqual(before);
    });
  });

  describe('events with bookings', () => {
    it('refuses to delete a booked event with 409 and keeps the event and booking', async () => {
      const { app, authorization } = await asUser();
      const event = await insertBookableEvent();
      const booked = await book(app, event.id, { tickets: 2 }, authorization);
      expect(booked.status).toBe(201);
      const admin = await newAdminSession(app, client);

      const response = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.accessToken}`);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: { code: 'EVENT_HAS_BOOKINGS', message: 'Event has bookings and cannot be deleted' },
      });
      expect(await readInventory(client, event.id)).toEqual({ capacity: 10, seatsAvailable: 4 });
      await expectStored(booked.body);
    });
  });
});
