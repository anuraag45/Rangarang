import type { Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildTestApp } from '../support/test-app.js';
import { bookTickets, readBookingRow } from '../support/test-bookings.js';
import { useTransactionalTestDatabase } from '../support/test-database.js';
import { insertEvent, readInventory } from '../support/test-events.js';
import { newAdminSession, newUserSession } from '../support/test-sessions.js';

const CHECK_INS = '/api/admin/check-ins';
const BEARER = { type: 'bearer' } as const;

function lookup(app: Express, token: string, identifier: string) {
  return request(app).post(`${CHECK_INS}/lookup`).auth(token, BEARER).send({ identifier });
}

function confirm(app: Express, token: string, reference: string) {
  return request(app).post(CHECK_INS).auth(token, BEARER).send({ reference, tickets: 1, adminId: '1' });
}

describe('admin check-in', () => {
  const db = useTransactionalTestDatabase();

  async function group() {
    const app = buildTestApp(db);
    const admin = await newAdminSession(app, db);
    const owner = await newUserSession(app);
    const event = await insertEvent(db, { startsAt: new Date(Date.now() + 86_400_000), seatsAvailable: 8, ticketPricePaise: 149950 });
    const booking = await bookTickets(app, owner, event.id, 3);
    return { app, admin, owner, event, booking, reference: `RR-${booking.id}` };
  }

  it('looks up a group by reference or QR and records the group only on explicit confirmation', async () => {
    const { app, admin, owner, event, booking, reference } = await group();
    const expected = {
      reference, tickets: 3, bookingStatus: 'confirmed', attendance: null,
      event: { name: event.name, venue: event.venue, startsAt: event.startsAt },
    };
    const manual = await lookup(app, admin.accessToken, reference);
    expect(manual.status).toBe(200);
    expect(manual.headers['cache-control']).toContain('no-store');
    expect(manual.body).toEqual(expected);
    const { body: digitalTicket } = await request(app).get(`/api/bookings/${booking.id}/ticket`).auth(owner.accessToken, BEARER);
    const scan = await lookup(app, admin.accessToken, digitalTicket.qrPayload);
    expect(scan.status).toBe(200);
    expect(scan.body).toEqual(expected);
    expect(scan.text).not.toContain(digitalTicket.qrPayload);
    const storedBooking = await readBookingRow(db, booking.id);

    const admitted = await confirm(app, admin.accessToken, reference);
    expect(admitted.status).toBe(201);
    expect(admitted.body).toEqual({ outcome: 'checked_in', ticket: {
      ...expected, attendance: { checkedInAt: expect.any(String), checkedInBy: admin.id },
    } });
    const { rows } = await db.query(
      'SELECT checked_in_at, checked_in_by FROM booking_check_ins WHERE booking_id = $1', [booking.id],
    );
    expect(rows).toEqual([{ checked_in_at: new Date(admitted.body.ticket.attendance.checkedInAt), checked_in_by: admin.id }]);
    expect(await readBookingRow(db, booking.id)).toEqual(storedBooking);
    expect(await readInventory(db, event.id)).toEqual({ capacity: 8, seatsAvailable: 5 });
  });

  it.each([`${CHECK_INS}/lookup`, CHECK_INS])('requires authentication and admin authorization at %s', async (path) => {
    const app = buildTestApp(db);
    const owner = await newUserSession(app);
    expect((await request(app).post(path).send({})).status).toBe(401);
    expect((await request(app).post(path).auth(owner.accessToken, BEARER).send({})).status).toBe(403);
  });

  it.each([
    { identifier: 'rangarang:ticket:v1:bad-qr', status: 400 },
    { identifier: 'RR-0', status: 400 },
    { identifier: 'RR-9223372036854775808', status: 400 },
    { identifier: 'RR-9223372036854775807', status: 404 },
    { identifier: 'rangarang:ticket:v1:11111111-1111-4111-8111-111111111111', status: 404 },
  ])('rejects a malformed or missing identifier with $status', async ({ identifier, status }) => {
    const app = buildTestApp(db);
    const admin = await newAdminSession(app, db);
    const result = await lookup(app, admin.accessToken, identifier);
    expect(result.status).toBe(status);
    expect(result.body.error.code).toBe('INVALID_TICKET');
  });

  it('refuses an invalid reference when confirming directly', async () => {
    const app = buildTestApp(db);
    const admin = await newAdminSession(app, db);
    for (const [reference, status] of [['31', 400], ['RR-9223372036854775807', 404]] as const) {
      const result = await confirm(app, admin.accessToken, reference);
      expect(result.status).toBe(status);
      expect(result.body.error.code).toBe('INVALID_TICKET');
    }
  });

  it('rejects a cancelled booking that was never checked in', async () => {
    const { app, admin, owner, booking, reference } = await group();
    const cancellation = await request(app).post(`/api/bookings/${booking.id}/cancel`).auth(owner.accessToken, BEARER);
    expect(cancellation.status).toBe(200);
    const preview = await lookup(app, admin.accessToken, reference);
    expect(preview.body).toMatchObject({ bookingStatus: 'cancelled', attendance: null });
    const denied = await confirm(app, admin.accessToken, reference);
    expect(denied.status).toBe(409);
    expect(denied.body).toMatchObject({ outcome: 'cancelled', ticket: preview.body, error: { code: 'TICKET_CANCELLED' } });
  });

  it('preserves the original attendance on duplicate confirmation and cancellation after check-in', async () => {
    const { app, admin, owner, booking, event, reference } = await group();
    const secondAdmin = await newAdminSession(app, db);
    const first = await confirm(app, admin.accessToken, reference);
    expect(first.status).toBe(201);
    const duplicate = await confirm(app, secondAdmin.accessToken, reference);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      outcome: 'already_checked_in', ticket: first.body.ticket,
      error: { code: 'ALREADY_CHECKED_IN', message: expect.any(String) },
    });

    const cancel = await request(app).post(`/api/bookings/${booking.id}/cancel`).auth(owner.accessToken, BEARER);
    expect(cancel.status).toBe(200);
    expect(await readInventory(db, event.id)).toEqual({ capacity: 8, seatsAvailable: 8 });
    const checked = await lookup(app, secondAdmin.accessToken, reference);
    expect(checked.body).toEqual({ ...first.body.ticket, bookingStatus: 'cancelled' });
    const cancelled = await confirm(app, admin.accessToken, reference);
    expect(cancelled.status).toBe(409);
    expect(cancelled.body).toMatchObject({ outcome: 'cancelled', ticket: checked.body });
  });

  it('imposes no event-time limit on check-in for a confirmed booking', async () => {
    const { app, admin, event, reference } = await group();
    await db.query("UPDATE events SET starts_at = clock_timestamp() - interval '1 hour' WHERE id = $1", [event.id]);
    const admitted = await confirm(app, admin.accessToken, reference);
    expect(admitted.status).toBe(201);
  });
});
