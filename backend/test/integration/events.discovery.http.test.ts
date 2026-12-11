import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Fixtures sit whole hours or days away from now, so clock drift can't move them across "now". */
function fromNow(ms: number): Date {
  return new Date(Date.now() + ms);
}

const UNAUTHENTICATED_BODY = {
  error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
};

describe('event discovery', () => {
  const client = useTransactionalTestDatabase();

  // Each test starts from an empty events table; the per-test rollback restores it.
  beforeEach(async () => {
    await client.query('DELETE FROM events');
  });

  /** Sends a GET as a freshly registered regular user. */
  async function getAsUser(path: string, query: object = {}) {
    const app = buildTestApp(client);
    const user = await newUserSession(app);
    return request(app).get(path).set('Authorization', `Bearer ${user.accessToken}`).query(query);
  }

  describe('GET /api/events', () => {
    it.each(['user', 'admin'] as const)('returns upcoming events to a signed-in %s', async (role) => {
      const app = buildTestApp(client);
      const session = role === 'admin' ? await newAdminSession(app, client) : await newUserSession(app);
      const upcoming = await insertEvent(client, { startsAt: fromNow(3 * DAY_MS) });

      const response = await request(app)
        .get('/api/events')
        .set('Authorization', `Bearer ${session.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual([upcoming]);
    });

    it('rejects an unauthenticated request with 401', async () => {
      await insertEvent(client, { startsAt: fromNow(3 * DAY_MS) });

      const response = await request(buildTestApp(client)).get('/api/events');

      expect(response.status).toBe(401);
      expect(response.body).toEqual(UNAUTHENTICATED_BODY);
    });

    it('excludes past and already-started events', async () => {
      await insertEvent(client, { name: 'Yesterday', startsAt: fromNow(-DAY_MS) });
      await insertEvent(client, { name: 'Started an hour ago', startsAt: fromNow(-HOUR_MS) });
      const upcoming = await insertEvent(client, { name: 'Next week', startsAt: fromNow(7 * DAY_MS) });

      const response = await getAsUser('/api/events');

      expect(response.status).toBe(200);
      expect(response.body).toEqual([upcoming]);
    });

    it('orders events by start time, then by id for events that start together', async () => {
      const sameStart = fromNow(2 * DAY_MS);
      const later = await insertEvent(client, { name: 'Later', startsAt: fromNow(5 * DAY_MS) });
      const firstOfPair = await insertEvent(client, { name: 'Pair A', startsAt: sameStart });
      const earliest = await insertEvent(client, { name: 'Earliest', startsAt: fromNow(DAY_MS) });
      const secondOfPair = await insertEvent(client, { name: 'Pair B', startsAt: sameStart });

      const response = await getAsUser('/api/events');

      expect(response.status).toBe(200);
      expect(response.body).toEqual([earliest, firstOfPair, secondOfPair, later]);
    });

    it('includes sold-out upcoming events', async () => {
      const soldOut = await insertEvent(client, {
        startsAt: fromNow(3 * DAY_MS),
        seatsAvailable: 0,
        capacity: 100,
      });

      const response = await getAsUser('/api/events');

      expect(response.status).toBe(200);
      expect(response.body).toEqual([soldOut]);
    });

    it('returns an empty array when no events are upcoming', async () => {
      await insertEvent(client, { startsAt: fromNow(-DAY_MS) });

      const response = await getAsUser('/api/events');

      expect(response.status).toBe(200);
      expect(response.body).toEqual([]);
    });
  });

  describe('GET /api/events/search', () => {
    it('rejects an unauthenticated request with 401', async () => {
      const response = await request(buildTestApp(client))
        .get('/api/events/search')
        .query({ name: 'night' });

      expect(response.status).toBe(401);
      expect(response.body).toEqual(UNAUTHENTICATED_BODY);
    });

    it('matches part of the name, ignoring case', async () => {
      const indie = await insertEvent(client, { name: 'Indie Night Live', startsAt: fromNow(DAY_MS) });
      const comedy = await insertEvent(client, { name: 'Late Night Comedy', startsAt: fromNow(2 * DAY_MS) });
      await insertEvent(client, { name: 'Jazz Evening', startsAt: fromNow(3 * DAY_MS) });

      const response = await getAsUser('/api/events/search', { name: 'NIGHT' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([indie, comedy]);
    });

    it('matches part of the venue, ignoring case', async () => {
      const phoenix = await insertEvent(client, { venue: 'Phoenix Arena, Pune', startsAt: fromNow(DAY_MS) });
      await insertEvent(client, { venue: 'Blue Frog', startsAt: fromNow(2 * DAY_MS) });
      const dome = await insertEvent(client, { venue: 'NSCI Dome Arena', startsAt: fromNow(3 * DAY_MS) });

      const response = await getAsUser('/api/events/search', { venue: 'arena' });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([phoenix, dome]);
    });

    it('matches the whole category, ignoring case', async () => {
      const lower = await insertEvent(client, { category: 'concert', startsAt: fromNow(DAY_MS) });
      const capitalised = await insertEvent(client, { category: 'Concert', startsAt: fromNow(2 * DAY_MS) });
      await insertEvent(client, { category: 'conference', startsAt: fromNow(3 * DAY_MS) });

      const whole = await getAsUser('/api/events/search', { category: 'CONCERT' });
      const partial = await getAsUser('/api/events/search', { category: 'con' });

      expect(whole.status).toBe(200);
      expect(whole.body).toEqual([lower, capitalised]);
      expect(partial.status).toBe(200);
      expect(partial.body).toEqual([]);
    });

    it('includes events exactly on both date boundaries', async () => {
      const from = fromNow(10 * DAY_MS);
      const to = fromNow(20 * DAY_MS);
      const atFrom = await insertEvent(client, { startsAt: from });
      const atTo = await insertEvent(client, { startsAt: to });
      await insertEvent(client, { startsAt: new Date(from.getTime() - 1000) });
      await insertEvent(client, { startsAt: new Date(to.getTime() + 1000) });

      const response = await getAsUser('/api/events/search', {
        from: from.toISOString(),
        to: to.toISOString(),
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([atFrom, atTo]);
    });

    it('includes events exactly on both price boundaries', async () => {
      await insertEvent(client, { ticketPricePaise: 49_999, startsAt: fromNow(DAY_MS) });
      const atMin = await insertEvent(client, { ticketPricePaise: 50_000, startsAt: fromNow(2 * DAY_MS) });
      const atMax = await insertEvent(client, { ticketPricePaise: 100_000, startsAt: fromNow(3 * DAY_MS) });
      await insertEvent(client, { ticketPricePaise: 100_001, startsAt: fromNow(4 * DAY_MS) });

      const response = await getAsUser('/api/events/search', {
        minPricePaise: 50_000,
        maxPricePaise: 100_000,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([atMin, atMax]);
    });

    it('requires every given filter to match', async () => {
      const match = await insertEvent(client, {
        name: 'Indie Night Live',
        category: 'concert',
        ticketPricePaise: 50_000,
        startsAt: fromNow(DAY_MS),
      });
      await insertEvent(client, {
        name: 'Indie Night Live',
        category: 'concert',
        ticketPricePaise: 150_000,
        startsAt: fromNow(2 * DAY_MS),
      });
      await insertEvent(client, {
        name: 'Night of Ideas',
        category: 'conference',
        ticketPricePaise: 50_000,
        startsAt: fromNow(3 * DAY_MS),
      });
      await insertEvent(client, {
        name: 'Jazz Evening',
        category: 'concert',
        ticketPricePaise: 50_000,
        startsAt: fromNow(4 * DAY_MS),
      });

      const response = await getAsUser('/api/events/search', {
        name: 'night',
        category: 'concert',
        maxPricePaise: 100_000,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([match]);
    });

    it('excludes past events even when the date range covers them', async () => {
      await insertEvent(client, { name: 'Past Night', startsAt: fromNow(-2 * DAY_MS) });
      const upcoming = await insertEvent(client, { name: 'Next Night', startsAt: fromNow(2 * DAY_MS) });

      const response = await getAsUser('/api/events/search', {
        name: 'night',
        from: fromNow(-7 * DAY_MS).toISOString(),
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual([upcoming]);
    });

    it.each([
      { description: 'a malformed from date', field: 'from', query: { from: 'next-week' } },
      { description: 'a malformed to date', field: 'to', query: { to: '2030-13-45T00:00:00Z' } },
      { description: 'a non-numeric minimum price', field: 'minPricePaise', query: { minPricePaise: 'abc' } },
      { description: 'a negative maximum price', field: 'maxPricePaise', query: { maxPricePaise: '-1' } },
      { description: 'a fractional minimum price', field: 'minPricePaise', query: { minPricePaise: '1.5' } },
      {
        description: 'a minimum price above the maximum',
        field: 'minPricePaise',
        query: { minPricePaise: '2000', maxPricePaise: '1000' },
      },
      {
        description: 'a from date after the to date',
        field: 'from',
        query: {
          from: new Date(Date.now() + 20 * DAY_MS).toISOString(),
          to: new Date(Date.now() + 10 * DAY_MS).toISOString(),
        },
      },
    ])('rejects $description with 400', async ({ field, query }) => {
      const response = await getAsUser('/api/events/search', query);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: { code: 'VALIDATION_FAILED', message: expect.stringContaining(field) },
      });
    });
  });
});
