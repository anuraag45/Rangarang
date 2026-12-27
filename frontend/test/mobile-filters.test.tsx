import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBackend } from './support/fake-backend';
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

const ADVANCED_FILTERS = ['Venue', 'Category', 'From date', 'To date', 'Min price (₹)', 'Max price (₹)'];

function moreFilters() {
  return screen.getByRole('button', { name: 'More filters' });
}

/** The region More filters controls, found through its aria-controls. */
function advancedPanel() {
  const id = moreFilters().getAttribute('aria-controls');
  expect(id).toBeTruthy();
  const panel = document.getElementById(id!);
  expect(panel).not.toBeNull();
  return panel!;
}

/**
 * On narrow screens the advanced filters collapse behind More filters so events show first.
 * Hiding is CSS-only below the md breakpoint, so desktop always shows every filter; these tests
 * cover the toggle's contract, which is the same at every width.
 */
describe('More filters on narrow screens', () => {
  beforeEach(() => {
    signedInAs({ sub: '7', role: 'user' });
  });

  it('toggles the advanced panel, exposes its expanded state, and sends no search', async () => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');
    await screen.findByRole('article', { name: 'Indie Night Live' });

    const toggle = moreFilters();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    // The panel holds every filter except Name, which stays in view.
    const panel = advancedPanel();
    for (const label of ADVANCED_FILTERS) {
      expect(within(panel).getByLabelText(label)).toBeInTheDocument();
    }
    expect(within(panel).queryByLabelText('Name')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    // Opening and closing is not a search.
    expect(backend.requestsTo('/api/events/search')).toHaveLength(0);
    expect(backend.requestsTo('/api/events')).toHaveLength(1);
  });

  it('keeps the values typed in the panel when it is closed and reopened', async () => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');
    await screen.findByRole('article', { name: 'Indie Night Live' });

    await user.click(moreFilters());
    await user.type(screen.getByLabelText('Name'), 'night');
    await user.type(screen.getByLabelText('Venue'), 'arena');
    await user.type(screen.getByLabelText('Min price (₹)'), '100');
    await user.type(screen.getByLabelText('To date'), '2030-03-20');

    await user.click(moreFilters());
    expect(moreFilters()).toHaveAttribute('aria-expanded', 'false');
    await user.click(moreFilters());
    expect(moreFilters()).toHaveAttribute('aria-expanded', 'true');

    expect(screen.getByLabelText('Name')).toHaveValue('night');
    expect(screen.getByLabelText('Venue')).toHaveValue('arena');
    expect(screen.getByLabelText('Min price (₹)')).toHaveValue('100');
    expect(screen.getByLabelText('To date')).toHaveValue('2030-03-20');
    // Nothing was applied: the values are still a draft.
    expect(backend.requestsTo('/api/events/search')).toHaveLength(0);
  });

  it('opens the collapsed panel and focuses the invalid field when Apply filters fails validation', async () => {
    const backend = fakeBackend({ 'GET /api/events': { status: 200, body: [indieNight] } });
    const { user } = renderApp('/events');
    await screen.findByRole('article', { name: 'Indie Night Live' });

    await user.click(moreFilters());
    await user.type(screen.getByLabelText('Min price (₹)'), '2000');
    await user.type(screen.getByLabelText('Max price (₹)'), '1000');
    await user.click(moreFilters());
    expect(moreFilters()).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    const maxPrice = screen.getByLabelText('Max price (₹)');
    await waitFor(() => expect(moreFilters()).toHaveAttribute('aria-expanded', 'true'));
    expect(maxPrice).toHaveFocus();
    expect(maxPrice).toHaveAccessibleDescription('Max price must be at least Min price.');
    expect(backend.requestsTo('/api/events/search')).toHaveLength(0);
  });
});
