import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createAuthenticate } from '../../src/auth/auth.middleware.js';
import { JwtTokenIssuer } from '../../src/auth/jwt-token.issuer.js';
import { BookingService, type BookingRepository } from '../../src/bookings/booking.service.js';
import { createBookingsRouter } from '../../src/bookings/bookings.routes.js';
import { buildTestApp } from '../support/test-app.js';
import { TEST_JWT_SECRET } from '../support/test-auth.js';
import { bookTickets } from '../support/test-bookings.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent, readInventory } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const BEARER = { type: 'bearer' } as const;
const PAYLOAD = /^rangarang:ticket:v1:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('GET /api/bookings/:id/ticket', () => {
  const db = useTransactionalTestDatabase();

  async function setup() {
    const app = buildTestApp(db);
    const owner = await newUserSession(app);
    const event = await insertEvent(db, {
      startsAt: new Date(Date.now() + 86_400_000), name: 'Rangarang Live', venue: 'Pune',
      seatsAvailable: 8, ticketPricePaise: 149950,
    });
    return { app, owner, event };
  }

  it('issues a stable ticket for an existing booking with the original quantity and total', async () => {
    const { app, owner, event } = await setup();
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO bookings (user_id,event_id,tickets,unit_price_paise,total_price_paise)
       VALUES ($1,$2,3,149950,449850) RETURNING id`, [owner.id, event.id],
    );
    const id = rows[0]!.id;
    await db.query('UPDATE events SET ticket_price_paise = 170000 WHERE id = $1', [event.id]);
    const ticketPath = `/api/bookings/${id}/ticket`;
    const first = await request(app).get(ticketPath).auth(owner.accessToken, BEARER);
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toContain('no-store');
    expect(first.body).toEqual({
      reference: `RR-${id}`, qrPayload: expect.stringMatching(PAYLOAD),
      tickets: 3, totalPricePaise: '449850', status: 'confirmed',
      event: { name: event.name, venue: event.venue, startsAt: event.startsAt },
    });
    const second = await request(app).get(ticketPath).auth(owner.accessToken, BEARER);
    expect(second.body).toEqual(first.body);
    const history = await request(app).get('/api/bookings/me').auth(owner.accessToken, BEARER);
    expect(history.body[0]).not.toHaveProperty('qrPayload');
    expect(history.body[0]).not.toHaveProperty('reference');
  });

  it('rejects an unauthenticated request before looking up the booking', async () => {
    const response = await request(buildTestApp(db)).get('/api/bookings/123/ticket');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('conceals tickets from other users and admins without generating identifiers', async () => {
    const { app, owner, event } = await setup();
    const booking = await bookTickets(app, owner, event.id, 1);
    const other = await newUserSession(app);
    const admin = await newAdminSession(app, db);
    for (const caller of [other, admin]) {
      const response = await request(app).get(`/api/bookings/${booking.id}/ticket`).auth(caller.accessToken, BEARER);
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ error: { code: 'BOOKING_NOT_FOUND' } });
    }
    const { rows } = await db.query('SELECT ticket_qr_id FROM bookings WHERE id = $1', [booking.id]);
    expect(rows).toEqual([{ ticket_qr_id: null }]);
    const missing = await request(app).get('/api/bookings/9223372036854775807/ticket').auth(owner.accessToken, BEARER);
    expect(missing.body).toMatchObject({ error: { code: 'BOOKING_NOT_FOUND' } });
  });

  it('never accepts a reference or QR payload as account or cancellation authorization', async () => {
    const { app, event, owner } = await setup();
    const booking = await bookTickets(app, owner, event.id, 2);
    const path = `/api/bookings/${booking.id}/ticket`;
    const { body, status } = await request(app).get(path).auth(owner.accessToken, BEARER);
    expect(status).toBe(200);
    for (const identifier of [body.reference, body.qrPayload, body.qrPayload.split(':').at(-1)]) {
      expect((await request(app).get(path).auth(identifier, BEARER)).status).toBe(401);
      const cancel = await request(app).post(`/api/bookings/${encodeURIComponent(identifier)}/cancel`).auth(owner.accessToken, BEARER);
      expect(cancel.status).toBe(404);
    }
    expect(await readInventory(db, event.id)).toEqual({ capacity: 8, seatsAvailable: 6 });
  });

  it('keeps the reference and original value after cancellation but withholds the QR payload', async () => {
    const { app, owner, event } = await setup();
    const booking = await bookTickets(app, owner, event.id, 2);
    const endpoint = `/api/bookings/${booking.id}`;
    const ticket = () => request(app).get(`${endpoint}/ticket`).auth(owner.accessToken, BEARER);
    const before = await ticket();
    expect(before.status).toBe(200);
    expect(before.body.qrPayload).toMatch(PAYLOAD);
    const cancellation = await request(app).post(`${endpoint}/cancel`).auth(owner.accessToken, BEARER);
    expect(cancellation.status).toBe(200);
    expect(cancellation.body).not.toHaveProperty('qrPayload');
    const after = await ticket();
    expect(after.status).toBe(200);
    expect(after.body).toEqual({ ...before.body, status: 'cancelled', qrPayload: null });
    expect(await readInventory(db, event.id)).toEqual({ capacity: 8, seatsAvailable: 8 });
    const { rows } = await db.query('SELECT ticket_qr_id FROM bookings WHERE id = $1', [booking.id]);
    expect(rows).toEqual([{ ticket_qr_id: before.body.qrPayload.split(':').at(-1) }]);
  });
});

it('keeps ticket generation errors private and independent of booking and cancellation', async () => {
  const failure = new Error('database detail with a private ticket identifier');
  const repo: BookingRepository = {
    create: vi.fn(), findByUser: vi.fn(), cancel: vi.fn(), getTicket: vi.fn().mockRejectedValue(failure),
  };
  const app = express();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  app.use('/api', createBookingsRouter(new BookingService(repo), createAuthenticate(TEST_JWT_SECRET)));
  const token = await new JwtTokenIssuer(TEST_JWT_SECRET).issue({ id: '1', role: 'user' });
  try {
    const result = await request(app).get('/api/bookings/1/ticket').auth(token, BEARER);
    expect(result.status).toBe(500);
    expect(result.body).toMatchObject({ error: { code: 'TICKET_UNAVAILABLE' } });
    expect(result.text).not.toContain(failure.message);
    expect(log).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
    expect(repo.cancel).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
