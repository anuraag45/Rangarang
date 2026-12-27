import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

const event = { name: 'Indie Night <Live>', venue: 'Phoenix Arena, Pune', startsAt: '2035-03-15T14:00:00.000Z' };
const booking = {
  id: '31', userId: '7', eventId: '12', tickets: 2, unitPricePaise: 149950, totalPricePaise: '299900',
  status: 'confirmed', bookedAt: '2035-03-01T09:15:00.000Z', cancelledAt: null, event,
};
const ticket = {
  reference: 'RR-31', qrPayload: 'rangarang:ticket:v1:70ed8327-90de-4e1d-aacb-a6e85959007c',
  tickets: booking.tickets, totalPricePaise: booking.totalPricePaise, status: booking.status, event,
};
const endpoint = '/api/bookings/31/ticket';

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('digital tickets', () => {
  it('opens the ticket from My Bookings and displays the original group booking with one QR', async () => {
    const token = signedInAs({ sub: '7', role: 'user' });
    const backend = fakeBackend({
      'GET /api/bookings/me': { status: 200, body: [booking] },
      [`GET ${endpoint}`]: { status: 200, body: ticket },
    });
    const { user } = renderApp('/bookings');
    const entry = within(await screen.findByRole('article', { name: event.name }));
    expect(entry.getByRole('button', { name: 'Cancel booking' })).toBeEnabled();
    await user.click(entry.getByRole('link', { name: 'View ticket' }));
    const sheet = within(await screen.findByRole('article', { name: event.name }));
    for (const value of ['Rangarang', 'RR-31', event.venue, '2 tickets', '₹2,999.00', 'Confirmed']) {
      expect(sheet.getByText(value, { exact: true })).toBeInTheDocument();
    }
    expect(sheet.getAllByRole('img', { name: 'Admission QR code' })).toHaveLength(1);
    expect(sheet.getByText(/check-in must verify the live booking/i)).toBeInTheDocument();
    expect(document.querySelector(`time[datetime="${event.startsAt}"]`)).not.toBeNull();
    expect(backend.requestsTo(endpoint)[0]?.headers.get('Authorization')).toBe(`Bearer ${token}`);
  });

  it('downloads a standalone ticket and prints through the browser', async () => {
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ [`GET ${endpoint}`]: { status: 200, body: ticket } });
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:rangarang-test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', class extends URL {
      static override createObjectURL = createObjectURL;
      static override revokeObjectURL = revokeObjectURL;
    });
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('Rangarang-RR-31.html');
      expect(this.getAttribute('href')).toBe('blob:rangarang-test');
    });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});

    try {
      const { user } = renderApp('/bookings/31/ticket');
      await user.click(await screen.findByRole('button', { name: 'Download ticket' }));
      expect(download).toHaveBeenCalledOnce();
      const blob = createObjectURL.mock.calls[0]?.[0];
      expect(blob?.type).toBe('text/html;charset=utf-8');
      const html = await readBlob(blob!);
      const saved = new DOMParser().parseFromString(html, 'text/html');
      expect(saved.body.textContent).toContain(event.name);
      expect(saved.body.textContent).toContain('RR-31');
      expect(saved.body.textContent).toContain('₹2,999.00');
      expect(saved.querySelector('svg[aria-label="Admission QR code"] path')).not.toBeNull();
      expect(saved.querySelector('script, link[rel="stylesheet"]')).toBeNull();
      expect(saved.querySelector('live')).toBeNull();
      expect(saved.querySelector('meta[http-equiv="Content-Security-Policy"]')).not.toBeNull();
      await user.click(screen.getByRole('button', { name: 'Print ticket' }));
      expect(print).toHaveBeenCalledOnce();
    } finally {
      download.mockRestore();
      print.mockRestore();
    }
  });

  it('shows a cancelled ticket as invalid and suppresses QR and exports even if a payload is present', async () => {
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ [`GET ${endpoint}`]: { status: 200, body: { ...ticket, status: 'cancelled' } } });
    renderApp('/bookings/31/ticket');
    expect(await screen.findByText('This ticket is invalid.')).toBeInTheDocument();
    expect(screen.getByText('Cancelled', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('RR-31')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Admission QR code' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download ticket|print ticket/i })).not.toBeInTheDocument();
  });

  it('refuses to encode an unexpected payload and offers retry', async () => {
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ [`GET ${endpoint}`]: [
      { status: 200, body: { ...ticket, qrPayload: 'https://example.test/unexpected' } },
      { status: 200, body: ticket },
    ] });
    const { user } = renderApp('/bookings/31/ticket');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not prepare the QR code.');
    expect(screen.queryByRole('img', { name: 'Admission QR code' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download ticket|print ticket/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('img', { name: 'Admission QR code' })).toBeInTheDocument();
  });

  it('handles an unavailable ticket without exposing ticket data', async () => {
    signedInAs({ sub: '7', role: 'user' });
    fakeBackend({ [`GET ${endpoint}`]: { status: 404, body: { error: { code: 'BOOKING_NOT_FOUND', message: 'Booking not found' } } } });
    renderApp('/bookings/31/ticket');
    expect(await screen.findByText('Ticket not found.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to My Bookings' })).toHaveAttribute('href', '/bookings');
  });

  it('asks signed-out visitors to sign in before requesting a ticket', async () => {
    const backend = fakeBackend({});
    renderApp('/bookings/31/ticket');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(backend.requests).toHaveLength(0);
  });
});
