import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const START = '2035-03-15T14:00:00.000Z';
const END = '2035-03-15T16:00:00.000Z';
const EMPTY_METADATA = { description: null, endsAt: null, accessibilityInfo: null };

function newEvent() {
  return {
    code: `DETAILS-${randomUUID()}`, name: 'Indie Night', venue: 'Phoenix Arena, Pune',
    category: 'concert', startsAt: START, ticketPricePaise: 149900, seatsAvailable: 8,
  };
}

describe('event details', () => {
  const client = useTransactionalTestDatabase();

  it('returns a legacy event with null metadata without changing the list response', async () => {
    const app = buildTestApp(client);
    const user = await newUserSession(app);
    const event = await insertEvent(client, { startsAt: new Date(START) });
    const read = await request(app).get(`/api/events/${event.id}`).auth(user.accessToken, { type: 'bearer' });
    expect(read.status).toBe(200);
    expect(read.body).toEqual({ ...event, ...EMPTY_METADATA });

    const list = await request(app).get('/api/events').auth(user.accessToken, { type: 'bearer' });
    expect(list.body.find(({ id }: { id: string }) => id === event.id)).toEqual(event);
  });

  it('requires authentication before looking up an event', async () => {
    const response = await request(buildTestApp(client)).get('/api/events/invalid');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each(['not-an-id', '9223372036854775807'])('returns the event error for %s', async (id) => {
    const app = buildTestApp(client);
    const user = await newUserSession(app);
    const response = await request(app).get(`/api/events/${id}`).auth(user.accessToken, { type: 'bearer' });
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('EVENT_NOT_FOUND');
  });

  it('lets authenticated users view a started or sold-out event by ID', async () => {
    const app = buildTestApp(client);
    const user = await newUserSession(app);
    const started = await insertEvent(client, { startsAt: new Date(0) });
    const soldOut = await insertEvent(client, { startsAt: new Date(START), seatsAvailable: 0 });
    for (const event of [started, soldOut]) {
      const result = await request(app).get(`/api/events/${event.id}`).auth(user.accessToken, { type: 'bearer' });
      expect(result.status).toBe(200);
      expect(result.body).toEqual({ ...event, ...EMPTY_METADATA });
    }
  });

  it('trims and stores admin metadata, preserves omitted fields and clears explicit nulls', async () => {
    const app = buildTestApp(client);
    const { accessToken } = await newAdminSession(app, client);
    const bearer = { type: 'bearer' } as const;
    const input = newEvent();
    const created = await request(app).post('/api/events').auth(accessToken, bearer).send({
      ...input, description: '  Live music\nTwo acts  ', accessibilityInfo: '  Step-free entrance  ',
      endsAt: '2035-03-15T21:30:00+05:30',
    });
    const { seatsAvailable, ...edit } = input;
    const { id } = created.body;
    const path = `/api/events/${id}`;
    expect(created.status).toBe(201);
    expect(created.body).toEqual({ id, ...input });

    const read = () => request(app).get(path).auth(accessToken, bearer);
    expect((await read()).body).toEqual({
      id, ...input, description: 'Live music\nTwo acts', accessibilityInfo: 'Step-free entrance', endsAt: END,
    });

    const updated = await request(app).put(path).auth(accessToken, bearer).send({
      ...edit, name: 'Indie Night Encore', description: null, accessibilityInfo: 'Reserved accessible seating',
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toEqual({ id, ...edit, name: 'Indie Night Encore', seatsAvailable });
    expect((await read()).body).toMatchObject({
      description: null, accessibilityInfo: 'Reserved accessible seating', endsAt: END,
    });

    const cleared = await request(app).put(path).auth(accessToken, bearer).send({ ...edit, ...EMPTY_METADATA });
    expect(cleared.status).toBe(200);
    expect((await read()).body).toMatchObject(EMPTY_METADATA);
  });

  it('continues to forbid regular users from writing metadata', async () => {
    const app = buildTestApp(client);
    const { accessToken } = await newUserSession(app);
    const bearer = { type: 'bearer' } as const;
    const event = await insertEvent(client, { startsAt: new Date(START) });
    const input = { ...newEvent(), description: 'Details' };
    expect((await request(app).post('/api/events').auth(accessToken, bearer).send(input)).status).toBe(403);
    expect((await request(app).put(`/api/events/${event.id}`).auth(accessToken, bearer).send(input)).status).toBe(403);
  });

  it.each([
    { field: 'description', value: ' '.repeat(4) },
    { field: 'description', value: 'a'.repeat(5001) },
    { field: 'description', value: 'null\u0000byte' },
    { field: 'accessibilityInfo', value: 42 },
    { field: 'accessibilityInfo', value: 'a'.repeat(1001) },
    { field: 'endsAt', value: '2035-03-15T16:00:00' },
    { field: 'endsAt', value: START },
    { field: 'endsAt', value: '2035-03-15T19:29:00+05:30' },
  ])('rejects invalid $field on create before inserting a record', async ({ field, value }) => {
    const app = buildTestApp(client);
    const { accessToken } = await newAdminSession(app, client);
    const input = newEvent();
    const result = await request(app).post('/api/events').auth(accessToken, { type: 'bearer' })
      .send({ ...input, [field]: value });
    expect(result.status).toBe(400);
    expect(result.body.error).toMatchObject({ code: 'VALIDATION_FAILED', message: expect.stringContaining(field) });
    const { rowCount } = await client.query('SELECT 1 FROM events WHERE code = $1', [input.code]);
    expect(rowCount).toBe(0);
  });

  it('rejects invalid explicit and retained end times on update without changing the event', async () => {
    const app = buildTestApp(client);
    const { accessToken } = await newAdminSession(app, client);
    const bearer = { type: 'bearer' } as const;
    const input = newEvent();
    const created = await request(app).post('/api/events').auth(accessToken, bearer).send({ ...input, endsAt: END });
    expect(created.status).toBe(201);
    const path = `/api/events/${created.body.id}`;
    const { seatsAvailable: _seats, ...edit } = input;
    for (const change of [{ endsAt: START }, { startsAt: END }]) {
      await client.query('SAVEPOINT rejected_event_end');
      const result = await request(app).put(path).auth(accessToken, bearer).send({ ...edit, ...change });
      await client.query('ROLLBACK TO SAVEPOINT rejected_event_end');
      await client.query('RELEASE SAVEPOINT rejected_event_end');
      expect(result.status).toBe(400);
      expect(result.body.error).toMatchObject({ code: 'VALIDATION_FAILED', message: expect.stringContaining('endsAt') });
    }
    expect((await request(app).get(path).auth(accessToken, bearer)).body).toMatchObject({ startsAt: START, endsAt: END });
  });
});
