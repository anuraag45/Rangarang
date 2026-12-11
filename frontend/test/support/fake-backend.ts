import { vi } from 'vitest';

export interface FakeReply {
  status: number;
  body?: unknown;
}

export interface RecordedRequest {
  method: string;
  path: string;
  headers: Headers;
  body: unknown;
}

/**
 * Replaces fetch with a scripted backend. Routes are keyed "METHOD /path"; an array
 * of replies is used in order. Any other request fails the test loudly.
 */
export function fakeBackend(routes: Record<string, FakeReply | FakeReply[]>) {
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
      headers: new Headers(init.headers),
      body: text === undefined ? undefined : JSON.parse(text),
    });

    const queue = queues.get(`${method} ${path}`);
    const reply = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    if (!reply) {
      throw new Error(`Unexpected request: ${method} ${path}`);
    }
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  return { requests };
}
