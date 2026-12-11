import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { messageFor } from '../api/client';
import type { BookingHistoryItem } from '../api/types';
import { useNowUntilStarts } from '../events/bookability';
import { formatDateTime, formatPaise } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, buttonClass } from '../ui';
import { CancelBookingDialog, type CancelOutcome } from './CancelBookingDialog';
import { canCancel, ticketsLabel } from './eligibility';

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; bookings: BookingHistoryItem[] }
  | { state: 'failed'; message: string };

interface Notice {
  tone: 'success' | 'error';
  message: string;
  /** Show Refresh bookings, which only reloads history and never resends a cancellation. */
  offerRefresh?: boolean;
  /** The last attempt to reload history failed. */
  refreshFailed?: boolean;
}

const OUTCOME_UNKNOWN =
  "We couldn't confirm the cancellation. It may have gone through. Refresh your bookings to see its current status before trying again.";
const REFRESH_FAILED = "Your bookings couldn't be refreshed.";

type FocusTarget = 'notice' | { bookingId: string };

export function BookingsPage() {
  const { api } = useSession();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [reloads, setReloads] = useState(0);
  /** Only the latest history request may update the page. */
  const latestRequest = useRef(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState<BookingHistoryItem | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const request = ++latestRequest.current;
    setLoad({ state: 'loading' });
    api.listMyBookings({ signal }).then(
      (bookings) => !signal.aborted && request === latestRequest.current && setLoad({ state: 'loaded', bookings }),
      (failure: unknown) =>
        !signal.aborted &&
        request === latestRequest.current &&
        setLoad({ state: 'failed', message: messageFor(failure) }),
    );
    return () => controller.abort();
  }, [api, reloads]);

  /** Re-fetches history while keeping the current list on screen. Resolves to true on success. */
  const refreshHistory = useCallback(async (): Promise<boolean> => {
    const request = ++latestRequest.current;
    try {
      const bookings = await api.listMyBookings();
      if (request === latestRequest.current) setLoad({ state: 'loaded', bookings });
      return true;
    } catch {
      return false;
    }
  }, [api]);

  const bookings = load.state === 'loaded' ? load.bookings : NO_BOOKINGS;
  const now = useNowUntilStarts(bookings.filter((booking) => booking.status === 'confirmed').map((booking) => booking.event));

  // After the dialog closes: to the outcome message, or back to the row's Cancel button,
  // or to the row's heading if that button is gone.
  useEffect(() => {
    if (focusTarget === null || cancelling !== null) return;
    if (focusTarget === 'notice') {
      (noticeRef.current ?? document.getElementById('bookings-heading'))?.focus();
    } else {
      const button = document.querySelector<HTMLButtonElement>(`button[data-cancel-booking="${focusTarget.bookingId}"]`);
      (button ?? document.getElementById(`booking-${focusTarget.bookingId}`))?.focus();
    }
    setFocusTarget(null);
  }, [focusTarget, cancelling, notice]);

  function keepBooking() {
    if (cancelling) setFocusTarget({ bookingId: cancelling.id });
    setCancelling(null);
  }

  async function finishCancelling(outcome: CancelOutcome) {
    const booking = cancelling;
    setCancelling(null);
    setFocusTarget('notice');
    if (!booking) return;

    if (outcome.kind === 'unknown') {
      // Never resend: the first request may have cancelled the booking.
      setNotice({ tone: 'error', message: OUTCOME_UNKNOWN, offerRefresh: true });
      return;
    }

    if (outcome.kind === 'cancelled') {
      // The server confirmed it, so show it at once; a failed refresh can't undo this.
      const { cancelledAt } = outcome.booking;
      setLoad((current) =>
        current.state === 'loaded'
          ? {
              state: 'loaded',
              bookings: current.bookings.map((item) =>
                item.id === booking.id ? { ...item, status: 'cancelled', cancelledAt } : item,
              ),
            }
          : current,
      );
      const confirmed: Notice = {
        tone: 'success',
        message: `Booking cancelled. ${ticketsLabel(booking.tickets)} for ${booking.event.name} went back on sale.`,
      };
      setNotice(confirmed);
      if (!(await refreshHistory())) setNotice({ ...confirmed, offerRefresh: true, refreshFailed: true });
      return;
    }

    // A known refusal: explain it, then show what the server now holds.
    const refused: Notice = { tone: 'error', message: outcome.message };
    setNotice(refused);
    if (!(await refreshHistory())) setNotice({ ...refused, offerRefresh: true, refreshFailed: true });
  }

  async function refreshFromNotice() {
    const current = notice;
    setRefreshing(true);
    const ok = await refreshHistory();
    setRefreshing(false);
    if (!ok) {
      setNotice(current && { ...current, offerRefresh: true, refreshFailed: true });
      return;
    }
    if (current?.tone === 'success') {
      // A confirmed cancellation stays reported.
      setNotice({ tone: 'success', message: current.message });
    } else {
      // An uncertain or refused cancellation is now answered by the refreshed list.
      setNotice(null);
      setFocusTarget('notice');
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <h1 id="bookings-heading" tabIndex={-1} className="text-2xl font-semibold text-slate-900">
        My Bookings
      </h1>

      {notice && (
        <div ref={noticeRef} tabIndex={-1} className="flex flex-col items-start gap-3 focus:outline-none">
          {notice.tone === 'success' ? (
            <p role="status" className="rounded-md border border-green-800 bg-white p-3 text-green-800">
              {notice.message}
              {notice.refreshFailed && ` ${REFRESH_FAILED}`}
            </p>
          ) : (
            <ErrorMessage>
              {notice.message}
              {notice.refreshFailed && ` ${REFRESH_FAILED}`}
            </ErrorMessage>
          )}
          {notice.offerRefresh && (
            <Button variant="secondary" disabled={refreshing} onClick={refreshFromNotice}>
              {refreshing ? 'Refreshing…' : 'Refresh bookings'}
            </Button>
          )}
        </div>
      )}

      {load.state === 'loading' && (
        <p aria-busy="true" className="text-slate-700">
          Loading your bookings…
        </p>
      )}

      {load.state === 'failed' && (
        <div className="flex flex-col items-start gap-3">
          <ErrorMessage>Couldn&apos;t load your bookings. {load.message}</ErrorMessage>
          <Button variant="secondary" onClick={() => setReloads((count) => count + 1)}>
            Retry
          </Button>
        </div>
      )}

      {load.state === 'loaded' && load.bookings.length === 0 && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-slate-700">You have no bookings yet.</p>
          <Link to="/events" className={buttonClass('primary')}>
            Browse events
          </Link>
        </div>
      )}

      {load.state === 'loaded' && load.bookings.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {load.bookings.map((booking) => (
            <li key={booking.id}>
              <BookingCard booking={booking} now={now} onCancel={() => setCancelling(booking)} />
            </li>
          ))}
        </ul>
      )}

      {cancelling && (
        <CancelBookingDialog
          key={cancelling.id}
          booking={cancelling}
          now={now}
          onKeep={keepBooking}
          onOutcome={finishCancelling}
        />
      )}
    </section>
  );
}

const NO_BOOKINGS: BookingHistoryItem[] = [];

function BookingCard({ booking, now, onCancel }: { booking: BookingHistoryItem; now: number; onCancel(): void }) {
  const headingId = `booking-${booking.id}`;
  const confirmed = booking.status === 'confirmed';
  return (
    <article aria-labelledby={headingId} className="flex h-full flex-col gap-3 rounded-md border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={headingId} tabIndex={-1} className="text-lg font-semibold text-slate-900">
          {booking.event.name}
        </h2>
        <p
          className={`rounded-sm border px-2 text-sm font-medium ${
            confirmed ? 'border-green-800 text-green-800' : 'border-slate-400 text-slate-700'
          }`}
        >
          <span className="sr-only">Status: </span>
          {confirmed ? 'Confirmed' : 'Cancelled'}
        </p>
      </div>
      <div className="flex flex-col gap-1 text-slate-700">
        <p className="font-medium text-slate-900 tabular-nums">
          <time dateTime={booking.event.startsAt}>{formatDateTime(booking.event.startsAt)}</time>
        </p>
        <p>{booking.event.venue}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-3">
        <dt className="text-slate-700">Tickets</dt>
        <dd className="text-right tabular-nums">{ticketsLabel(booking.tickets)}</dd>
        <dt className="text-slate-700">Total paid</dt>
        <dd className="text-right font-semibold tabular-nums">{formatPaise(booking.totalPricePaise)}</dd>
      </dl>
      <p className="text-sm text-slate-600 tabular-nums">
        Booked on <time dateTime={booking.bookedAt}>{formatDateTime(booking.bookedAt)}</time>
        {booking.cancelledAt && (
          <>
            {' · '}Cancelled on <time dateTime={booking.cancelledAt}>{formatDateTime(booking.cancelledAt)}</time>
          </>
        )}
      </p>
      {confirmed &&
        (canCancel(booking, now) ? (
          <Button
            variant="secondary"
            data-cancel-booking={booking.id}
            onClick={onCancel}
            className="mt-auto w-full sm:w-auto sm:self-end"
          >
            Cancel booking
          </Button>
        ) : (
          <p className="mt-auto font-medium text-slate-900">Event started; can&apos;t be cancelled</p>
        ))}
    </article>
  );
}
