import { act, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { deferredReply, fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

/** Shaped exactly like items of GET /api/events (Step 85 audit). */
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
const confirmedBooking = {
  id: '31',
  userId: '7',
  eventId: '12',
  tickets: 2,
  unitPricePaise: 149900,
  totalPricePaise: '299800',
  status: 'confirmed',
  bookedAt: '2030-03-01T09:15:00.000Z',
};

async function openBooking(user: ReturnType<typeof renderApp>['user']) {
  await user.click(
    within(await screen.findByRole('article', { name: 'Indie Night Live' })).getByRole('button', { name: 'Book' }),
  );
  const dialog = await screen.findByRole('dialog', { name: /Indie Night Live/ });
  return {
    dialog,
    tickets: within(dialog).getByLabelText('Tickets'),
    add: within(dialog).getByRole('button', { name: 'Add a ticket' }),
    remove: within(dialog).getByRole('button', { name: 'Remove a ticket' }),
  };
}

describe('the ticket stepper in the booking dialog', () => {
  beforeEach(() => {
    signedInAs({ sub: '7', role: 'user' });
  });

  it('changes the quantity and the exact preview total without sending a request', async () => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');
    const { dialog, tickets, add, remove } = await openBooking(user);
    expect(tickets).toHaveValue(1);

    await user.click(add);
    expect(tickets).toHaveValue(2);
    expect(dialog).toHaveTextContent('₹2,998.00');

    await user.click(add);
    expect(tickets).toHaveValue(3);
    expect(dialog).toHaveTextContent('₹4,497.00');

    await user.click(remove);
    expect(tickets).toHaveValue(2);
    expect(dialog).toHaveTextContent('₹2,998.00');

    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);
    expect(backend.requests.map(({ method, pathname }) => `${method} ${pathname}`)).toEqual(['GET /api/events']);
  });

  it('stops at 1 ticket and at the seats available', async () => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');
    const { dialog, tickets, add, remove } = await openBooking(user);

    // At the minimum, only adding is possible.
    expect(remove).toBeDisabled();
    expect(add).toBeEnabled();

    for (let pressed = 0; pressed < 5; pressed++) await user.click(add);
    expect(tickets).toHaveValue(6);
    expect(dialog).toHaveTextContent('₹8,994.00');
    // At the 6 seats available, only removing is possible.
    expect(add).toBeDisabled();
    expect(remove).toBeEnabled();

    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);
  });

  it('works from a typed quantity and clears that quantity’s error once it is valid', async () => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');
    const { dialog, tickets, add, remove } = await openBooking(user);

    await user.clear(tickets);
    await user.type(tickets, '4');
    await user.click(add);
    expect(tickets).toHaveValue(5);
    expect(dialog).toHaveTextContent('₹7,495.00');

    // One more than the seats available: the field error explains it and adding stays off.
    await user.clear(tickets);
    await user.type(tickets, '7');
    expect(add).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));
    await waitFor(() => expect(tickets).toHaveAccessibleDescription('Only 6 seats are available.'));

    await user.click(remove);
    expect(tickets).toHaveValue(6);
    expect(tickets).not.toHaveAttribute('aria-invalid');
    expect(dialog).toHaveTextContent('₹8,994.00');
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(0);
  });

  it('is disabled while the booking is pending, and the request carries the stepped quantity', async () => {
    const booking = deferredReply();
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: [indieNight] },
      'POST /api/events/12/book': booking.promise,
    });
    const { user } = renderApp('/events');
    const { dialog, add, remove } = await openBooking(user);

    await user.click(add);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));

    await waitFor(() => expect(backend.requestsTo('/api/events/12/book')).toHaveLength(1));
    expect(add).toBeDisabled();
    expect(remove).toBeDisabled();
    // Pressing while pending changes nothing and sends nothing.
    await user.click(add);
    expect(backend.requestsTo('/api/events/12/book')).toHaveLength(1);
    expect(backend.requestsTo('/api/events/12/book')[0]!.body).toEqual({ tickets: 2 });

    await act(async () => booking.resolve({ status: 201, body: confirmedBooking }));
    await waitFor(() => expect(dialog).toHaveTextContent('Booked 2 tickets for Indie Night Live'));
  });
});
