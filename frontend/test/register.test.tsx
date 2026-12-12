import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeAccessToken } from './support/access-token';
import { fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';

const accessToken = fakeAccessToken({ sub: '8', role: 'user' });

describe('registering', () => {
  it.each([
    ['ASCII', 'a'.repeat(72)],
    ['multibyte Unicode', '🎟'.repeat(18)],
  ])('blocks an over-limit %s password and accepts exactly 72 bytes', async (_encoding, boundary) => {
    const backend = fakeBackend({
      'POST /api/auth/register': {
        status: 201,
        body: { id: '8', name: 'Ravi Kumar', email: 'ravi@example.com', role: 'user' },
      },
      'POST /api/auth/login': { status: 200, body: { accessToken } },
      'GET /api/events': { status: 200, body: [] },
    });
    const { user } = renderApp('/register');
    await user.type(screen.getByLabelText('Name'), 'Ravi Kumar');
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    const password = screen.getByLabelText('Password');
    const submit = screen.getByRole('button', { name: 'Create account' });

    fireEvent.change(password, { target: { value: boundary + 'a' } });
    await user.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent(/password.*72 bytes.*UTF-8/i);
    expect(backend.requestsTo('/api/auth/register')).toHaveLength(0);

    fireEvent.change(password, { target: { value: boundary } });
    await user.click(submit);
    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
    expect(backend.requestsTo('/api/auth/register')[0]?.body).toMatchObject({ password: boundary });
  });

  it('creates the account, signs the user in with the same credentials, and lands on Upcoming events', async () => {
    const backend = fakeBackend({
      // POST /api/auth/register returns the public user and no token (Step 85 audit).
      'POST /api/auth/register': {
        status: 201,
        body: { id: '8', name: 'Ravi Kumar', email: 'ravi@example.com', role: 'user' },
      },
      'POST /api/auth/login': { status: 200, body: { accessToken } },
      'GET /api/events': { status: 200, body: [] },
    });
    const { user } = renderApp('/register');

    await user.type(screen.getByLabelText('Name'), 'Ravi Kumar');
    await user.type(screen.getByLabelText('Email'), 'ravi@example.com');
    await user.type(screen.getByLabelText('Password'), 'a-long-password');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
    expect(await screen.findByText('No upcoming events yet.')).toBeInTheDocument();
    expect(backend.requests.map(({ method, path, body }) => ({ method, path, body }))).toEqual([
      {
        method: 'POST',
        path: '/api/auth/register',
        body: { name: 'Ravi Kumar', email: 'ravi@example.com', password: 'a-long-password' },
      },
      {
        method: 'POST',
        path: '/api/auth/login',
        body: { email: 'ravi@example.com', password: 'a-long-password' },
      },
      { method: 'GET', path: '/api/events', body: undefined },
    ]);
  });
});
