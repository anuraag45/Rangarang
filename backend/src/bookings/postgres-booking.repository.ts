import type { ClientBase, Pool } from 'pg';
import { withTransaction } from '../db/transaction.js';
import { EventNotFoundError } from '../events/event-not-found.error.js';
import type { Booking, BookingRepository } from './booking.service.js';
import { EventAlreadyStartedError } from './event-already-started.error.js';
import { InsufficientSeatsError } from './insufficient-seats.error.js';

/** pg returns bigint columns as text, so id, userId, eventId and totalPricePaise stay exact. */
const BOOKING_COLUMNS = `id,
  user_id           AS "userId",
  event_id          AS "eventId",
  tickets,
  unit_price_paise  AS "unitPricePaise",
  total_price_paise AS "totalPricePaise",
  status,
  booked_at         AS "bookedAt"`;

/** Stores bookings in PostgreSQL and keeps event seat inventory in step with them. */
export class PostgresBookingRepository implements BookingRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  create(userId: string, eventId: string, tickets: number): Promise<Booking> {
    return withTransaction(this.db, async (tx) => {
      // 1. Take the event row lock and nothing else. Any wait for a competing
      //    transaction happens here, before a single rule has been checked.
      const { rowCount } = await tx.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [
        eventId,
      ]);
      if (rowCount === 0) {
        throw new EventNotFoundError();
      }

      // 2. A new statement, started while we hold the lock: clock_timestamp() is the
      //    time now, and the snapshot includes every booking committed before us.
      //    The decrement and the insert stay in one statement, so they succeed or
      //    fail together, and the transaction rolls both back on any later error.
      const { rows } = await tx.query<Booking>(
        `WITH reserved AS (
           UPDATE events
           SET seats_available = seats_available - $3::integer
           WHERE id = $2::bigint
             AND starts_at > clock_timestamp()
             AND seats_available >= $3::integer
           RETURNING id, ticket_price_paise
         )
         INSERT INTO bookings
           (user_id, event_id, tickets, unit_price_paise, total_price_paise, booked_at)
         SELECT $1::bigint, reserved.id, $3::integer, reserved.ticket_price_paise,
                reserved.ticket_price_paise::bigint * $3::integer, clock_timestamp()
         FROM reserved
         RETURNING ${BOOKING_COLUMNS}`,
        [userId, eventId, tickets],
      );
      const [booking] = rows;
      if (booking) {
        return booking;
      }

      // 3. Still under the lock, so the reason cannot change before we read it.
      const { rows: reasons } = await tx.query<{ started: boolean }>(
        'SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1',
        [eventId],
      );
      throw reasons[0]?.started ? new EventAlreadyStartedError() : new InsufficientSeatsError();
    });
  }
}
