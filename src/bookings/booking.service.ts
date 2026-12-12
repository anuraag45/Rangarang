import { bookingReference, ticketQrPayload } from './ticket-identifier.js';

export type BookingStatus = 'confirmed' | 'cancelled';

/** A booking as clients see it. totalPricePaise is a decimal string, because it is a bigint. */
export interface Booking {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: string;
  status: BookingStatus;
  bookedAt: Date;
}

/** A stored booking, including when it was cancelled (null while confirmed). */
export interface BookingRecord extends Booking {
  cancelledAt: Date | null;
}

/** A booking in the caller's history, with the event details needed to display it. */
export interface BookingHistoryItem extends BookingRecord {
  event: { name: string; venue: string; startsAt: Date };
}

export type BookingTicketRecord = Pick<BookingHistoryItem, 'id' | 'tickets' | 'totalPricePaise' | 'status' | 'event'> & {
  qrId: string | null;
};

export type DigitalTicket = Omit<BookingTicketRecord, 'id' | 'qrId'> & {
  reference: string;
  qrPayload: string | null;
};

export interface BookingRepository {
  /**
   * Reserves the seats and records the booking in one atomic step. Throws
   * EventNotFoundError, EventAlreadyStartedError or InsufficientSeatsError.
   */
  create(userId: string, eventId: string, tickets: number): Promise<Booking>;
  /** The user's bookings, confirmed and cancelled, newest first. */
  findByUser(userId: string): Promise<BookingHistoryItem[]>;
  /** Gets the caller's ticket, issuing its QR identifier on first access when confirmed. */
  getTicket(userId: string, bookingId: string): Promise<BookingTicketRecord>;
  /**
   * Cancels the user's own booking and returns its seats in one atomic step. Throws
   * BookingNotFoundError, BookingAlreadyCancelledError or EventAlreadyStartedError.
   */
  cancel(userId: string, bookingId: string): Promise<BookingRecord>;
}

/** Applies the booking rules. Knows nothing about HTTP or PostgreSQL. */
export class BookingService {
  constructor(private readonly bookings: BookingRepository) {}

  /** The price and status always come from the server, never from the caller. */
  book(userId: string, eventId: string, tickets: number): Promise<Booking> {
    return this.bookings.create(userId, eventId, tickets);
  }

  history(userId: string): Promise<BookingHistoryItem[]> {
    return this.bookings.findByUser(userId);
  }

  async ticket(userId: string, bookingId: string): Promise<DigitalTicket> {
    const { id, qrId, status, ...details } = await this.bookings.getTicket(userId, bookingId);
    return {
      ...details,
      status,
      reference: bookingReference(id),
      qrPayload: status === 'confirmed' && qrId ? ticketQrPayload(qrId) : null,
    };
  }

  /** Only the user who made a booking may cancel it. */
  cancel(userId: string, bookingId: string): Promise<BookingRecord> {
    return this.bookings.cancel(userId, bookingId);
  }
}
