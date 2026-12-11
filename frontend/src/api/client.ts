import type { Credentials, EventSummary, PublicUser, Registration } from './types';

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

/** The request never got a response, so its outcome is unknown. */
export class NetworkError extends Error {
  constructor() {
    super(GENERIC_MESSAGE);
    this.name = 'NetworkError';
  }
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

export function createApiClient({ token, onUnauthenticated }: ApiClientOptions) {
  async function request<T>(method: string, path: string, options: { body?: unknown; auth: boolean }): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.auth && token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await fetch(path, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      throw new NetworkError();
    }

    if (!response.ok) {
      const error = await errorFrom(response);
      // Only a rejected token ends the session. Login's INVALID_CREDENTIALS is a form error.
      if (options.auth && error.status === 401 && error.code === 'UNAUTHENTICATED') {
        onUnauthenticated();
      }
      throw error;
    }
    return (await response.json()) as T;
  }

  return {
    register: (registration: Registration) =>
      request<PublicUser>('POST', '/api/auth/register', { body: registration, auth: false }),
    login: async (credentials: Credentials) =>
      (await request<{ accessToken: string }>('POST', '/api/auth/login', { body: credentials, auth: false }))
        .accessToken,
    listEvents: () => request<EventSummary[]>('GET', '/api/events', { auth: true }),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
