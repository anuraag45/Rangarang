import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { deferredReply, fakeBackend, LOST_RESPONSE } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

const path = '/api/admin/check-ins';
const event = { name: 'Indie Night', venue: 'Phoenix Arena, Pune', startsAt: '2035-03-15T14:00:00.000Z' };
const ticket = { reference: 'RR-31', bookingStatus: 'confirmed', tickets: 3, event, attendance: null };
const attendance = { checkedInAt: '2035-03-15T13:00:00.000Z', checkedInBy: '1' };
const checkInTicket = { ...ticket, attendance };
const cancelledTicket = { ...checkInTicket, bookingStatus: 'cancelled' };

function admin() {
  return signedInAs({ sub: '1', role: 'admin' });
}

async function manualLookup(user: ReturnType<typeof renderApp>['user'], reference = '  RR-31  ') {
  const field = await screen.findByLabelText('Booking reference');
  await user.clear(field);
  await user.type(field, reference);
  await user.click(screen.getByRole('button', { name: 'Look up ticket' }));
}

describe('organizer check-in dashboard', () => {
  it('shows Check-in in navigation only for admins and protects the dashboard URL', async () => {
    signedInAs({ sub: '7', role: 'user' });
    const backend = fakeBackend({});
    renderApp('/admin/check-in');
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', { name: 'Check-in' })).toBeNull();
    expect(backend.requests).toHaveLength(0);
  });

  it('allows admins to navigate to manual lookup without sending a request', async () => {
    admin();
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [] } });
    const { user } = renderApp('/events');
    const link = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Check-in' });
    await user.click(link);
    expect(await screen.findByRole('heading', { name: 'Organizer check-in' })).toBeInTheDocument();
    expect(screen.getByLabelText('Booking reference')).toBeInTheDocument();
    expect(backend.requests.filter(({ method }) => method === 'POST')).toHaveLength(0);
  });

  it('previews the whole group and records it once after explicit confirmation', async () => {
    const token = admin();
    const lookup = deferredReply();
    const admit = deferredReply();
    const backend = fakeBackend({ [`POST ${path}/lookup`]: lookup.promise, [`POST ${path}`]: admit.promise });
    const { user } = renderApp('/admin/check-in');
    await manualLookup(user);
    expect(screen.getByRole('status')).toHaveTextContent('Looking up ticket');
    expect(screen.getByRole('button', { name: 'Look up ticket' })).toBeDisabled();
    expect(backend.requestsTo(`${path}/lookup`)[0]?.body).toEqual({ identifier: 'RR-31' });
    expect(backend.requestsTo(`${path}/lookup`)[0]?.headers.get('authorization')).toBe(`Bearer ${token}`);
    expect(backend.requestsTo(path)).toHaveLength(0);

    await act(async () => lookup.resolve({ status: 200, body: ticket }));
    expect(await screen.findByText('Valid ticket', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Indie Night')).toBeInTheDocument();
    expect(screen.getByText(event.venue)).toBeInTheDocument();
    expect(screen.getByText('3 tickets', { exact: true })).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Confirm check-in' });
    await user.click(confirm);
    expect(confirm).toBeDisabled();
    await user.click(confirm);
    expect(backend.requestsTo(path)).toHaveLength(1);
    expect(backend.requestsTo(path)[0]?.body).toEqual({ reference: 'RR-31' });
    await act(async () => admit.resolve({ status: 201, body: { outcome: 'checked_in', ticket: checkInTicket } }));

    expect(await screen.findByText('Successfully checked in', { exact: true })).toBeInTheDocument();
    expect(document.querySelector(`time[datetime="${attendance.checkedInAt}"]`)).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Confirm check-in' })).toBeNull();
  });

  it.each([
    { status: 'Already checked in', result: checkInTicket, afterText: false },
    { status: 'Cancelled ticket', result: cancelledTicket, afterText: true },
  ])('shows $status with the original admission time', async ({ status, result, afterText }) => {
    admin();
    const backend = fakeBackend({ [`POST ${path}/lookup`]: { status: 200, body: result } });
    const { user } = renderApp('/admin/check-in');
    await manualLookup(user);
    expect(await screen.findByText(status, { exact: true })).toBeInTheDocument();
    expect(document.querySelector(`time[datetime="${attendance.checkedInAt}"]`)).not.toBeNull();
    expect(Boolean(screen.queryByText('Checked in before cancellation.'))).toBe(afterText);
    expect(screen.queryByRole('button', { name: 'Confirm check-in' })).toBeNull();
    expect(backend.requestsTo(path)).toHaveLength(0);
  });

  it('shows the live cancellation conflict even when the lookup was valid', async () => {
    admin();
    fakeBackend({
      [`POST ${path}/lookup`]: { status: 200, body: ticket },
      [`POST ${path}`]: { status: 409, body: {
        outcome: 'cancelled', ticket: { ...ticket, bookingStatus: 'cancelled' }, error: { code: 'TICKET_CANCELLED' },
      } },
    });
    const { user } = renderApp('/admin/check-in');
    await manualLookup(user);
    await user.click(await screen.findByRole('button', { name: 'Confirm check-in' }));
    expect(await screen.findByText('Cancelled ticket', { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm check-in' })).toBeNull();
  });

  it('reports invalid tickets and lookup errors without exposing a confirmation action', async () => {
    admin();
    fakeBackend({ [`POST ${path}/lookup`]: [
      { status: 400, body: { error: { code: 'INVALID_TICKET', message: 'Invalid ticket.' } } },
      { status: 500, body: { error: { code: 'CHECK_IN_UNAVAILABLE', message: 'Try again shortly.' } } },
    ] });
    const { user } = renderApp('/admin/check-in');
    await manualLookup(user, 'invalid');
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid ticket.');
    expect(screen.queryByRole('button', { name: 'Confirm check-in' })).toBeNull();
    await manualLookup(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again shortly.');
    expect(screen.queryByRole('button', { name: 'Confirm check-in' })).toBeNull();
  });

  it('asks for a fresh lookup when an admission response is lost and never retries the write', async () => {
    admin();
    const backend = fakeBackend({
      [`POST ${path}/lookup`]: [{ status: 200, body: ticket }, { status: 200, body: checkInTicket }],
      [`POST ${path}`]: LOST_RESPONSE,
    });
    const { user } = renderApp('/admin/check-in');
    await manualLookup(user);
    await user.click(await screen.findByRole('button', { name: 'Confirm check-in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/look up this booking again/i);
    expect(screen.queryByRole('button', { name: 'Confirm check-in' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Look up ticket' }));
    expect(await screen.findByText('Already checked in', { exact: true })).toBeInTheDocument();
    await waitFor(() => expect(backend.requestsTo(path)).toHaveLength(1));
  });
});
