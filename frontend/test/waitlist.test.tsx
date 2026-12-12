import { act, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { deferredReply, fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

const path = '/api/waitlist';
const event = {
  id: '12', code: 'NIGHT-LIVE', name: 'Indie Night Live', venue: 'Phoenix Arena, Pune',
  category: 'concert', startsAt: '2035-03-15T14:00:00.000Z', ticketPricePaise: 149900, seatsAvailable: 0,
};
const details = { ...event, description: null, endsAt: null, accessibilityInfo: null };
const entry = { ...event, joinedAt: '2035-03-01T09:15:00.000Z' };
const past = { ...entry, id: '13', name: 'Past workshop', startsAt: '2000-01-01T14:00:00.000Z' };
const ready = { status: 200, body: [entry] };

function signIn() {
  return signedInAs({ sub: '7', role: 'user' });
}

describe('the sold-out waitlist', () => {
  it('keeps Book disabled on a sold-out event and joins without booking', async () => {
    const token = signIn();
    const joining = deferredReply();
    const backend = fakeBackend({
      'GET /api/events/12': { status: 200, body: details },
      [`GET ${path}`]: { status: 200, body: [] },
      [`POST ${path}/12`]: joining.promise,
    });
    const { user } = renderApp('/events/12');
    const join = await screen.findByRole('button', { name: 'Join waitlist' });
    expect(screen.getByRole('button', { name: 'Book', exact: true })).toBeDisabled();
    expect(screen.getByText(/does not guarantee tickets/i)).toBeInTheDocument();
    await user.click(join);
    expect(join).toBeDisabled();
    await user.click(join);
    expect(backend.requestsTo(`${path}/12`)).toHaveLength(1);
    expect(backend.requestsTo(`${path}/12`)[0]?.headers.get('authorization')).toBe(`Bearer ${token}`);
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);

    await act(async () => joining.resolve({ status: 201, body: { joined: true } }));
    expect(await screen.findByText('On your waitlist')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View My Waitlist' })).toHaveAttribute('href', '/waitlist');
  });

  it('shows existing membership on a direct visit without writing', async () => {
    signIn();
    const backend = fakeBackend({ 'GET /api/events/12': { status: 200, body: details }, [`GET ${path}`]: ready });
    renderApp('/events/12');
    expect(await screen.findByText('On your waitlist')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Join waitlist' })).toBeNull();
    expect(backend.requests.some(({ method }) => method === 'POST')).toBe(false);
  });

  it.each([{ seatsAvailable: 2 }, { startsAt: past.startsAt }])('offers no waitlist action for ineligible events', async (change) => {
    signIn();
    const backend = fakeBackend({ 'GET /api/events/12': { status: 200, body: { ...details, ...change } } });
    renderApp('/events/12');
    await screen.findByRole('heading', { name: event.name });
    expect(screen.queryByRole('button', { name: 'Join waitlist' })).toBeNull();
    expect(backend.requestsTo(path)).toHaveLength(0);
  });

  it('refreshes a sold-out event when it reopens during a join attempt', async () => {
    signIn();
    const backend = fakeBackend({
      'GET /api/events/12': [{ status: 200, body: details }, { status: 200, body: { ...details, seatsAvailable: 2 } }],
      [`GET ${path}`]: { status: 200, body: [] },
      [`POST ${path}/12`]: { status: 409, body: { error: { code: 'EVENT_HAS_AVAILABLE_SEATS', message: 'Seats are available for this event' } } },
    });
    const { user } = renderApp('/events/12');
    await user.click(await screen.findByRole('button', { name: 'Join waitlist' }));
    expect(await screen.findByText('2 seats left')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Book', exact: true })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Join waitlist' })).toBeNull();
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);
  });

  it('refreshes availability and routes an available entry through normal booking', async () => {
    signIn();
    const loading = deferredReply();
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: [] },
      [`GET ${path}`]: [loading.promise, { status: 200, body: [{ ...entry, seatsAvailable: 2 }] }],
      'GET /api/events/12': { status: 200, body: { ...details, seatsAvailable: 2 } },
      'POST /api/events/12/book': { status: 201, body: {
        id: '31', userId: '7', eventId: '12', tickets: 1, unitPricePaise: 149900,
        totalPricePaise: '149900', status: 'confirmed', bookedAt: entry.joinedAt,
      } },
    });
    const { user } = renderApp('/events');
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'My Waitlist' }));
    expect(await screen.findByText('Loading your waitlist…')).toBeInTheDocument();
    await act(async () => loading.resolve(ready));
    const listing = within(await screen.findByRole('article', { name: event.name }));
    expect(listing.getByText('Sold out')).toBeInTheDocument();
    expect(listing.queryByRole('link', { name: 'Book tickets' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Refresh availability' }));
    const available = within(await screen.findByRole('article', { name: event.name }));
    expect(available.getByText('2 seats left')).toBeInTheDocument();
    await user.click(available.getByRole('link', { name: 'Book tickets' }));
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);
    await user.click(await screen.findByRole('button', { name: 'Book', exact: true }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Confirm booking' }));
    expect(await dialog.findByText(/Booked 1 ticket/)).toBeInTheDocument();
    expect(backend.requestsTo('/api/events/12/book')[0]?.body).toEqual({ tickets: 1 });
  });

  it('leaves a past event and removes a deleted event on refresh', async () => {
    signIn();
    const backend = fakeBackend({
      [`GET ${path}`]: [{ status: 200, body: [entry, past] }, { status: 200, body: [] }],
      [`DELETE ${path}/13`]: { status: 204 },
    });
    const { user } = renderApp('/waitlist');
    const old = within(await screen.findByRole('article', { name: past.name }));
    expect(old.getByText('Event started')).toBeInTheDocument();
    expect(old.queryByRole('link', { name: 'Book tickets' })).toBeNull();
    await user.click(old.getByRole('button', { name: 'Leave waitlist' }));
    expect(await screen.findByText('Removed from your waitlist.')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: past.name })).toBeNull();
    expect(backend.requestsTo(`${path}/13`)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Refresh availability' }));
    expect(await screen.findByText('Your waitlist is empty.')).toBeInTheDocument();
  });

  it('shows a load error and recovers to an empty waitlist', async () => {
    signIn();
    fakeBackend({ [`GET ${path}`]: [{ status: 503 }, { status: 200, body: [] }] });
    const { user } = renderApp('/waitlist');
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn.t load your waitlist/i);
    await user.click(screen.getByRole('button', { name: 'Refresh availability' }));
    expect(await screen.findByText('Your waitlist is empty.')).toBeInTheDocument();
  });

  it('protects direct waitlist URLs while signed out', async () => {
    const backend = fakeBackend({});
    renderApp('/waitlist');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(backend.requests).toHaveLength(0);
  });
});
