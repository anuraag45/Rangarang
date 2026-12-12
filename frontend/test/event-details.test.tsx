import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeAccessToken } from './support/access-token';
import { deferredReply, fakeBackend, LOST_RESPONSE } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

const path = '/api/events/12';
const summary = {
  id: '12', code: 'NIGHT-LIVE', name: 'Indie Night Live', venue: 'Phoenix Arena, Pune',
  category: 'concert', startsAt: '2035-03-15T14:00:00.000Z', ticketPricePaise: 149900, seatsAvailable: 6,
};
const event = {
  ...summary, description: 'Two sets of independent music.', endsAt: '2035-03-15T16:00:00.000Z',
  accessibilityInfo: 'Step-free entrance at the east gate.',
};
const missing = { status: 404, body: { error: { code: 'EVENT_NOT_FOUND', message: 'Event not found' } } };

async function signIn(user: ReturnType<typeof renderApp>['user']) {
  await user.type(screen.getByLabelText('Email'), 'asha@example.com');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('event details', () => {
  it('links each event card to its details and keeps the card Book button', async () => {
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ 'GET /api/events': { status: 200, body: [summary] }, [`GET ${path}`]: { status: 200, body: event } });
    const { user } = renderApp('/events');
    const card = within(await screen.findByRole('article', { name: event.name }));
    expect(card.getByRole('button', { name: 'Book' })).toBeEnabled();
    const link = card.getByRole('link', { name: event.name });
    expect(link).toHaveAttribute('href', '/events/12');
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: event.name })).toBeInTheDocument();
  });

  it('loads a direct URL with the full event, venue map and cancellation policy', async () => {
    const token = signedInAs({ sub: '7', role: 'user' });
    const backend = fakeBackend({ [`GET ${path}`]: { status: 200, body: event } });
    renderApp('/events/12');
    expect(await screen.findByRole('heading', { level: 1, name: event.name })).toBeInTheDocument();
    for (const value of [event.description, event.accessibilityInfo, event.venue, event.category, '₹1,499.00', '6 seats left']) {
      expect(screen.getByText(value)).toBeInTheDocument();
    }
    expect(screen.getByText(/only the person who booked.*before the event starts/i)).toBeInTheDocument();
    expect(document.querySelector(`time[datetime="${event.startsAt}"]`)).not.toBeNull();
    expect(document.querySelector(`time[datetime="${event.endsAt}"]`)).not.toBeNull();
    const href = screen.getByRole('link', { name: /venue on map/i }).getAttribute('href');
    const url = new URL(href!);
    expect(url.protocol).toBe('https:');
    expect(url.searchParams.get('query')).toBe(event.venue);
    expect(backend.requestsTo(path)[0]?.headers.get('Authorization')).toBe(`Bearer ${token}`);
  });

  it('requires sign-in and returns to the requested event after authentication', async () => {
    const accessToken = fakeAccessToken({ sub: '7', role: 'user' });
    const backend = fakeBackend({
      'POST /api/auth/login': { status: 200, body: { accessToken } }, [`GET ${path}`]: { status: 200, body: event },
    });
    const { user } = renderApp('/events/12');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(backend.requests).toHaveLength(0);

    await signIn(user);
    expect(await screen.findByRole('heading', { level: 1, name: event.name })).toBeInTheDocument();
    expect(backend.requests.map(({ path: requestPath }) => requestPath)).toEqual(['/api/auth/login', path]);
  });

  it.each(['https://example.test/events/12', '//example.test/events/12'])('ignores an external return target', async (destination) => {
    const accessToken = fakeAccessToken({ sub: '7', role: 'user' });
    const backend = fakeBackend({
      'POST /api/auth/login': { status: 200, body: { accessToken } }, 'GET /api/events': { status: 200, body: [] },
    });
    const { user } = renderApp(`/login?${new URLSearchParams({ returnTo: destination })}`);
    await signIn(user);
    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
    expect(backend.requestsTo(path)).toHaveLength(0);
  });

  it('shows a missing event with a way back to the list', async () => {
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ [`GET ${path}`]: missing });
    renderApp('/events/12');
    expect(await screen.findByRole('heading', { name: 'Event not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to events' })).toHaveAttribute('href', '/events');
    expect(screen.queryByRole('button', { name: 'Book' })).not.toBeInTheDocument();
  });

  it('shows loading and an API error, then renders a legacy event after retry', async () => {
    signedInAs({ sub: '7', role: 'user' });
    const initial = deferredReply();
    fakeBackend({ [`GET ${path}`]: [initial.promise, {
      status: 200, body: { ...summary, description: null, accessibilityInfo: null, endsAt: null },
    }] });
    const { user } = renderApp('/events/12');
    expect(await screen.findByText('Loading event…')).toBeInTheDocument();
    await act(async () => initial.resolve({ status: 503 }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load the event/i);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: event.name })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Accessibility' })).not.toBeInTheDocument();
    expect(screen.queryByText('Ends')).not.toBeInTheDocument();
  });

  it.each([
    { status: 'Sold out', change: { seatsAvailable: 0 } },
    { status: 'This event has started', change: { startsAt: '2000-01-01T00:00:00Z', endsAt: null } },
  ])('keeps Book disabled when $status', async ({ status, change }) => {
    signedInAs({ sub: '7', role: 'user' });
    const backend = fakeBackend({ [`GET ${path}`]: { status: 200, body: { ...event, ...change } } });
    const { user } = renderApp('/events/12');
    const book = await screen.findByRole('button', { name: 'Book' });
    expect(book).toBeDisabled();
    expect(book).toHaveAccessibleDescription(status);
    await user.click(book);
    expect(backend.requestsTo(`${path}/book`)).toHaveLength(0);
  });

  it('books through the existing endpoint and refreshes just this event', async () => {
    const token = signedInAs({ sub: '7', role: 'user' });
    const backend = fakeBackend({
      [`GET ${path}`]: [{ status: 200, body: event }, { status: 200, body: { ...event, seatsAvailable: 5 } }],
      [`POST ${path}/book`]: { status: 201, body: {
        id: '31', userId: '7', eventId: '12', tickets: 1, unitPricePaise: 149900,
        totalPricePaise: '149900', status: 'confirmed', bookedAt: '2035-03-01T09:15:00.000Z',
      } },
    });
    const { user } = renderApp('/events/12');
    const book = await screen.findByRole('button', { name: 'Book' });
    await user.click(book);
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Confirm booking' }));
    expect(await dialog.findByText(/Booked 1 ticket for Indie Night Live/i)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText('5 seats left')).toBeInTheDocument();
    expect(backend.requestsTo(`${path}/book`)).toHaveLength(1);
    const [booking] = backend.requestsTo(`${path}/book`);
    expect(booking?.body).toEqual({ tickets: 1 });
    expect(booking?.headers.get('Authorization')).toBe(`Bearer ${token}`);
    expect(backend.requestsTo('/api/events')).toHaveLength(0);
    await waitFor(() => expect(book).toHaveFocus());
  });

  it('preserves the booking recovery guard when moving from details back to the card', async () => {
    signedInAs({ sub: '7', role: 'user' });
    const backend = fakeBackend({
      [`GET ${path}`]: { status: 200, body: event }, [`POST ${path}/book`]: LOST_RESPONSE,
      'GET /api/events': { status: 200, body: [summary] },
    });
    const { user } = renderApp('/events/12');
    await user.click(await screen.findByRole('button', { name: 'Book' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Confirm booking' }));
    await user.click(await dialog.findByRole('button', { name: 'Close' }));
    expect(screen.getByRole('link', { name: 'View My Bookings' })).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Back to events' }));
    const card = within(await screen.findByRole('article', { name: event.name }));
    expect(card.getByRole('link', { name: 'View My Bookings' })).toBeInTheDocument();
    expect(card.queryByRole('button', { name: 'Book' })).not.toBeInTheDocument();
    expect(backend.requestsTo(`${path}/book`)).toHaveLength(1);
  });
});
