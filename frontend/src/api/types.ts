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
