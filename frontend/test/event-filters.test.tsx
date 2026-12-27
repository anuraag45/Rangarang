import { act, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { deferredReply, fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

/** Shaped exactly like items of GET /api/events and GET /api/events/search (Step 85 audit). */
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
const techTalk = {
  id: '14',
  code: 'EVT-TALK-01',
  name: 'Tech Talk',
  venue: 'NSCI Dome, Mumbai',
  category: 'conference',
  startsAt: '2030-04-02T04:30:00.000Z',
  ticketPricePaise: 99900,
  seatsAvailable: 120,
};
const allUpcoming = [indieNight, jazzEvening, techTalk];

/** The ISO instants the API should receive for date-only filters, in the viewer's time zone. */
const startOfLocalDay = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 0, 0, 0, 0).toISOString();
const endOfLocalDay = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 23, 59, 59, 999).toISOString();

function eventNamesOnPage() {
  return screen.queryAllByRole('article').map((card) => card.querySelector('h2')?.textContent);
}

describe('filtering upcoming events', () => {
  beforeEach(() => {
    signedInAs({ sub: '7', role: 'user' });
  });

  it('sends every filter to GET /api/events/search in the API’s format and shows the matches', async () => {
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: allUpcoming },
      'GET /api/events/search': { status: 200, body: [indieNight] },
    });
    const { user } = renderApp('/events');
    await screen.findByText('Tech Talk');

    await user.type(screen.getByLabelText('Name'), 'night');
    await user.type(screen.getByLabelText('Venue'), 'arena');
    await user.type(screen.getByLabelText('Category'), 'concert');
    await user.type(screen.getByLabelText('From date'), '2030-03-10');
    await user.type(screen.getByLabelText('To date'), '2030-03-20');
    await user.type(screen.getByLabelText('Min price (₹)'), '0');
    await user.type(screen.getByLabelText('Max price (₹)'), '1499.99');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(eventNamesOnPage()).toEqual(['Indie Night Live']));
    const searches = backend.requestsTo('/api/events/search');
    expect(searches).toHaveLength(1);
    expect(Object.fromEntries(searches[0]!.query)).toEqual({
      name: 'night',
      venue: 'arena',
      category: 'concert',
      from: startOfLocalDay(2030, 3, 10),
      to: endOfLocalDay(2030, 3, 20),
      minPricePaise: '0',
      maxPricePaise: '149999',
    });
  });

  it('leaves blank and whitespace-only filters out of the request', async () => {
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: allUpcoming },
      'GET /api/events/search': { status: 200, body: [jazzEvening] },
    });
    const { user } = renderApp('/events');
    await screen.findByText('Tech Talk');

    await user.type(screen.getByLabelText('Name'), '  jazz  ');
    await user.type(screen.getByLabelText('Venue'), '   ');
    await user.type(screen.getByLabelText('Max price (₹)'), '0');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => expect(eventNamesOnPage()).toEqual(['Jazz Evening']));
    const [search] = backend.requestsTo('/api/events/search');
    expect(Object.fromEntries(search!.query)).toEqual({ name: 'jazz', maxPricePaise: '0' });
  });

  it('restores filters from the URL on load, and Clear filters returns to the unfiltered list', async () => {
    const backend = fakeBackend({
      'GET /api/events/search': { status: 200, body: [indieNight] },
      'GET /api/events': { status: 200, body: allUpcoming },
    });
    const { user } = renderApp(
      '/events?name=night&venue=arena&category=concert&from=2030-03-10&to=2030-03-20&minPrice=0&maxPrice=1499.99',
    );

    await waitFor(() => expect(eventNamesOnPage()).toEqual(['Indie Night Live']));
    expect(screen.getByLabelText('Name')).toHaveValue('night');
    expect(screen.getByLabelText('Venue')).toHaveValue('arena');
    expect(screen.getByLabelText('Category')).toHaveValue('concert');
    expect(screen.getByLabelText('From date')).toHaveValue('2030-03-10');
    expect(screen.getByLabelText('To date')).toHaveValue('2030-03-20');
    expect(screen.getByLabelText('Min price (₹)')).toHaveValue('0');
    expect(screen.getByLabelText('Max price (₹)')).toHaveValue('1499.99');
    expect(backend.requestsTo('/api/events')).toHaveLength(0);
    expect(Object.fromEntries(backend.requestsTo('/api/events/search')[0]!.query)).toEqual({
      name: 'night',
      venue: 'arena',
      category: 'concert',
      from: startOfLocalDay(2030, 3, 10),
      to: endOfLocalDay(2030, 3, 20),
      minPricePaise: '0',
      maxPricePaise: '149999',
    });

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    await waitFor(() =>
      expect(eventNamesOnPage()).toEqual(['Indie Night Live', 'Jazz Evening', 'Tech Talk']),
    );
    for (const label of ['Name', 'Venue', 'Category', 'From date', 'To date', 'Min price (₹)', 'Max price (₹)']) {
      expect(screen.getByLabelText(label)).toHaveValue('');
    }
    expect(backend.requestsTo('/api/events')).toHaveLength(1);
    expect(backend.requestsTo('/api/events/search')).toHaveLength(1);
  });

  it.each([
    {
      range: 'a To date before the From date',
      fill: { 'From date': '2030-03-20', 'To date': '2030-03-10' },
      field: 'To date',
      message: 'To date must be on or after From date.',
    },
    {
      range: 'a Max price below the Min price',
      fill: { 'Min price (₹)': '2000', 'Max price (₹)': '1000' },
      field: 'Max price (₹)',
      message: 'Max price must be at least Min price.',
    },
  ])('rejects $range with a field error and sends no search', async ({ fill, field, message }) => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: allUpcoming } });
    const { user } = renderApp('/events');
    await screen.findByText('Tech Talk');

    for (const [label, value] of Object.entries(fill)) {
      await user.type(screen.getByLabelText(label), value);
    }
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    const input = screen.getByLabelText(field);
    await waitFor(() => expect(input).toHaveAccessibleDescription(message));
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(eventNamesOnPage()).toEqual(['Indie Night Live', 'Jazz Evening', 'Tech Talk']);
    expect(backend.requestsTo('/api/events/search')).toHaveLength(0);
  });

  it('shows only the latest search’s results when an earlier search answers last', async () => {
    const jazzSearch = deferredReply();
    const nightSearch = deferredReply();
    const backend = fakeBackend({
      'GET /api/events': { status: 200, body: allUpcoming },
      'GET /api/events/search?name=jazz': jazzSearch.promise,
      'GET /api/events/search?name=night': nightSearch.promise,
    });
    const { user } = renderApp('/events');
    await screen.findByText('Tech Talk');

    const name = screen.getByLabelText('Name');
    await user.type(name, 'jazz');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await user.clear(name);
    await user.type(name, 'night');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(backend.requestsTo('/api/events/search')).toHaveLength(2));

    await act(async () => nightSearch.resolve({ status: 200, body: [indieNight] }));
    await waitFor(() => expect(eventNamesOnPage()).toEqual(['Indie Night Live']));

    await act(async () => jazzSearch.resolve({ status: 200, body: [jazzEvening] }));

    expect(eventNamesOnPage()).toEqual(['Indie Night Live']);
    expect(screen.getByLabelText('Name')).toHaveValue('night');
  });
});
