import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { deferredReply, fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

/** Shaped exactly like items of GET /api/events and the Event bodies of the admin endpoints (Step 85 audit). */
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
const jazzEvening = {
  id: '13',
  code: 'EVT-JAZZ-01',
  name: 'Jazz Evening',
  venue: 'Blue Frog, Mumbai',
  category: 'concert',
  startsAt: '2030-03-18T14:30:00.000Z',
  ticketPricePaise: 0,
  seatsAvailable: 40,
};

/** What a datetime-local input shows for an instant, in the viewer's time zone. */
function localInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function eventRow(name: string) {
  return screen.getByRole('article', { name });
}

function signInAsAdmin() {
  return signedInAs({ sub: '1', role: 'admin' });
}

describe('admin event management', () => {
  describe('access', () => {
    it('lets an admin open event management from the navigation', async () => {
      const accessToken = signInAsAdmin();
      const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
      const { user } = renderApp('/events');
      await screen.findByRole('article', { name: 'Indie Night Live' });

      await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Manage events' }));

      expect(await screen.findByRole('heading', { level: 1, name: 'Manage events' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
      const row = await screen.findByRole('article', { name: 'Indie Night Live' });
      expect(row).toHaveTextContent('EVT-INDIE-01');
      expect(row).toHaveTextContent('6 seats left');
      expect(within(row).getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/admin/events/12/edit');
      for (const request of backend.requestsTo('/api/events')) {
        expect(request.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);
      }
    });

    it('gives a regular user no admin link and refuses the page without any request', async () => {
      signedInAs({ sub: '7', role: 'user' });
      const backend = fakeBackend({});
      renderApp('/admin/events');

      expect(await screen.findByText("You don't have access to this page.")).toBeInTheDocument();
      expect(within(screen.getByRole('navigation', { name: 'Main' })).queryByRole('link', { name: 'Manage events' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Manage events' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to events' })).toBeInTheDocument();
      expect(backend.requests).toHaveLength(0);
    });
  });

  describe('creating an event', () => {
    async function fillNewEvent(user: ReturnType<typeof renderApp>['user']) {
      await user.type(screen.getByLabelText('Code'), 'EVT-TECH-01');
      await user.type(screen.getByLabelText('Name'), 'Tech Summit');
      await user.type(screen.getByLabelText('Venue'), 'NSCI Dome, Mumbai');
      await user.type(screen.getByLabelText('Category'), 'conference');
      await user.type(screen.getByLabelText('Date and time'), '2030-04-02T10:00');
      await user.type(screen.getByLabelText('Ticket price (₹)'), '1499.99');
      await user.type(screen.getByLabelText('Seats available'), '120');
    }

    it('sends the exact ISO time, paise and seat count, then lists the new event', async () => {
      const accessToken = signInAsAdmin();
      const techSummit = {
        id: '14',
        code: 'EVT-TECH-01',
        name: 'Tech Summit',
        venue: 'NSCI Dome, Mumbai',
        category: 'conference',
        startsAt: new Date(2030, 3, 2, 10, 0).toISOString(),
        ticketPricePaise: 149999,
        seatsAvailable: 120,
      };
      const backend = fakeBackend({
        'GET /api/events': [
          { status: 200, body: [indieNight] },
          { status: 200, body: [indieNight, techSummit] },
        ],
        'POST /api/events': { status: 201, body: techSummit },
      });
      const { user } = renderApp('/admin/events');
      await screen.findByRole('article', { name: 'Indie Night Live' });

      await user.click(screen.getByRole('link', { name: 'New event' }));
      expect(await screen.findByRole('heading', { level: 1, name: 'New event' })).toBeInTheDocument();
      await fillNewEvent(user);
      await user.click(screen.getByRole('button', { name: 'Create event' }));

      expect(await screen.findByRole('article', { name: 'Tech Summit' })).toHaveTextContent('120 seats left');
      const posts = backend.requestsTo('/api/events').filter((request) => request.method === 'POST');
      expect(posts).toHaveLength(1);
      expect(posts[0]!.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);
      expect(posts[0]!.body).toEqual({
        code: 'EVT-TECH-01',
        name: 'Tech Summit',
        venue: 'NSCI Dome, Mumbai',
        category: 'conference',
        startsAt: new Date(2030, 3, 2, 10, 0).toISOString(),
        ticketPricePaise: 149999,
        seatsAvailable: 120,
      });
    });

    it('shows a duplicate code as a field error and keeps what was typed', async () => {
      signInAsAdmin();
      const backend = fakeBackend({
        'GET /api/events': { status: 200, body: [indieNight] },
        'POST /api/events': {
          status: 409,
          body: { error: { code: 'EVENT_CODE_ALREADY_EXISTS', message: 'Event code is already in use' } },
        },
      });
      const { user } = renderApp('/admin/events');
      await screen.findByRole('article', { name: 'Indie Night Live' });

      await user.click(screen.getByRole('link', { name: 'New event' }));
      await screen.findByRole('heading', { level: 1, name: 'New event' });
      await fillNewEvent(user);
      await user.click(screen.getByRole('button', { name: 'Create event' }));

      const code = screen.getByLabelText('Code');
      await waitFor(() => expect(code).toHaveAccessibleDescription('Another event already uses this code.'));
      expect(code).toHaveAttribute('aria-invalid', 'true');
      expect(code).toHaveValue('EVT-TECH-01');
      expect(screen.getByLabelText('Name')).toHaveValue('Tech Summit');
      expect(screen.getByLabelText('Ticket price (₹)')).toHaveValue('1499.99');
      expect(screen.getByLabelText('Seats available')).toHaveValue(120);
      expect(screen.getByRole('heading', { level: 1, name: 'New event' })).toBeInTheDocument();
      expect(backend.requestsTo('/api/events').filter((request) => request.method === 'POST')).toHaveLength(1);
    });

    it('validates the optional end time, then submits trimmed metadata', async () => {
      signInAsAdmin();
      const backend = fakeBackend({
        'POST /api/events': { status: 201, body: indieNight },
        'GET /api/events': { status: 200, body: [indieNight] },
      });
      const { user } = renderApp('/admin/events/new');
      await fillNewEvent(user);
      const end = screen.getByLabelText('End date and time');
      const create = screen.getByRole('button', { name: 'Create event' });
      fireEvent.change(end, { target: { value: '2030-04-02T10:00' } });
      await user.click(create);
      expect(end).toHaveAccessibleDescription('End date and time must be later than the start.');
      expect(end).toHaveFocus();
      expect(backend.requests.filter(({ method }) => method === 'POST')).toHaveLength(0);

      fireEvent.change(end, { target: { value: '2030-04-02T12:15' } });
      fireEvent.change(screen.getByLabelText('Description'), { target: { value: '  Talks\nWorkshops  ' } });
      await user.type(screen.getByLabelText('Accessibility information'), '  Step-free entrance  ');
      await user.click(create);
      expect(await screen.findByRole('heading', { name: 'Manage events' })).toBeInTheDocument();
      expect(backend.requests.find(({ method }) => method === 'POST')?.body).toMatchObject({
        description: 'Talks\nWorkshops', accessibilityInfo: 'Step-free entrance',
        endsAt: new Date(2030, 3, 2, 12, 15).toISOString(),
      });
    });
  });

  describe('editing an event', () => {
    it('loads the event, has no seat field, and sends only the editable fields to its id', async () => {
      signInAsAdmin();
      const updated = { ...indieNight, name: 'Indie Night Live: Encore', ticketPricePaise: 159950 };
      const backend = fakeBackend({
        'GET /api/events/12': { status: 200, body: { ...indieNight, description: null, endsAt: null, accessibilityInfo: null } },
        'GET /api/events': { status: 200, body: [updated, jazzEvening] },
        'PUT /api/events/12': { status: 200, body: updated },
      });
      // Opened directly, as after a reload or from a bookmarked link.
      const { user } = renderApp('/admin/events/12/edit');

      expect(await screen.findByRole('heading', { level: 1, name: /Edit event/ })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Indie Night Live'));
      expect(screen.getByLabelText('Code')).toHaveValue('EVT-INDIE-01');
      expect(screen.getByLabelText('Venue')).toHaveValue('Phoenix Arena, Pune');
      expect(screen.getByLabelText('Category')).toHaveValue('concert');
      expect(screen.getByLabelText('Date and time')).toHaveValue(localInputValue(indieNight.startsAt));
      expect(screen.getByLabelText('Ticket price (₹)')).toHaveValue('1499.00');
      expect(screen.queryByLabelText(/seat/i)).not.toBeInTheDocument();

      const name = screen.getByLabelText('Name');
      await user.clear(name);
      await user.type(name, 'Indie Night Live: Encore');
      const price = screen.getByLabelText('Ticket price (₹)');
      await user.clear(price);
      await user.type(price, '1599.50');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      const encore = await screen.findByRole('article', { name: 'Indie Night Live: Encore' });
      expect(encore).toHaveTextContent('6 seats left');
      const puts = backend.requests.filter((request) => request.method === 'PUT');
      expect(puts).toHaveLength(1);
      expect(puts[0]!.path).toBe('/api/events/12');
      expect(puts[0]!.body).toEqual({
        code: 'EVT-INDIE-01',
        name: 'Indie Night Live: Encore',
        venue: 'Phoenix Arena, Pune',
        category: 'concert',
        startsAt: indieNight.startsAt,
        ticketPricePaise: 159950,
      });
    });

    it('loads current metadata by ID and sends null for fields the admin clears', async () => {
      signInAsAdmin();
      const endsAt = '2030-03-15T16:00:12.345Z';
      const backend = fakeBackend({
        'GET /api/events/12': { status: 200, body: {
          ...indieNight, description: 'Two sets', endsAt, accessibilityInfo: 'Accessible parking',
        } },
        'GET /api/events': { status: 200, body: [indieNight] },
        'PUT /api/events/12': { status: 200, body: indieNight },
      });
      const { user } = renderApp('/admin/events/12/edit');
      const description = await screen.findByLabelText('Description');
      const end = screen.getByLabelText('End date and time');
      const accessibility = screen.getByLabelText('Accessibility information');
      expect(description).toHaveValue('Two sets');
      expect(end).toHaveValue(localInputValue(endsAt));
      expect(accessibility).toHaveValue('Accessible parking');
      expect(backend.requestsTo('/api/events')).toHaveLength(0);

      fireEvent.change(description, { target: { value: 'Three sets' } });
      fireEvent.change(end, { target: { value: '' } });
      await user.clear(accessibility);
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(await screen.findByRole('heading', { name: 'Manage events' })).toBeInTheDocument();
      expect(backend.requestsTo('/api/events/12').find(({ method }) => method === 'PUT')?.body).toMatchObject({
        description: 'Three sets', endsAt: null, accessibilityInfo: null,
      });
    });

    it('retains exact untouched times even when they share a displayed minute', async () => {
      signInAsAdmin();
      const startsAt = '2030-03-15T14:00:05.250Z';
      const endsAt = '2030-03-15T14:00:30.100Z';
      const backend = fakeBackend({
        'GET /api/events/12': { status: 200, body: {
          ...indieNight, startsAt, endsAt, description: null, accessibilityInfo: 'Lift access',
        } },
        'GET /api/events': { status: 200, body: [indieNight] },
        'PUT /api/events/12': { status: 200, body: indieNight },
      });
      const { user } = renderApp('/admin/events/12/edit');
      expect(await screen.findByLabelText('End date and time')).toHaveValue(localInputValue(endsAt));
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(await screen.findByRole('heading', { name: 'Manage events' })).toBeInTheDocument();
      const body = backend.requestsTo('/api/events/12').find(({ method }) => method === 'PUT')?.body;
      expect(body).toMatchObject({ startsAt });
      expect(body).not.toHaveProperty('endsAt');
    });

    it('still limits the admin edit page to upcoming events', async () => {
      signInAsAdmin();
      fakeBackend({ 'GET /api/events/12': { status: 200, body: { ...indieNight, startsAt: '2000-01-01T00:00:00Z' } } });
      renderApp('/admin/events/12/edit');
      expect(await screen.findByText(/isn.t upcoming any more/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    });
  });

  describe('adding seats', () => {
    it.each([
      { quantity: '0', message: 'Enter at least 1 seat.' },
      { quantity: '2.5', message: 'Seats must be a whole number.' },
    ])('rejects $quantity with a field error and sends nothing', async ({ quantity, message }) => {
      signInAsAdmin();
      const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
      const { user } = renderApp('/admin/events');

      await user.click(within(await screen.findByRole('article', { name: 'Indie Night Live' })).getByRole('button', { name: 'Add seats' }));
      const dialog = await screen.findByRole('dialog', { name: /Add seats/ });
      const seats = within(dialog).getByLabelText('Seats to add');
      await user.type(seats, quantity);
      await user.click(within(dialog).getByRole('button', { name: 'Add seats' }));

      await waitFor(() => expect(seats).toHaveAccessibleDescription(message));
      expect(seats).toHaveAttribute('aria-invalid', 'true');
      expect(backend.requestsTo('/api/events/12/add-seats')).toHaveLength(0);
    });

    it('sends the integer once and shows the updated seat count', async () => {
      signInAsAdmin();
      const addition = deferredReply();
      const backend = fakeBackend({
        'GET /api/events': [
          { status: 200, body: [indieNight] },
          { status: 200, body: [{ ...indieNight, seatsAvailable: 56 }] },
        ],
        'POST /api/events/12/add-seats': addition.promise,
      });
      const { user } = renderApp('/admin/events');

      await user.click(within(await screen.findByRole('article', { name: 'Indie Night Live' })).getByRole('button', { name: 'Add seats' }));
      const dialog = await screen.findByRole('dialog', { name: /Add seats/ });
      await user.type(within(dialog).getByLabelText('Seats to add'), '50');
      const confirm = within(dialog).getByRole('button', { name: 'Add seats' });
      await user.click(confirm);
      await user.click(confirm);

      await waitFor(() => expect(backend.requestsTo('/api/events/12/add-seats')).toHaveLength(1));
      expect(backend.requestsTo('/api/events/12/add-seats')[0]!.body).toEqual({ seats: 50 });

      await act(async () => addition.resolve({ status: 200, body: { ...indieNight, seatsAvailable: 56 } }));

      await waitFor(() => expect(eventRow('Indie Night Live')).toHaveTextContent('56 seats left'));
      expect(backend.requestsTo('/api/events/12/add-seats')).toHaveLength(1);
    });
  });

  describe('deleting an event', () => {
    async function openDelete(user: ReturnType<typeof renderApp>['user']) {
      await user.click(within(await screen.findByRole('article', { name: 'Indie Night Live' })).getByRole('button', { name: 'Delete' }));
      const dialog = await screen.findByRole('dialog', { name: /Delete event/ });
      expect(dialog).toHaveTextContent('Indie Night Live');
      expect(dialog).toHaveTextContent('EVT-INDIE-01');
      return dialog;
    }

    it('Keep event closes the confirmation without sending anything', async () => {
      signInAsAdmin();
      const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight, jazzEvening] } });
      const { user } = renderApp('/admin/events');

      const dialog = await openDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Keep event' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(backend.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0);
      expect(eventRow('Indie Night Live')).toBeInTheDocument();
    });

    it('sends one DELETE and removes the event on 204', async () => {
      signInAsAdmin();
      const backend = fakeBackend({
        'GET /api/events': [
          { status: 200, body: [indieNight, jazzEvening] },
          { status: 200, body: [jazzEvening] },
        ],
        'DELETE /api/events/12': { status: 204 },
      });
      const { user } = renderApp('/admin/events');

      const dialog = await openDelete(user);
      const confirm = within(dialog).getByRole('button', { name: 'Delete event' });
      await user.click(confirm);
      await user.click(confirm);

      await waitFor(() => expect(screen.queryByRole('article', { name: 'Indie Night Live' })).not.toBeInTheDocument());
      expect(eventRow('Jazz Evening')).toBeInTheDocument();
      expect(backend.requests.filter((request) => request.method === 'DELETE')).toHaveLength(1);
    });

    it('explains EVENT_HAS_BOOKINGS and keeps the event', async () => {
      signInAsAdmin();
      const backend = fakeBackend({
        'GET /api/events': { status: 200, body: [indieNight, jazzEvening] },
        'DELETE /api/events/12': {
          status: 409,
          body: { error: { code: 'EVENT_HAS_BOOKINGS', message: 'Event has bookings and cannot be deleted' } },
        },
      });
      const { user } = renderApp('/admin/events');

      const dialog = await openDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete event' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/has bookings/i);
      expect(eventRow('Indie Night Live')).toBeInTheDocument();
      expect(backend.requests.filter((request) => request.method === 'DELETE')).toHaveLength(1);
    });
  });
});
