import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeAccessToken } from './support/access-token';
import { fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';

describe('an expired session', () => {
  it('clears the session and returns to sign-in with the expiry message when a protected request gets 401', async () => {
    fakeBackend({
      'POST /api/auth/login': {
        status: 200,
        body: { accessToken: fakeAccessToken({ sub: '7', role: 'user' }) },
      },
      // The server rejected the token, e.g. because it expired after the page loaded.
      'GET /api/events': {
        status: 401,
        body: { error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' } },
      },
    });
    const { user } = renderApp('/login');

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Your session expired. Sign in again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Upcoming events' })).not.toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
  });
});
