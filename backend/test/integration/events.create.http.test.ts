import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

/** A complete, valid request. 19:30 in India is 14:00 UTC. */
function validEvent() {
  return {
    code: `EVT-${randomUUID().slice(0, 8).toUpperCase()}`,
    name: 'Indie Night Live',
    venue: 'Phoenix Arena, Pune',
    category: 'concert',
    startsAt: '2030-03-15T19:30:00+05:30',
    ticketPricePaise: 149900,
    seatsAvailable: 120,
  };
}

const REQUIRED_FIELDS = [
  'code',
  'name',
  'venue',
  'category',
  'startsAt',
  'ticketPricePaise',
  'seatsAvailable',
] as const;

describe('POST /api/events', () => {
  const client = useTransactionalTestDatabase();

  async function countEventsWithCode(code: string): Promise<number> {
    const { rows } = await client.query<{ count: string }>(
      'SELECT count(*) FROM events WHERE code = $1',
      [code],
    );
    return Number(rows[0]?.count);
  }

  it('lets an admin create an event and stores every field', async () => {
    const app = buildTestApp(client);
    const admin = await newAdminSession(app, client);
    const event = validEvent();

    const response = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send(event);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: expect.any(String),
      code: event.code,
      name: event.name,
      venue: event.venue,
      category: event.category,
      startsAt: '2030-03-15T14:00:00.000Z',
      ticketPricePaise: 149900,
      seatsAvailable: 120,
    });

    const { rows } = await client.query(
      `SELECT code, name, venue, category, starts_at, ticket_price_paise, seats_available, capacity
       FROM events WHERE id = $1`,
      [response.body.id],
    );
    expect(rows).toEqual([
      {
        code: event.code,
        name: event.name,
        venue: event.venue,
        category: event.category,
        starts_at: new Date('2030-03-15T14:00:00.000Z'),
        ticket_price_paise: 149900,
        seats_available: 120,
        capacity: 120,
      },
    ]);
  });

  it('rejects an unauthenticated request with 401 and stores nothing', async () => {
    const event = validEvent();

    const response = await request(buildTestApp(client)).post('/api/events').send(event);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
    });
    expect(await countEventsWithCode(event.code)).toBe(0);
  });

  it('rejects a regular user with 403 and stores nothing', async () => {
    const app = buildTestApp(client);
    const user = await newUserSession(app);
    const event = validEvent();

    const response = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send(event);

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action' },
    });
    expect(await countEventsWithCode(event.code)).toBe(0);
  });

  it('rejects a duplicate event code with 409 and keeps the first event only', async () => {
    const app = buildTestApp(client);
    const admin = await newAdminSession(app, client);
    const first = validEvent();
    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send(first);
    expect(created.status).toBe(201);

    const response = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send({ ...validEvent(), code: first.code, name: 'A Different Event' });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: 'EVENT_CODE_ALREADY_EXISTS', message: 'Event code is already in use' },
    });
    expect(await countEventsWithCode(first.code)).toBe(1);
  });

  it.each(REQUIRED_FIELDS)('rejects a request without %s with 400', async (field) => {
    const app = buildTestApp(client);
    const admin = await newAdminSession(app, client);
    const event = validEvent();
    const { [field]: _omitted, ...incomplete } = event;

    const response = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send(incomplete);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'VALIDATION_FAILED', message: expect.stringContaining(field) },
    });
    expect(await countEventsWithCode(event.code)).toBe(0);
  });

  it.each([
    { description: 'a negative ticket price', field: 'ticketPricePaise', change: { ticketPricePaise: -1 } },
    { description: 'a negative seat count', field: 'seatsAvailable', change: { seatsAvailable: -5 } },
    { description: 'a fractional seat count', field: 'seatsAvailable', change: { seatsAvailable: 2.5 } },
  ])('rejects $description with 400', async ({ field, change }) => {
    const app = buildTestApp(client);
    const admin = await newAdminSession(app, client);
    const event = { ...validEvent(), ...change };

    const response = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${admin.accessToken}`)
      .send(event);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'VALIDATION_FAILED', message: expect.stringContaining(field) },
    });
    expect(await countEventsWithCode(event.code)).toBe(0);
  });
});
