import type { ClientBase, Pool } from 'pg';
import { isUniqueViolation } from '../db/postgres.js';
import { withTransaction } from '../db/transaction.js';
import { EventNotFoundError } from '../events/event-not-found.error.js';
import { BookingAlreadyCancelledError } from './booking-already-cancelled.error.js';
import { BookingNotFoundError } from './booking-not-found.error.js';
import type {
  Booking,
  BookingHistoryItem,
  BookingRecord,
  BookingRepository,
  BookingTicketRecord,
} from './booking.service.js';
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

const TICKET_QR_CONSTRAINT = 'bookings_ticket_qr_id_key';
const MAX_ISSUANCE_ATTEMPTS = 3;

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

  async findByUser(userId: string): Promise<BookingHistoryItem[]> {
    // Prices come from the booking row, so later event price changes never show here.
    const { rows } = await this.db.query<
      BookingRecord & { eventName: string; eventVenue: string; eventStartsAt: Date }
    >(
      `SELECT b.id,
              b.user_id           AS "userId",
              b.event_id          AS "eventId",
              b.tickets,
              b.unit_price_paise  AS "unitPricePaise",
              b.total_price_paise AS "totalPricePaise",
              b.status,
              b.booked_at         AS "bookedAt",
              b.cancelled_at      AS "cancelledAt",
              e.name              AS "eventName",
              e.venue             AS "eventVenue",
              e.starts_at         AS "eventStartsAt"
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       WHERE b.user_id = $1
       ORDER BY b.booked_at DESC, b.id DESC`,
      [userId],
    );
    return rows.map(({ eventName, eventVenue, eventStartsAt, ...booking }) => ({
      ...booking,
      event: { name: eventName, venue: eventVenue, startsAt: eventStartsAt },
    }));
  }

  async getTicket(userId: string, bookingId: string): Promise<BookingTicketRecord> {
    for (let attempt = 1; attempt <= MAX_ISSUANCE_ATTEMPTS; attempt++) {
      try {
        return await withTransaction(this.db, async (tx) => {
          // A concurrent update rechecks these predicates after taking the row lock.
          await tx.query(
            `UPDATE bookings SET ticket_qr_id = pg_catalog.gen_random_uuid()
             WHERE id = $1 AND user_id = $2 AND status = 'confirmed' AND ticket_qr_id IS NULL`,
            [bookingId, userId],
          );

          // A fresh statement sees the committed identifier if another request issued it first.
          const { rows: [ticket] } = await tx.query<Omit<BookingTicketRecord, 'event'> & {
            eventName: string; eventVenue: string; eventStartsAt: Date;
          }>(
            `SELECT b.id, b.tickets, b.total_price_paise AS "totalPricePaise", b.status,
                    CASE WHEN b.status = 'confirmed' THEN b.ticket_qr_id END AS "qrId",
                    e.name AS "eventName", e.venue AS "eventVenue", e.starts_at AS "eventStartsAt"
             FROM bookings b JOIN events e ON e.id = b.event_id
             WHERE b.id = $1 AND b.user_id = $2`,
            [bookingId, userId],
          );
          if (!ticket) throw new BookingNotFoundError();
          const { eventName, eventVenue, eventStartsAt, ...details } = ticket;
          return { ...details, event: { name: eventName, venue: eventVenue, startsAt: eventStartsAt } };
        });
      } catch (error) {
        if (!isUniqueViolation(error, TICKET_QR_CONSTRAINT)) throw error;
        // The failed transaction is rolled back before trying a fresh random UUID.
      }
    }
    throw new Error('Could not issue a unique ticket identifier');
  }

  cancel(userId: string, bookingId: string): Promise<BookingRecord> {
    return withTransaction(this.db, async (tx) => {
      // 1. Lock the booking, but only if the caller owns it. A missing booking and
      //    someone else's booking both match no row, so both become the same 404.
      //    A competing cancellation of this booking waits here, before any check.
      const { rows: owned } = await tx.query<{ eventId: string }>(
        `SELECT event_id AS "eventId" FROM bookings
         WHERE id = $1 AND user_id = $2
         FOR NO KEY UPDATE`,
        [bookingId, userId],
      );
      const [booking] = owned;
      if (!booking) {
        throw new BookingNotFoundError();
      }

      // 2. Lock its event, so a booking for the same event cannot interleave.
      //    Always booking first, then event; booking creation locks only the event.
      await tx.query('SELECT 1 FROM events WHERE id = $1 FOR NO KEY UPDATE', [booking.eventId]);

      // 3. A new statement, started while both locks are held: it sees the committed
      //    status and reads the current database clock. status = 'confirmed' is what
      //    makes the seats come back exactly once.
      const { rows } = await tx.query<BookingRecord>(
        `WITH cancelled AS (
           UPDATE bookings
           SET status = 'cancelled', cancelled_at = clock_timestamp()
           WHERE id = $1::bigint
             AND status = 'confirmed'
             AND EXISTS (
               SELECT 1 FROM events
               WHERE events.id = bookings.event_id AND events.starts_at > clock_timestamp()
             )
           RETURNING ${BOOKING_COLUMNS}, cancelled_at AS "cancelledAt"
         ),
         restored AS (
           UPDATE events
           SET seats_available = events.seats_available + cancelled.tickets
           FROM cancelled
           WHERE events.id = cancelled."eventId"
           RETURNING events.id
         )
         SELECT cancelled.* FROM cancelled JOIN restored ON restored.id = cancelled."eventId"`,
        [bookingId],
      );
      const [cancelled] = rows;
      if (cancelled) {
        return cancelled;
      }

      // 4. Still under both locks, so the reason cannot change before we read it.
      const { rows: reasons } = await tx.query<{ status: string; started: boolean }>(
        `SELECT b.status, e.starts_at <= clock_timestamp() AS started
         FROM bookings b JOIN events e ON e.id = b.event_id
         WHERE b.id = $1`,
        [bookingId],
      );
      const [reason] = reasons;
      if (reason?.status === 'cancelled') throw new BookingAlreadyCancelledError();
      if (reason?.started) throw new EventAlreadyStartedError();
      throw new Error(`Booking ${bookingId} could not be cancelled for an unknown reason`);
    });
  }
}
