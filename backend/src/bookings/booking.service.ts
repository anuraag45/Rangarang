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

export interface BookingRepository {
  /**
   * Reserves the seats and records the booking in one atomic step. Throws
   * EventNotFoundError, EventAlreadyStartedError or InsufficientSeatsError.
   */
  create(userId: string, eventId: string, tickets: number): Promise<Booking>;
}

/** Applies the booking rules. Knows nothing about HTTP or PostgreSQL. */
export class BookingService {
  constructor(private readonly bookings: BookingRepository) {}

  /** The price and status always come from the server, never from the caller. */
  book(userId: string, eventId: string, tickets: number): Promise<Booking> {
    return this.bookings.create(userId, eventId, tickets);
  }
}
