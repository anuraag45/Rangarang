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

describe('the booking confirmation', () => {
  beforeEach(() => {
    signedInAs({ sub: '7', role: 'user' });
  });

  it('shows the server’s unit price and exact total, without the quote or availability it replaced', async () => {
    const booking = deferredReply();
    fakeBackend({
      'GET /api/events': [
        { status: 200, body: [indieNight] },
        { status: 200, body: [{ ...indieNight, ticketPricePaise: 150000, seatsAvailable: 4 }] },
      ],
      'POST /api/events/12/book': booking.promise,
    });
    const { user } = renderApp('/events');

    await user.click(
      within(await screen.findByRole('article', { name: 'Indie Night Live' })).getByRole('button', { name: 'Book' }),
    );
    const dialog = await screen.findByRole('dialog', { name: /Indie Night Live/ });
    const tickets = within(dialog).getByLabelText('Tickets');
    await user.clear(tickets);
    await user.type(tickets, '2');
    // The quote the user confirmed: the list's price, availability and preview total.
    expect(dialog).toHaveTextContent('₹1,499.00');
    expect(dialog).toHaveTextContent('6 seats left');
    expect(dialog).toHaveTextContent('₹2,998.00');

    await user.click(within(dialog).getByRole('button', { name: 'Confirm booking' }));
    // The price changed after the list loaded; the server booked at its own price.
    await act(async () =>
      booking.resolve({
        status: 201,
        body: {
          id: '31',
          userId: '7',
          eventId: '12',
          tickets: 2,
          unitPricePaise: 150000,
          totalPricePaise: '300000',
          status: 'confirmed',
          bookedAt: '2030-03-01T09:15:00.000Z',
        },
      }),
    );
    await waitFor(() => expect(dialog).toHaveTextContent('Booked 2 tickets for Indie Night Live'));

    // What the server recorded: its unit price and its exact total.
    expect(dialog).toHaveTextContent('₹1,500.00');
    expect(dialog).toHaveTextContent('₹3,000.00');
    // Nothing from the pre-booking quote remains.
    expect(dialog).not.toHaveTextContent('₹1,499.00');
    expect(dialog).not.toHaveTextContent('₹2,998.00');
    expect(dialog).not.toHaveTextContent(/seats? left|Sold out/);
    expect(within(dialog).queryByText('Availability')).not.toBeInTheDocument();
  });
});
