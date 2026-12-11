import type { Express } from 'express';
import type { ClientBase, Pool } from 'pg';
import request from 'supertest';
import { expect } from 'vitest';
import type { TestSession } from './test-sessions.js';

/** A booking as POST /api/events/:id/book returns it. */
export interface ApiBooking {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: string;
  status: 'confirmed' | 'cancelled';
  bookedAt: string;
}

/** Books through the real endpoint, so fixtures follow the same rules as users. */
export async function bookTickets(
  app: Express,
  session: TestSession,
  eventId: string,
  tickets: number,
): Promise<ApiBooking> {
  const response = await request(app)
    .post(`/api/events/${eventId}/book`)
    .set('Authorization', `Bearer ${session.accessToken}`)
    .send({ tickets });
  expect(response.status).toBe(201);
  return response.body as ApiBooking;
}

export interface BookingRow {
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: string;
  status: string;
  bookedAt: Date;
  cancelledAt: Date | null;
}

export async function readBookingRow(db: ClientBase | Pool, id: string): Promise<BookingRow | null> {
  const { rows } = await db.query<BookingRow>(
    `SELECT user_id AS "userId", event_id AS "eventId", tickets,
            unit_price_paise AS "unitPricePaise", total_price_paise AS "totalPricePaise",
            status, booked_at AS "bookedAt", cancelled_at AS "cancelledAt"
     FROM bookings WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/**
 * Cancels directly in SQL, returning the seats, so tests can arrange a cancelled
 * booking without depending on the endpoint under test.
 */
export async function cancelInDatabase(db: ClientBase | Pool, bookingId: string): Promise<void> {
  await db.query(
    `WITH cancelled AS (
       UPDATE bookings SET status = 'cancelled', cancelled_at = clock_timestamp()
       WHERE id = $1 RETURNING event_id, tickets
     )
     UPDATE events SET seats_available = seats_available + cancelled.tickets
     FROM cancelled WHERE events.id = cancelled.event_id`,
    [bookingId],
  );
}
