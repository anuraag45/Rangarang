import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeAccessToken } from './support/access-token';
import { fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';

const accessToken = fakeAccessToken({ sub: '7', role: 'user' });

/** Shaped exactly like an item of GET /api/events (Step 85 audit). */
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

describe('signing in', () => {
  it('lands on Upcoming events and shows each event with its price in rupees and seats left', async () => {
    const backend = fakeBackend({
      'POST /api/auth/login': { status: 200, body: { accessToken } },
      'GET /api/events': { status: 200, body: [indieNight] },
    });
    const { user } = renderApp('/login');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
    expect(await screen.findByText('Indie Night Live')).toBeInTheDocument();
    expect(screen.getByText('Phoenix Arena, Pune')).toBeInTheDocument();
    expect(screen.getByText('₹1,499.00')).toBeInTheDocument();
    expect(screen.getByText('6 seats left')).toBeInTheDocument();

    expect(backend.requests[0]).toMatchObject({
      method: 'POST',
      path: '/api/auth/login',
      body: { email: 'asha@example.com', password: 'correct-horse-battery' },
    });
    const eventsRequest = backend.requests.find((request) => request.path === '/api/events');
    expect(eventsRequest?.headers.get('Authorization')).toBe(`Bearer ${accessToken}`);
  });

  it('keeps INVALID_CREDENTIALS as a sign-in form error, not a session expiry', async () => {
    const backend = fakeBackend({
      'POST /api/auth/login': {
        status: 401,
        body: { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect' } },
      },
    });
    const { user } = renderApp('/login');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'not-the-right-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('Your session expired. Sign in again.')).not.toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
    expect(backend.requests).toHaveLength(1);
  });
});
