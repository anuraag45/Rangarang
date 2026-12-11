import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOST_RESPONSE, deferredReply, fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

const eventDetails = { name: 'Indie Night Live', venue: 'Phoenix Arena, Pune', startsAt: '2030-03-15T14:00:00.000Z' };
const event = { ...eventDetails, id: '12', code: 'EVT-INDIE-01', category: 'concert', ticketPricePaise: 149900, seatsAvailable: 6 };
const booking = {
  id: '31', userId: '7', eventId: event.id, tickets: 1, unitPricePaise: 149900, totalPricePaise: '149900',
  status: 'confirmed', bookedAt: '2030-03-01T09:15:00.000Z',
};
const cancelled = { ...booking, status: 'cancelled', cancelledAt: '2030-03-02T10:00:00.000Z' };
const eventList = { status: 200, body: [event] };
const history = { status: 200, body: [{ ...booking, cancelledAt: null, event: eventDetails }] };
const cancelledHistory = { status: 200, body: [{ ...cancelled, event: eventDetails }] };
const transition = 'data-cancellation-transition';

function mockAudio(resumeGate?: Promise<void>) {
  const pitches: number[] = [];
  function audioParam() {
    const scheduled: number[] = [];
    const schedule = (value: number) => { scheduled.push(value); };
    return {
      value: 0,
      scheduled,
      setValueAtTime: schedule,
      linearRampToValueAtTime: schedule,
      exponentialRampToValueAtTime: schedule,
    };
  }
  const connect = (destination: unknown) => destination;
  const createContext = vi.fn(function () {
    let state = resumeGate ? 'suspended' : 'running';
    return {
      get state() { return state; },
      currentTime: 0, destination: {},
      resume: vi.fn(async () => {
        await resumeGate;
        state = 'running';
      }),
      close: vi.fn().mockResolvedValue(undefined),
      createGain: () => ({ gain: audioParam(), connect, disconnect: vi.fn() }),
      createOscillator() {
        const frequency = audioParam();
        return {
          frequency, connect, stop: vi.fn(), disconnect: vi.fn(),
          start() {
            pitches.push(...(frequency.scheduled.length ? frequency.scheduled : [frequency.value]));
          },
        };
      },
    };
  });
  vi.stubGlobal('AudioContext', createContext);
  return { pitches, createContext };
}

type User = ReturnType<typeof renderApp>['user'];
const soundToggle = () => screen.getByRole('button', { name: 'Sound' });
const findCard = () => screen.findByRole('article', { name: eventDetails.name });

async function submit(user: User, action: 'book' | 'cancel') {
  const [open, confirm] = action === 'book' ? ['Book', 'Confirm booking'] : ['Cancel booking', 'Cancel booking'];
  await user.click(within(await findCard()).getByRole('button', { name: open }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: confirm }));
}

beforeEach(() => {
  localStorage.clear();
  signedInAs({ sub: '7', role: 'user' });
});
afterEach(() => localStorage.clear());

it('reports Sound as off by default, toggles by keyboard, and remembers the choice after remount', async () => {
  const audio = mockAudio();
  fakeBackend({ 'GET /api/events': eventList });
  const { user } = renderApp('/events');
  const toggle = soundToggle();
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(toggle.tabIndex).toBe(0);
  expect(audio.createContext).not.toHaveBeenCalled();
  toggle.focus();
  await user.keyboard('[Space]');
  expect(toggle).toHaveAttribute('aria-pressed', 'true');

  cleanup();
  renderApp('/events');
  expect(soundToggle()).toHaveAttribute('aria-pressed', 'true');
  expect(audio.pitches).toEqual([]);
});

it('shows visual feedback without audio and triggers the transition for its confirmed cancellation', async () => {
  const audio = mockAudio();
  fakeBackend({
    'GET /api/events': eventList,
    'POST /api/events/12/book': { status: 201, body: booking },
    'GET /api/bookings/me': [history, cancelledHistory],
    'POST /api/bookings/31/cancel': { status: 200, body: cancelled },
  });
  const { user } = renderApp('/events');
  await submit(user, 'book');
  expect(await screen.findByText(/Booked 1 ticket for Indie Night Live/)).toBeInTheDocument();
  await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'View My Bookings' }));
  const card = await findCard();
  expect(card).not.toHaveAttribute(transition, 'active');
  await submit(user, 'cancel');
  expect(await screen.findByText(/Booking cancelled\./)).toBeInTheDocument();
  expect(await findCard()).toHaveTextContent('Cancelled');
  expect(audio.pitches).toEqual([]);
  expect(audio.createContext).not.toHaveBeenCalled();
  expect(await findCard()).toHaveAttribute(transition, 'active');
});

it.each(['book', 'cancel'] as const)('plays the matching %s cue once after confirmation and stays silent on refresh', async (action) => {
  const audio = mockAudio();
  const reply = deferredReply();
  const refresh = deferredReply();
  const isBooking = action === 'book';
  const post = isBooking ? '/api/events/12/book' : '/api/bookings/31/cancel';
  const backend = fakeBackend({
    'GET /api/events': [eventList, refresh.promise], 'GET /api/bookings/me': [history, refresh.promise],
    [`POST ${post}`]: reply.promise,
  });
  const { user } = renderApp(isBooking ? '/events' : '/bookings');
  await user.click(soundToggle());
  await submit(user, action);
  expect(backend.requestsTo(post)).toHaveLength(1);
  expect(audio.pitches).toEqual([]);
  if (!isBooking) expect(await findCard()).not.toHaveAttribute(transition, 'active');

  await act(async () => reply.resolve(isBooking ? { status: 201, body: booking } : { status: 200, body: cancelled }));
  const confirmation = isBooking ? /Booked 1 ticket/ : /Booking cancelled\./;
  expect(await screen.findByText(confirmation)).toBeInTheDocument();
  expect(audio.pitches).toHaveLength(2);
  if (isBooking) expect(audio.pitches[1]).toBeGreaterThan(audio.pitches[0]!);
  else expect(audio.pitches[1]).toBeLessThan(audio.pitches[0]!);

  await act(async () => refresh.resolve(isBooking
    ? { status: 200, body: [{ ...event, seatsAvailable: 5 }] }
    : { status: 200, body: [{ ...cancelled, event: { ...eventDetails, venue: 'Updated venue' } }] }));
  expect(await screen.findByText(isBooking ? '5 seats left' : 'Updated venue')).toBeInTheDocument();
  expect(audio.pitches).toHaveLength(2);
});

it('confirms a booking immediately and skips its cue if audio resumes later', async () => {
  let finishResume!: () => void;
  const resumeGate = new Promise<void>((resolve) => { finishResume = resolve; });
  const audio = mockAudio(resumeGate);
  fakeBackend({
    'GET /api/events': eventList,
    'POST /api/events/12/book': { status: 201, body: booking },
  });
  const { user } = renderApp('/events');
  await user.click(soundToggle());
  await submit(user, 'book');

  expect(await screen.findByText(/Booked 1 ticket for Indie Night Live/)).toBeVisible();
  const context = audio.createContext.mock.results[0]!.value;
  expect(context.resume).toHaveBeenCalled();
  expect(context.state).toBe('suspended');
  expect(audio.pitches).toEqual([]);

  await act(async () => finishResume());
  expect(context.state).toBe('running');
  expect(audio.pitches).toEqual([]);
});

it.each([
  {
    action: 'book', result: 'rejected', alert: /not enough seats/i,
    reply: { status: 409, body: { error: { code: 'INSUFFICIENT_SEATS', message: 'Not enough seats' } } },
  },
  { action: 'book', result: 'unknown', reply: LOST_RESPONSE, alert: /may have gone through/i },
  {
    action: 'cancel', result: 'rejected', alert: /already cancelled/i,
    reply: { status: 409, body: { error: { code: 'BOOKING_ALREADY_CANCELLED', message: 'Already cancelled' } } },
  },
  { action: 'cancel', result: 'unknown', reply: LOST_RESPONSE, alert: /may have gone through/i },
] as const)('keeps $action silent on $result outcomes and after refresh', async ({ action, result, reply, alert }) => {
  const audio = mockAudio();
  const isBooking = action === 'book';
  fakeBackend({
    'GET /api/events': eventList,
    'GET /api/bookings/me': isBooking ? history : [history, cancelledHistory],
    [isBooking ? 'POST /api/events/12/book' : 'POST /api/bookings/31/cancel']: reply,
  });
  const { user } = renderApp(isBooking ? '/events' : '/bookings');
  await user.click(soundToggle());
  await submit(user, action);
  expect(await screen.findByRole('alert')).toHaveTextContent(alert);
  expect(audio.pitches).toEqual([]);

  if (isBooking && result === 'rejected') {
    expect(await screen.findByText(/only 6 seats are left now/i)).toBeInTheDocument();
  } else {
    if (result === 'unknown') {
      if (isBooking) await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'View My Bookings' }));
      else await user.click(screen.getByRole('button', { name: 'Refresh bookings' }));
    }
    const card = await findCard();
    await waitFor(() => expect(card).toHaveTextContent(isBooking ? 'Confirmed' : 'Cancelled'));
    expect(card).not.toHaveAttribute(transition, 'active');
  }
  expect(audio.pitches).toEqual([]);
});
