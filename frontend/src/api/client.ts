import type {
  Booking,
  BookingHistoryItem,
  CancelledBooking,
  CheckInResult,
  CheckInTicket,
  Credentials,
  DigitalTicket,
  EventDetails,
  EventDetailsInput,
  EventSearchQuery,
  EventSummary,
  NewEventInput,
  PublicUser,
  Registration,
  WaitlistEntry,
} from './types';

const GENERIC_MESSAGE = 'Something went wrong. Try again.';

/** A response from the API with an error status. `code` is the API's error code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The response was unavailable or unreadable, so a write may already have happened. */
export class NetworkError extends Error {
  constructor() {
    super(GENERIC_MESSAGE);
    this.name = 'NetworkError';
  }
}

/**
 * True when the response was unavailable or unreadable, or the server failed unexpectedly.
 * Such a write must not be repeated automatically.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  return error instanceof NetworkError || (error instanceof ApiError && error.status >= 500);
}

/** The message to show for any failed request. */
export function messageFor(error: unknown): string {
  return error instanceof ApiError || error instanceof NetworkError ? error.message : GENERIC_MESSAGE;
}

/** Reads { error: { code, message } }; anything else (e.g. an HTML error page) gets a generic error. */
async function errorFrom(response: Response): Promise<ApiError> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const { code, message } = (body as { error: { code?: unknown; message?: unknown } }).error;
      if (typeof code === 'string' && typeof message === 'string') {
        return new ApiError(response.status, code, message);
      }
    }
  } catch {
    // Not JSON.
  }
  return new ApiError(response.status, 'UNKNOWN', GENERIC_MESSAGE);
}

export interface ApiClientOptions {
  token: string | null;
  /** Called when the server rejects the stored token, e.g. because it expired. */
  onUnauthenticated: () => void;
}

/** Lets the caller cancel a request it no longer needs, e.g. a superseded search. */
export interface RequestOptions {
  signal?: AbortSignal;
}

export function createApiClient({ token, onUnauthenticated }: ApiClientOptions) {
  async function request<T>(
    method: string,
    path: string,
    options: {
      body?: unknown;
      auth: boolean;
      signal?: AbortSignal;
      unknownOutcomeOnBodyFailure?: boolean;
      acceptConflict?: boolean;
    },
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.auth && token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await fetch(path, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      });
    } catch (failure) {
      // A cancelled request is not a network failure; let the caller recognise it.
      if (options.signal?.aborted) throw failure;
      throw new NetworkError();
    }

    if (!response.ok && !(options.acceptConflict && response.status === 409)) {
      const error = await errorFrom(response);
      // Only a rejected token ends the session. Login's INVALID_CREDENTIALS is a form error.
      if (options.auth && error.status === 401 && error.code === 'UNAUTHENTICATED') {
        onUnauthenticated();
      }
      throw error;
    }
    // DELETE answers 204 with an empty body.
    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch (failure) {
      if (options.unknownOutcomeOnBodyFailure) throw new NetworkError();
      throw failure;
    }
  }

  const eventPath = (eventId: string) => `/api/events/${encodeURIComponent(eventId)}`;

  return {
    register: (registration: Registration) =>
      request<PublicUser>('POST', '/api/auth/register', { body: registration, auth: false }),
    login: async (credentials: Credentials) =>
      (await request<{ accessToken: string }>('POST', '/api/auth/login', { body: credentials, auth: false }))
        .accessToken,
    listEvents: ({ signal }: RequestOptions = {}) =>
      request<EventSummary[]>('GET', '/api/events', { auth: true, signal }),
    getEvent: (eventId: string, { signal }: RequestOptions = {}) =>
      request<EventDetails>('GET', eventPath(eventId), { auth: true, signal }),
    searchEvents: (query: EventSearchQuery, { signal }: RequestOptions = {}) => {
      const params = new URLSearchParams(
        Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined),
      );
      return request<EventSummary[]>('GET', `/api/events/search?${params}`, { auth: true, signal });
    },
    bookTickets: (eventId: string, tickets: number) =>
      request<Booking>('POST', `/api/events/${encodeURIComponent(eventId)}/book`, {
        body: { tickets },
        auth: true,
        unknownOutcomeOnBodyFailure: true,
      }),
    listMyBookings: ({ signal }: RequestOptions = {}) =>
      request<BookingHistoryItem[]>('GET', '/api/bookings/me', { auth: true, signal }),
    getTicket: (bookingId: string, { signal }: RequestOptions = {}) =>
      request<DigitalTicket>('GET', `/api/bookings/${encodeURIComponent(bookingId)}/ticket`, { auth: true, signal }),
    lookupCheckIn: (identifier: string) =>
      request<CheckInTicket>('POST', '/api/admin/check-ins/lookup', { body: { identifier }, auth: true }),
    confirmCheckIn: (reference: string) =>
      request<CheckInResult>('POST', '/api/admin/check-ins', {
        body: { reference }, auth: true, acceptConflict: true, unknownOutcomeOnBodyFailure: true,
      }),
    createEvent: (event: NewEventInput) =>
      request<EventSummary>('POST', '/api/events', { body: event, auth: true }),
    updateEvent: (eventId: string, details: EventDetailsInput) =>
      request<EventSummary>('PUT', eventPath(eventId), { body: details, auth: true }),
    deleteEvent: (eventId: string) => request<void>('DELETE', eventPath(eventId), { auth: true }),
    addSeats: (eventId: string, seats: number) =>
      request<EventSummary>('POST', `${eventPath(eventId)}/add-seats`, { body: { seats }, auth: true }),
    cancelBooking: (bookingId: string) =>
      request<CancelledBooking>('POST', `/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        auth: true,
        unknownOutcomeOnBodyFailure: true,
      }),
    listWaitlist: ({ signal }: RequestOptions = {}) =>
      request<WaitlistEntry[]>('GET', '/api/waitlist', { auth: true, signal }),
    joinWaitlist: (eventId: string) =>
      request<{ joined: true }>('POST', `/api/waitlist/${encodeURIComponent(eventId)}`, { auth: true }),
    leaveWaitlist: (eventId: string) =>
      request<void>('DELETE', `/api/waitlist/${encodeURIComponent(eventId)}`, { auth: true }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
