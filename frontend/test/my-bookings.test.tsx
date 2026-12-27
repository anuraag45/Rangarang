import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateTime } from '../src/format';
import { LOST_RESPONSE, deferredReply, fakeBackend, interruptPostResponseBody } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

/** Shaped exactly like an item of GET /api/bookings/me (Step 85 audit). */
function historyItem(
  overrides: Partial<Omit<ReturnType<typeof baseItem>, 'event'>> & { event?: Partial<ReturnType<typeof baseItem>['event']> } = {},
) {
  const base = baseItem();
  return { ...base, ...overrides, event: { ...base.event, ...overrides.event } };
}
function baseItem() {
  return {
    id: '31',
    userId: '7',
    eventId: '12',
    tickets: 2,
    unitPricePaise: 149900,
    totalPricePaise: '299800',
    status: 'confirmed' as 'confirmed' | 'cancelled',
    bookedAt: '2030-03-01T09:15:00.000Z',
    cancelledAt: null as string | null,
    event: { name: 'Indie Night Live', venue: 'Phoenix Arena, Pune', startsAt: '2030-03-15T14:00:00.000Z' },
  };
}

/** Shaped exactly like the 200 body of POST /api/bookings/:id/cancel: the booking plus cancelledAt, no event. */
function cancelledBooking(item: ReturnType<typeof historyItem>) {
  const { event: _event, ...booking } = item;
  return { ...booking, status: 'cancelled', cancelledAt: '2030-03-02T10:00:00.000Z' };
}

const cancelledItem = (item: ReturnType<typeof historyItem>) => ({
  ...item,
  status: 'cancelled' as const,
  cancelledAt: '2030-03-02T10:00:00.000Z',
});

function row(eventName: string) {
  return screen.getByRole('article', { name: eventName });
}

async function startCancelling(user: ReturnType<typeof renderApp>['user'], eventName: string) {
  const card = await screen.findByRole('article', { name: eventName });
  await user.click(within(card).getByRole('button', { name: 'Cancel booking' }));
  return screen.findByRole('dialog', { name: /Cancel booking/ });
}

describe('My Bookings', () => {
  let accessToken: string;

  beforeEach(() => {
    accessToken = signedInAs({ sub: '7', role: 'user' });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens from the header and shows each booking’s event, tickets, exact total and status', async () => {
    const confirmed = historyItem();
    const cancelled = historyItem({
      id: '30',
      eventId: '13',
      tickets: 1,
      unitPricePaise: 0,
      totalPricePaise: '0',
      status: 'cancelled',
      cancelledAt: '2030-02-20T08:00:00.000Z',
      event: { name: 'Jazz Evening', venue: 'Blue Frog, Mumbai', startsAt: '2030-03-18T14:30:00.000Z' },
    });
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: [] },
      'GET /api/bookings/me': { status: 200, body: [confirmed, cancelled] },
    });
    const { user } = renderApp('/events');
    await screen.findByText('No upcoming events yet.');

    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'My Bookings' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'My Bookings' })).toBeInTheDocument();
    const [request] = backend.requestsTo('/api/bookings/me');
    expect(request).toMatchObject({ method: 'GET' });
    expect(request!.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);

    const indie = await screen.findByRole('article', { name: 'Indie Night Live' });
    expect(indie).toHaveTextContent(formatDateTime('2030-03-15T14:00:00.000Z'));
    expect(indie).toHaveTextContent('Phoenix Arena, Pune');
    expect(indie).toHaveTextContent('2 tickets');
    expect(indie).toHaveTextContent('₹2,998.00');
    expect(indie).toHaveTextContent('Confirmed');

    const jazz = row('Jazz Evening');
    expect(jazz).toHaveTextContent('Blue Frog, Mumbai');
    expect(jazz).toHaveTextContent('1 ticket');
    expect(jazz).toHaveTextContent('₹0.00');
    expect(jazz).toHaveTextContent('Cancelled');
  });

  it('shows an empty history with a working Browse events link', async () => {
    const backend = fakeBackend({
      'GET /api/bookings/me': { status: 200, body: [] },
      'GET /api/events': { status: 200, body: [] },
    });
    const { user } = renderApp('/bookings');

    expect(await screen.findByText('You have no bookings yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Browse events' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Upcoming events' })).toBeInTheDocument();
    await waitFor(() => expect(backend.requestsTo('/api/events')).toHaveLength(1));
  });

  it('offers Cancel booking only for confirmed bookings whose event has not started', async () => {
    fakeBackend({
      'GET /api/bookings/me': {
        status: 200,
        body: [
          historyItem({ id: '41', event: { name: 'Upcoming Confirmed' } }),
          historyItem({
            id: '42',
            status: 'cancelled',
            cancelledAt: '2030-02-20T08:00:00.000Z',
            event: { name: 'Upcoming Cancelled' },
          }),
          historyItem({ id: '43', event: { name: 'Started Confirmed', startsAt: '2020-01-10T14:00:00.000Z' } }),
        ],
      },
    });
    renderApp('/bookings');
    await screen.findByRole('article', { name: 'Upcoming Confirmed' });

    expect(within(row('Upcoming Confirmed')).getByRole('button', { name: 'Cancel booking' })).toBeEnabled();
    expect(within(row('Upcoming Cancelled')).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    const started = row('Started Confirmed');
    expect(within(started).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    expect(started).toHaveTextContent("Event started; can't be cancelled");
  });

  it('removes Cancel booking when the event starts while the page is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2030-03-15T13:59:00.000Z'));
    // The session must be issued on the controlled clock, or it would already be expired.
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ 'GET /api/bookings/me': { status: 200, body: [historyItem()] } });
    renderApp('/bookings', { advanceTimers: vi.advanceTimersByTime });

    const card = await screen.findByRole('article', { name: 'Indie Night Live' });
    expect(within(card).getByRole('button', { name: 'Cancel booking' })).toBeEnabled();

    // The event starts at 14:00:00Z, one minute after the page loaded.
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });

    await waitFor(() =>
      expect(within(row('Indie Night Live')).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument(),
    );
    expect(row('Indie Night Live')).toHaveTextContent("Event started; can't be cancelled");
  });

  it('Keep booking closes the confirmation without sending anything', async () => {
    const backend = fakeBackend({ 'GET /api/bookings/me': { status: 200, body: [historyItem()] } });
    const { user } = renderApp('/bookings');

    const dialog = await startCancelling(user, 'Indie Night Live');
    expect(dialog).toHaveTextContent('Cancel 2 tickets for Indie Night Live?');
    await user.click(within(dialog).getByRole('button', { name: 'Keep booking' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(backend.requestsTo('/api/bookings/31/cancel')).toHaveLength(0);
    expect(within(row('Indie Night Live')).getByRole('button', { name: 'Cancel booking' })).toBeEnabled();
  });

  it('cancels once, refetches history, and shows the booking as Cancelled', async () => {
    const booking = historyItem();
    const cancellation = deferredReply();
    const backend = fakeBackend({
      'GET /api/bookings/me': [
        { status: 200, body: [booking] },
        { status: 200, body: [cancelledItem(booking)] },
      ],
      'POST /api/bookings/31/cancel': cancellation.promise,
    });
    const { user } = renderApp('/bookings');

    const dialog = await startCancelling(user, 'Indie Night Live');
    const confirm = within(dialog).getByRole('button', { name: 'Cancel booking' });
    await user.click(confirm);
    // Repeated attempts while the first request is pending.
    await user.click(confirm);
    await user.keyboard('{Enter}');

    await waitFor(() => expect(backend.requestsTo('/api/bookings/31/cancel')).toHaveLength(1));
    const [request] = backend.requestsTo('/api/bookings/31/cancel');
    expect(request).toMatchObject({ method: 'POST' });
    expect(request!.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);

    await act(async () => cancellation.resolve({ status: 200, body: cancelledBooking(booking) }));

    await waitFor(() => expect(backend.requestsTo('/api/bookings/me')).toHaveLength(2));
    await waitFor(() => expect(row('Indie Night Live')).toHaveTextContent('Cancelled'));
    expect(within(row('Indie Night Live')).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    expect(await screen.findByText(/Booking cancelled/)).toBeInTheDocument();
    expect(backend.requestsTo('/api/bookings/31/cancel')).toHaveLength(1);
  });

  it('explains BOOKING_ALREADY_CANCELLED from a stale page and reconciles the row', async () => {
    const booking = historyItem();
    const backend = fakeBackend({
      'GET /api/bookings/me': [
        { status: 200, body: [booking] },
        // Cancelled in another tab after this page loaded.
        { status: 200, body: [cancelledItem(booking)] },
      ],
      'POST /api/bookings/31/cancel': {
        status: 409,
        body: { error: { code: 'BOOKING_ALREADY_CANCELLED', message: 'Booking is already cancelled' } },
      },
    });
    const { user } = renderApp('/bookings');

    const dialog = await startCancelling(user, 'Indie Night Live');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/already cancelled/i);
    await waitFor(() => expect(backend.requestsTo('/api/bookings/me')).toHaveLength(2));
    await waitFor(() => expect(row('Indie Night Live')).toHaveTextContent('Cancelled'));
    expect(within(row('Indie Night Live')).queryByRole('button', { name: 'Cancel booking' })).not.toBeInTheDocument();
    expect(backend.requestsTo('/api/bookings/31/cancel')).toHaveLength(1);
  });

  it('says the outcome is unknown when the response is lost, and refreshes history only when asked', async () => {
    const booking = historyItem();
    const backend = fakeBackend({
      'GET /api/bookings/me': [
        { status: 200, body: [booking] },
        { status: 200, body: [cancelledItem(booking)] },
      ],
      'POST /api/bookings/31/cancel': LOST_RESPONSE,
    });
    const { user } = renderApp('/bookings');

    const dialog = await startCancelling(user, 'Indie Night Live');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn't confirm the cancellation/i);
    const historyRequestsBefore = backend.requestsTo('/api/bookings/me').length;

    await user.click(screen.getByRole('button', { name: 'Refresh bookings' }));

    await waitFor(() => expect(backend.requestsTo('/api/bookings/me').length).toBe(historyRequestsBefore + 1));
    await waitFor(() => expect(row('Indie Night Live')).toHaveTextContent('Cancelled'));
    expect(backend.requestsTo('/api/bookings/31/cancel')).toHaveLength(1);
  });

  it('recovers a cancellation after an unreadable 200 response', async () => {
    const booking = historyItem();
    const cancelPath = '/api/bookings/31/cancel';
    const refreshedHistory = deferredReply();
    const backend = fakeBackend({
      'GET /api/bookings/me': [{ status: 200, body: [booking] }, refreshedHistory.promise],
      [`POST ${cancelPath}`]: { status: 200 },
    });
    interruptPostResponseBody(cancelPath, 200, () => refreshedHistory.resolve({
      status: 200,
      body: [cancelledItem(booking)],
    }));
    const { user } = renderApp('/bookings');
    const dialog = await startCancelling(user, booking.event.name);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('It may have gone through');
    const historyRequestsBefore = backend.requestsTo('/api/bookings/me').length;
    await user.click(screen.getByRole('button', { name: 'Refresh bookings' }));
    expect(backend.requestsTo('/api/bookings/me')).toHaveLength(historyRequestsBefore + 1);
    await waitFor(() => expect(row(booking.event.name)).toHaveTextContent('Cancelled'));
    expect(backend.requestsTo(cancelPath)).toHaveLength(1);
  });

  it('opens from View My Bookings after a successful booking', async () => {
    const booked = historyItem();
    const { event: _event, cancelledAt: _cancelledAt, ...bookingBody } = booked;
    fakeBackend({
      'GET /api/events': {
        status: 200,
        body: [
          {
            id: '12',
            code: 'EVT-INDIE-01',
            name: 'Indie Night Live',
            venue: 'Phoenix Arena, Pune',
            category: 'concert',
            startsAt: '2030-03-15T14:00:00.000Z',
            ticketPricePaise: 149900,
            seatsAvailable: 6,
          },
        ],
      },
      'POST /api/events/12/book': { status: 201, body: bookingBody },
      'GET /api/bookings/me': { status: 200, body: [booked] },
    });
    const { user } = renderApp('/events');

    const card = await screen.findByRole('article', { name: 'Indie Night Live' });
    await user.click(within(card).getByRole('button', { name: 'Book' }));
    const dialog = await screen.findByRole('dialog', { name: /Indie Night Live/ });
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));
    await waitFor(() => expect(dialog).toHaveTextContent('Booked 2 tickets'));

    await user.click(within(dialog).getByRole('link', { name: 'View My Bookings' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'My Bookings' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('article', { name: 'Indie Night Live' })).toHaveTextContent('Confirmed');
  });
});
