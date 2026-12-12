/** An event as GET /api/events returns it. Money is in whole paise. */
export interface EventSummary {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: string;
  /** UTC ISO 8601. */
  startsAt: string;
  ticketPricePaise: number;
  seatsAvailable: number;
}

export interface WaitlistEntry extends EventSummary {
  joinedAt: string;
}

/** The protected single-event response. Optional details are null for older events. */
export interface EventDetails extends EventSummary {
  description: string | null;
  /** UTC ISO 8601 when supplied. */
  endsAt: string | null;
  accessibilityInfo: string | null;
}

/** The body of POST /api/events. */
export interface NewEventInput extends Partial<Pick<EventDetails, 'description' | 'endsAt' | 'accessibilityInfo'>> {
  code: string;
  name: string;
  venue: string;
  category: string;
  /** UTC ISO 8601. */
  startsAt: string;
  ticketPricePaise: number;
  seatsAvailable: number;
}

/** The body of PUT /api/events/:id. Seat counts change only through add-seats. */
export type EventDetailsInput = Omit<NewEventInput, 'seatsAvailable'>;

/** Query parameters of GET /api/events/search, already in the API's format. */
export interface EventSearchQuery {
  name?: string;
  venue?: string;
  category?: string;
  /** ISO 8601 instant, inclusive. */
  from?: string;
  /** ISO 8601 instant, inclusive. */
  to?: string;
  /** Whole paise, as decimal text. */
  minPricePaise?: string;
  maxPricePaise?: string;
}

/** A booking as POST /api/events/:id/book returns it. totalPricePaise is a bigint as decimal text. */
export interface Booking {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: string;
  status: 'confirmed' | 'cancelled';
  /** UTC ISO 8601. */
  bookedAt: string;
}

/** An item of GET /api/bookings/me: the stored booking plus the event details needed to show it. */
export interface BookingHistoryItem extends Booking {
  /** UTC ISO 8601, or null while confirmed. */
  cancelledAt: string | null;
  event: { name: string; venue: string; startsAt: string };
}

/** The body of POST /api/bookings/:id/cancel: the booking plus cancelledAt, without event details. */
export interface CancelledBooking extends Booking {
  cancelledAt: string;
}

/** The owner's digital ticket. A cancelled ticket has no QR payload. */
export type DigitalTicket = Pick<BookingHistoryItem, 'status' | 'tickets' | 'totalPricePaise' | 'event'> & {
  reference: string;
  qrPayload: string | null;
};

export interface CheckInTicket {
  reference: string;
  tickets: number;
  bookingStatus: Booking['status'];
  event: BookingHistoryItem['event'];
  attendance: { checkedInAt: string; checkedInBy: string } | null;
}

export interface CheckInResult {
  outcome: 'checked_in' | 'already_checked_in' | 'cancelled';
  ticket: CheckInTicket;
}

/** The account POST /api/auth/register creates. It carries no token. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
}

export interface Credentials {
  email: string;
  password: string;
}

export interface Registration extends Credentials {
  name: string;
}
