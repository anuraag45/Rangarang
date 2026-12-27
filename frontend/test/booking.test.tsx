import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOST_RESPONSE, deferredReply, fakeBackend, interruptPostResponseBody } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

/** Shaped exactly like items of GET /api/events and /api/events/search (Step 85 audit). */
function event(overrides: Partial<typeof indieNight> = {}) {
  return { ...indieNight, ...overrides };
}
const indieNight = {
  id: '12',
  code: 'EVT-INDIE-01',
  name: 'Indie Night Live',
  venue: 'Phoenix Arena, Pune',
  category: 'concert',
  startsAt: '2030-03-15T14:00:00.000Z',
  ticketPricePaise: 149900,
  seatsAvailable: 6,
};

/** Shaped exactly like the 201 body of POST /api/events/:id/book (Step 85 audit). */
function confirmedBooking(overrides: Record<string, unknown> = {}) {
  return {
    id: '31',
    userId: '7',
    eventId: '12',
    tickets: 2,
    unitPricePaise: 149900,
    totalPricePaise: '299800',
    status: 'confirmed',
    bookedAt: '2030-03-01T09:15:00.000Z',
    ...overrides,
  };
}

const INSUFFICIENT_SEATS = {
  status: 409,
  body: { error: { code: 'INSUFFICIENT_SEATS', message: 'Not enough seats are available' } },
};

function card(name: string) {
  return screen.getByRole('article', { name });
}

async function openBooking(user: ReturnType<typeof renderApp>['user'], name: string) {
  await user.click(within(await screen.findByRole('article', { name })).getByRole('button', { name: 'Book' }));
  return screen.findByRole('dialog', { name: new RegExp(name) });
}

async function chooseTickets(user: ReturnType<typeof renderApp>['user'], dialog: HTMLElement, count: string) {
  const tickets = within(dialog).getByLabelText('Tickets');
  await user.clear(tickets);
  await user.type(tickets, count);
  return tickets;
}

/** Confirm booking is either gone or disabled, so it can't be pressed. */
function expectNoConfirmAction(dialog: HTMLElement) {
  const confirm = within(dialog).queryByRole('button', { name: 'Confirm booking' });
  if (confirm) expect(confirm).toBeDisabled();
}

describe('booking tickets from Upcoming events', () => {
  let accessToken: string;

  beforeEach(() => {
    accessToken = signedInAs({ sub: '7', role: 'user' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('books two tickets once, shows the server’s total, and refreshes the filtered list', async () => {
    const booking = deferredReply();
    const backend = fakeBackend({
      // The filtered list before and after booking.
      'GET /api/events/search': [
        { status: 200, body: [indieNight] },
        { status: 200, body: [event({ seatsAvailable: 4 })] },
      ],
      'POST /api/events/12/book': booking.promise,
    });
    const { user } = renderApp('/events?category=concert');

    const dialog = await openBooking(user, 'Indie Night Live');
    expect(dialog).toHaveTextContent('₹1,499.00');
    expect(dialog).toHaveTextContent('6 seats left');
    const tickets = await chooseTickets(user, dialog, '2');
    expect(dialog).toHaveTextContent('₹2,998.00');

    const confirm = within(dialog).getByRole('button', { name: 'Confirm booking' });
    await user.click(confirm);
    // A second press, by click or Enter, while the first request is pending.
    await user.click(confirm);
    await user.type(tickets, '{Enter}');

    await waitFor(() => expect(backend.requestsTo('/api/events/12/book')).toHaveLength(1));
    const [request] = backend.requestsTo('/api/events/12/book');
    expect(request).toMatchObject({ method: 'POST', body: { tickets: 2 } });
    expect(request!.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);

    // The server's price changed since the list loaded; its total is the one to show.
    await act(async () =>
      booking.resolve({
        status: 201,
        body: confirmedBooking({ unitPricePaise: 150000, totalPricePaise: '300000' }),
      }),
    );

    await waitFor(() => expect(dialog).toHaveTextContent('Booked 2 tickets for Indie Night Live'));
    expect(dialog).toHaveTextContent('₹3,000.00');
    expect(dialog).not.toHaveTextContent('₹2,998.00');
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(1);

    await waitFor(() => expect(backend.requestsTo('/api/events/search')).toHaveLength(2));
    for (const search of backend.requestsTo('/api/events/search')) {
      expect(Object.fromEntries(search.query)).toEqual({ category: 'concert' });
    }

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(card('Indie Night Live')).getByText('4 seats left')).toBeInTheDocument();
    expect(screen.getByLabelText('Category')).toHaveValue('concert');
  });

  it('disables Book for sold-out and already-started events and says why', async () => {
    fakeBackend({
      'GET /api/events': {
        status: 200,
        body: [
          event({ id: '20', name: 'Sold Out Show', seatsAvailable: 0 }),
          event({ id: '21', name: 'Earlier Show', startsAt: '2020-01-10T14:00:00.000Z' }),
          event({ id: '22', name: 'Open Show' }),
        ],
      },
    });
    renderApp('/events');
    await screen.findByRole('article', { name: 'Open Show' });

    const soldOut = card('Sold Out Show');
    expect(within(soldOut).getByRole('button', { name: 'Book' })).toBeDisabled();
    expect(within(soldOut).getAllByText('Sold out').length).toBeGreaterThan(0);

    const started = card('Earlier Show');
    expect(within(started).getByRole('button', { name: 'Book' })).toBeDisabled();
    expect(within(started).getByText('This event has started')).toBeInTheDocument();

    expect(within(card('Open Show')).getByRole('button', { name: 'Book' })).toBeEnabled();
  });

  it('disables Book when an event starts while the page is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2030-03-15T13:59:00.000Z'));
    // The session must be issued on the controlled clock, or it would already be expired.
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    renderApp('/events', { advanceTimers: vi.advanceTimersByTime });

    const book = within(await screen.findByRole('article', { name: 'Indie Night Live' })).getByRole('button', {
      name: 'Book',
    });
    expect(book).toBeEnabled();

    // The event starts at 14:00:00Z, one minute after the page loaded.
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });

    await waitFor(() => expect(book).toBeDisabled());
    expect(within(card('Indie Night Live')).getByText('This event has started')).toBeInTheDocument();
  });

  it.each([
    { quantity: '0', message: 'Choose at least 1 ticket.' },
    { quantity: '1.5', message: 'Tickets must be a whole number.' },
    { quantity: '7', message: 'Only 6 seats are available.' },
  ])('rejects $quantity tickets with a field error and sends no booking', async ({ quantity, message }) => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');

    const dialog = await openBooking(user, 'Indie Night Live');
    const tickets = await chooseTickets(user, dialog, quantity);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    await waitFor(() => expect(tickets).toHaveAccessibleDescription(message));
    expect(tickets).toHaveAttribute('aria-invalid', 'true');
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);
  });

  it('keeps the dialog open on INSUFFICIENT_SEATS and shows Sold out when no seats remain', async () => {
    const backend = fakeBackend({
      'GET /api/events': [
        { status: 200, body: [indieNight] },
        { status: 200, body: [event({ seatsAvailable: 0 })] },
      ],
      'POST /api/events/12/book': INSUFFICIENT_SEATS,
    });
    const { user } = renderApp('/events');

    const dialog = await openBooking(user, 'Indie Night Live');
    const tickets = await chooseTickets(user, dialog, '3');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Not enough seats are available'));
    await waitFor(() => expect(backend.requestsTo('/api/events')).toHaveLength(2));
    await waitFor(() => expect(dialog).toHaveTextContent('Sold out'));
    expect(screen.getByRole('dialog')).toBe(dialog);
    expectNoConfirmAction(dialog);

    await user.type(tickets, '{Enter}');
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(1);
    expect(within(card('Indie Night Live')).getByRole('button', { name: 'Book' })).toBeDisabled();
  });

  it('keeps the dialog open on INSUFFICIENT_SEATS and lets the user book what is still available', async () => {
    const backend = fakeBackend({
      'GET /api/events': [
        { status: 200, body: [indieNight] },
        { status: 200, body: [event({ seatsAvailable: 2 })] },
      ],
      'POST /api/events/12/book': [INSUFFICIENT_SEATS, { status: 201, body: confirmedBooking() }],
    });
    const { user } = renderApp('/events');

    const dialog = await openBooking(user, 'Indie Night Live');
    await chooseTickets(user, dialog, '3');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    await waitFor(() => expect(dialog).toHaveTextContent('2 seats left'));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Not enough seats are available');

    await chooseTickets(user, dialog, '2');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    await waitFor(() => expect(dialog).toHaveTextContent('Booked 2 tickets for Indie Night Live'));
    expect(backend.requestsTo('/api/events/12/book').map((request) => request.body)).toEqual([
      { tickets: 3 },
      { tickets: 2 },
    ]);
  });

  it('says the booking may have gone through when the response is lost, and offers no retry', async () => {
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: [indieNight] },
      'POST /api/events/12/book': LOST_RESPONSE,
    });
    const { user } = renderApp('/events');

    const dialog = await openBooking(user, 'Indie Night Live');
    const tickets = await chooseTickets(user, dialog, '2');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('may have gone through');
    expect(alert).toHaveTextContent('Check My Bookings before trying again');
    expectNoConfirmAction(dialog);

    await user.type(tickets, '{Enter}');
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(1);
    await waitFor(() => expect(backend.requestsTo('/api/events')).toHaveLength(2));
  });

  it('blocks a second booking when the HTTP 201 response body cannot be read', async () => {
    const bookingPath = '/api/events/12/book';
    const { name, venue, startsAt } = indieNight;
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: [indieNight] },
      [`POST ${bookingPath}`]: { status: 201 },
      'GET /api/bookings/me': {
        status: 200,
        body: [{ ...confirmedBooking(), cancelledAt: null, event: { name, venue, startsAt } }],
      },
    });
    const fetchFromBackend = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await fetchFromBackend(input, init);
      if (response.status !== 201) return response;

      const body = new ReadableStream({
        pull(controller) {
          controller.error(new TypeError('Connection lost while reading the booking response'));
        },
      }, { highWaterMark: 0 });
      return new Response(body, { status: response.status, headers: response.headers });
    });

    const { user } = renderApp('/events');
    const dialog = await openBooking(user, name);
    await chooseTickets(user, dialog, '2');
    const form = dialog.querySelector('form')!;
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('It may have gone through. Check My Bookings before trying again.');
    expectNoConfirmAction(dialog);
    fireEvent.submit(form);
    expect(backend.requestsTo(bookingPath).map(({ method }) => method)).toEqual(['POST']);

    await user.click(within(dialog).getByRole('link', { name: 'View My Bookings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My Bookings' })).toBeInTheDocument();
    expect(await screen.findByRole('article', { name })).toHaveTextContent('Confirmed');
  });

  it('keeps the booking guard after closing an unreadable 201 response', async () => {
    const bookingPath = '/api/events/12/book';
    const { name, venue, startsAt } = indieNight;
    const other = event({ id: '13', code: 'EVT-JAZZ-01', name: 'Jazz Evening' });
    const history = deferredReply();
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: [indieNight, other] },
      [`POST ${bookingPath}`]: { status: 201 },
      'GET /api/bookings/me': history.promise,
    });
    interruptPostResponseBody(bookingPath, 201, () => history.resolve({
      status: 200,
      body: [{ ...confirmedBooking(), cancelledAt: null, event: { name, venue, startsAt } }],
    }));

    const { user } = renderApp('/events');
    const dialog = await openBooking(user, name);
    await chooseTickets(user, dialog, '2');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('may have gone through');
    expect(backend.requestsTo(bookingPath)).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const otherDialog = await openBooking(user, other.name);
    expect(within(otherDialog).getByRole('button', { name: 'Confirm booking' })).toBeEnabled();
    await user.click(within(otherDialog).getByRole('button', { name: 'Cancel' }));

    const bookAgain = within(card(name)).queryByRole('button', { name: 'Book' });
    if (bookAgain) await user.click(bookAgain);
    const reopened = screen.queryByRole('dialog', { name: new RegExp(name) });
    const confirm = reopened && within(reopened).queryByRole('button', { name: 'Confirm booking' });
    if (confirm) await user.click(confirm);
    expect(backend.requestsTo(bookingPath)).toHaveLength(1);

    await user.click(screen.getByRole('link', { name: 'View My Bookings' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My Bookings' })).toBeInTheDocument();
    const saved = await screen.findByRole('article', { name });
    expect(saved).toHaveTextContent('Confirmed');
    expect(saved).toHaveTextContent('2 tickets');
    expect(backend.requestsTo(bookingPath)).toHaveLength(1);

    const posts = () => backend.requests.filter(({ method }) => method === 'POST');
    const navigation = screen.getByRole('navigation', { name: 'Main' });
    await user.click(within(navigation).getByRole('link', { name: 'Events' }));
    const affectedCard = await screen.findByRole('article', { name });
    expect(posts()).toHaveLength(1);

    const guardedBook = within(affectedCard).queryByRole('button', { name: 'Book' });
    if (guardedBook) await user.click(guardedBook);
    const guardedDialog = screen.queryByRole('dialog', { name: new RegExp(name) });
    if (guardedDialog) expectNoConfirmAction(guardedDialog);
    expect(posts()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'I checked My Bookings' }));
    const freshDialog = await openBooking(user, name);
    expect(within(freshDialog).getByRole('button', { name: 'Confirm booking' })).toBeEnabled();
    expect(posts()).toHaveLength(1);
  });
});
