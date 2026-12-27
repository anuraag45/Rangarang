import type { ClientBase, Pool } from 'pg';
import type { BookingStatus } from '../bookings/booking.service.js';
import { bookingReference, type TicketIdentifier } from '../bookings/ticket-identifier.js';
import { withTransaction } from '../db/transaction.js';
import type { CheckInRepository, CheckInResult, CheckInTicket } from './check-in.repository.js';

interface TicketRow {
  id: string;
  tickets: number;
  status: BookingStatus;
  eventName: string;
  eventVenue: string;
  eventStartsAt: Date;
  checkedInAt: Date | null;
  checkedInBy: string | null;
}

async function findTicket(db: ClientBase | Pool, identifier: TicketIdentifier): Promise<CheckInTicket | null> {
  const field = identifier.kind === 'qr' ? 'b.ticket_qr_id' : 'b.id';
  const { rows: [row] } = await db.query<TicketRow>(
    `SELECT b.id, b.tickets, b.status,
            e.name AS "eventName", e.venue AS "eventVenue", e.starts_at AS "eventStartsAt",
            a.checked_in_at AS "checkedInAt", a.checked_in_by AS "checkedInBy"
     FROM bookings b JOIN events e ON e.id = b.event_id
     LEFT JOIN booking_check_ins a ON a.booking_id = b.id
     WHERE ${field} = $1`,
    [identifier.value],
  );
  if (!row) return null;
  return {
    reference: bookingReference(row.id),
    tickets: row.tickets,
    event: { name: row.eventName, venue: row.eventVenue, startsAt: row.eventStartsAt },
    bookingStatus: row.status,
    attendance: row.checkedInAt && row.checkedInBy ? { checkedInAt: row.checkedInAt, checkedInBy: row.checkedInBy } : null,
  };
}

export class PostgresCheckInRepository implements CheckInRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  lookup(identifier: TicketIdentifier): Promise<CheckInTicket | null> {
    return findTicket(this.db, identifier);
  }

  admit(bookingId: string, adminId: string): Promise<CheckInResult | null> {
    return withTransaction(this.db, async (tx) => {
      // Cancellation locks this same booking before its event. Admission needs only the booking lock.
      const { rows: [booking] } = await tx.query<{ status: BookingStatus }>(
        'SELECT status FROM bookings WHERE id = $1 FOR NO KEY UPDATE', [bookingId],
      );
      if (!booking) return null;

      let outcome: CheckInResult['outcome'] = 'cancelled';
      if (booking.status === 'confirmed') {
        const { rowCount } = await tx.query(
          `INSERT INTO booking_check_ins (booking_id, checked_in_by) VALUES ($1, $2)
           ON CONFLICT (booking_id) DO NOTHING`,
          [bookingId, adminId],
        );
        outcome = rowCount === 1 ? 'checked_in' : 'already_checked_in';
      }

      const ticket = await findTicket(tx, { kind: 'reference', value: bookingId });
      return ticket ? { outcome, ticket } : null;
    });
  }
}
