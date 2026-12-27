import { vi } from 'vitest';

export interface FakeReply {
  status: number;
  body?: unknown;
}

export interface RecordedRequest {
  method: string;
  /** Pathname plus query string, e.g. "/api/events/search?name=night". */
  path: string;
  pathname: string;
  /** The query string, parsed. */
  query: URLSearchParams;
  headers: Headers;
  body: unknown;
}

/** The request was sent but no response came back, as when the connection drops. */
export const LOST_RESPONSE = { lostResponse: true } as const;

/** A reply, or a promise of one, so a test can decide when (and in what order) responses arrive. */
export type ScriptedReply = FakeReply | typeof LOST_RESPONSE | Promise<FakeReply | typeof LOST_RESPONSE>;

/**
 * Replaces fetch with a scripted backend.
 *
 * Routes are keyed "METHOD /path". A key with a query string matches only that exact
 * query; a key without one matches the path with any query. An array of replies is used
 * in order, and its last reply repeats. Any other request fails the test loudly. A request
 * whose AbortSignal fires rejects with an AbortError, as the browser's fetch does.
 */
export function fakeBackend(routes: Record<string, ScriptedReply | ScriptedReply[]>) {
  const requests: RecordedRequest[] = [];
  const queues = new Map(
    Object.entries(routes).map(([key, reply]) => [key, Array.isArray(reply) ? [...reply] : [reply]]),
  );

  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const method = (init.method ?? 'GET').toUpperCase();
    const path = url.pathname + url.search;
    const text = typeof init.body === 'string' ? init.body : undefined;
    requests.push({
      method,
      path,
      pathname: url.pathname,
      query: url.searchParams,
      headers: new Headers(init.headers),
      body: text === undefined ? undefined : JSON.parse(text),
    });

    const queue = queues.get(`${method} ${path}`) ?? queues.get(`${method} ${url.pathname}`);
    const scripted = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    if (!scripted) {
      throw new Error(`Unexpected request: ${method} ${path}`);
    }

    const signal = init.signal;
    const aborted = new Promise<never>((_, reject) => {
      const fail = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
      if (signal?.aborted) fail();
      signal?.addEventListener('abort', fail, { once: true });
    });
    const reply = await Promise.race([scripted, aborted]);
    if ('lostResponse' in reply) {
      // What the browser's fetch does when no response arrives.
      throw new TypeError('Failed to fetch');
    }
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  return {
    requests,
    /** Requests to one path, ignoring the query string. */
    requestsTo: (pathname: string) => requests.filter((request) => request.pathname === pathname),
  };
}

/** Commits a scripted POST before returning success headers and an unreadable body. */
export function interruptPostResponseBody(path: string, status: number, commit: () => void) {
  const fetchFromBackend = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await fetchFromBackend(input, init);
    if (String(input) !== path || init?.method !== 'POST' || response.status !== status) return response;

    commit();
    const body = new ReadableStream({
      pull(controller) {
        controller.error(new TypeError('Connection lost while reading the response body'));
      },
    }, { highWaterMark: 0 });
    return new Response(body, { status: response.status, headers: response.headers });
  });
}

/** A promise the test settles itself, to control the order in which responses arrive. */
export function deferredReply() {
  let resolve!: (reply: FakeReply) => void;
  const promise = new Promise<FakeReply>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
