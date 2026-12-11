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
