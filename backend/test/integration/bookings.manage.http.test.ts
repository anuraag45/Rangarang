import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { bookTickets, cancelInDatabase, readBookingRow } from '../support/test-bookings.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent, readInventory, type EventFixture } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const DAY_MS = 86_400_000;
const PRICE = 149_900;

const UNAUTHENTICATED_BODY = {
  error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
};
const BOOKING_NOT_FOUND_BODY = { error: { code: 'BOOKING_NOT_FOUND', message: 'Booking not found' } };
const ALREADY_CANCELLED_BODY = {
  error: { code: 'BOOKING_ALREADY_CANCELLED', message: 'Booking is already cancelled' },
};
const EVENT_ALREADY_STARTED_BODY = {
  error: { code: 'EVENT_ALREADY_STARTED', message: 'This event has already started' },
};

/** cancelledAt is set by the server; allow for clock differences between the app and PostgreSQL. */
function expectRecentTimestamp(value: unknown) {
  expect(value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  expect(Math.abs(Date.parse(value as string) - Date.now())).toBeLessThan(5 * 60_000);
}

describe('booking history and cancellation', () => {
  const client = useTransactionalTestDatabase();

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

  describe('GET /api/bookings/me', () => {
    it("returns only the caller's bookings, newest first, cancelled ones included", async () => {
      const app = buildTestApp(client);
      const [owner, stranger] = await Promise.all([newUserSession(app), newUserSession(app)]);
      const concert = await insertBookableEvent({ name: 'Indie Night Live', venue: 'Phoenix Arena' });
      const talk = await insertBookableEvent({ name: 'Tech Talk', venue: 'NSCI Dome' });
      const first = await bookTickets(app, owner, concert.id, 2);
      const second = await bookTickets(app, owner, talk.id, 1);
      await bookTickets(app, stranger, concert.id, 1);
      await cancelInDatabase(client, first.id);
      const cancelledAt = (await readBookingRow(client, first.id))?.cancelledAt;

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${owner.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        {
          ...second,
          cancelledAt: null,
          event: { name: talk.name, venue: talk.venue, startsAt: talk.startsAt },
        },
        {
          ...first,
          status: 'cancelled',
          cancelledAt: cancelledAt?.toISOString(),
          event: { name: concert.name, venue: concert.venue, startsAt: concert.startsAt },
        },
      ]);
    });

    it('keeps the price paid after the event price changes', async () => {
      const app = buildTestApp(client);
      const user = await newUserSession(app);
      const admin = await newAdminSession(app, client);
      const event = await insertBookableEvent();
      const booking = await bookTickets(app, user, event.id, 2);

      const repriced = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.accessToken}`)
        .send({
          code: event.code,
          name: event.name,
          venue: event.venue,
          category: event.category,
          startsAt: event.startsAt,
          ticketPricePaise: 99_900,
        });
      expect(repriced.status).toBe(200);

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveLength(1);
      expect(response.body[0]).toMatchObject({
        id: booking.id,
        unitPricePaise: PRICE,
        totalPricePaise: '299800',
      });
      expect(await readBookingRow(client, booking.id)).toMatchObject({
        unitPricePaise: PRICE,
        totalPricePaise: '299800',
      });
    });

    it('returns an empty array for a user without bookings', async () => {
      const app = buildTestApp(client);
      const user = await newUserSession(app);

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });

    it('rejects an unauthenticated request with 401', async () => {
      const response = await request(buildTestApp(client)).get('/api/bookings/me');

      expect(response.status).toBe(401);
      expect(response.body).toEqual(UNAUTHENTICATED_BODY);
    });
  });

  describe('POST /api/bookings/:id/cancel', () => {
    it('cancels the caller’s confirmed booking and returns the seats without changing capacity', async () => {
      const app = buildTestApp(client);
      const owner = await newUserSession(app);
      const event = await insertBookableEvent();
      const booking = await bookTickets(app, owner, event.id, 2);
      expect(await readInventory(client, event.id)).toEqual({ capacity: 10, seatsAvailable: 4 });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${owner.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        ...booking,
        status: 'cancelled',
        cancelledAt: expect.any(String),
      });
      expectRecentTimestamp(response.body.cancelledAt);
      expect(await readBookingRow(client, booking.id)).toMatchObject({
        status: 'cancelled',
        cancelledAt: new Date(response.body.cancelledAt),
      });
      expect(await readInventory(client, event.id)).toEqual({ capacity: 10, seatsAvailable: 6 });
    });

    it.each([
      {
        description: 'a booking id that does not exist',
        caller: 'owner',
        target: '999999999999',
        status: 404,
        body: BOOKING_NOT_FOUND_BODY,
      },
      {
        description: 'a non-numeric booking id',
        caller: 'owner',
        target: 'not-a-number',
        status: 404,
        body: BOOKING_NOT_FOUND_BODY,
      },
      {
        description: "another user's booking",
        caller: 'otherUser',
        status: 404,
        body: BOOKING_NOT_FOUND_BODY,
      },
      {
        description: "another user's booking, even for an admin",
        caller: 'admin',
        status: 404,
        body: BOOKING_NOT_FOUND_BODY,
      },
      {
        description: 'an already-cancelled booking',
        caller: 'owner',
        arrange: 'cancel',
        status: 409,
        body: ALREADY_CANCELLED_BODY,
      },
      {
        description: 'a booking for an event that has started',
        caller: 'owner',
        arrange: 'start',
        status: 409,
        body: EVENT_ALREADY_STARTED_BODY,
      },
      {
        description: 'a request without a token',
        caller: 'none',
        status: 401,
        body: UNAUTHENTICATED_BODY,
      },
    ] as const)(
      'rejects cancelling $description and leaves the booking and seats unchanged',
      async (scenario) => {
        const app = buildTestApp(client);
        const owner = await newUserSession(app);
        const event = await insertBookableEvent();
        const booking = await bookTickets(app, owner, event.id, 2);
        if ('arrange' in scenario && scenario.arrange === 'cancel') {
          await cancelInDatabase(client, booking.id);
        }
        if ('arrange' in scenario && scenario.arrange === 'start') {
          await client.query(
            "UPDATE events SET starts_at = clock_timestamp() - interval '1 hour' WHERE id = $1",
            [event.id],
          );
        }
        const bookingBefore = await readBookingRow(client, booking.id);
        const inventoryBefore = await readInventory(client, event.id);

        const caller =
          scenario.caller === 'owner'
            ? owner
            : scenario.caller === 'otherUser'
              ? await newUserSession(app)
              : scenario.caller === 'admin'
                ? await newAdminSession(app, client)
                : undefined;
        const target = 'target' in scenario ? scenario.target : booking.id;
        const call = request(app).post(`/api/bookings/${target}/cancel`);
        const response = await (caller ? call.set('Authorization', `Bearer ${caller.accessToken}`) : call);

        expect(response.status).toBe(scenario.status);
        expect(response.body).toEqual(scenario.body);
        expect(await readBookingRow(client, booking.id)).toEqual(bookingBefore);
        expect(await readInventory(client, event.id)).toEqual(inventoryBefore);
      },
    );
  });
});
