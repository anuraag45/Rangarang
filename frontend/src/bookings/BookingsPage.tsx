import { Clock, MapPin } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { messageFor } from '../api/client';
import type { BookingHistoryItem } from '../api/types';
import { useNowUntilStarts } from '../events/bookability';
import { EventArtwork } from '../artwork';
import { formatDateTime, formatPaise } from '../format';
import { useSound } from '../layout/sound';
import { useSession } from '../session/session';
import { Button, DateStub, ErrorMessage, StatusMessage, buttonClass } from '../ui';
import { CancelBookingDialog, type CancelOutcome } from './CancelBookingDialog';
import { canCancel, ticketsLabel } from './eligibility';
import { useBookingRecovery } from './recovery';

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
  const { beginHistoryLoad } = useBookingRecovery();
  const sound = useSound();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [reloads, setReloads] = useState(0);
  /** Only the latest history request may update the page. */
  const latestRequest = useRef(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState<BookingHistoryItem | null>(null);
  const [transitionId, setTransitionId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (transitionId === null) return;
    // Clear the trigger even when reduced motion prevents an animation end event.
    const timer = window.setTimeout(() => setTransitionId(null), 250);
    return () => window.clearTimeout(timer);
  }, [transitionId]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const request = ++latestRequest.current;
    const markLoaded = beginHistoryLoad();
    setLoad({ state: 'loading' });
    api.listMyBookings({ signal }).then(
      (bookings) => {
        if (signal.aborted || request !== latestRequest.current) return;
        setLoad({ state: 'loaded', bookings });
        markLoaded();
      },
      (failure: unknown) =>
        !signal.aborted &&
        request === latestRequest.current &&
        setLoad({ state: 'failed', message: messageFor(failure) }),
    );
    return () => {
      controller.abort();
      ++latestRequest.current;
    };
  }, [api, beginHistoryLoad, reloads]);

  /** Re-fetches history while keeping the current list on screen. Resolves to true on success. */
  const refreshHistory = useCallback(async (): Promise<boolean> => {
    const request = ++latestRequest.current;
    const markLoaded = beginHistoryLoad();
    try {
      const bookings = await api.listMyBookings();
      if (request === latestRequest.current) {
        setLoad({ state: 'loaded', bookings });
        markLoaded();
      }
      return true;
    } catch {
      return false;
    }
  }, [api, beginHistoryLoad]);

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
      setTransitionId(booking.id);
      void sound.play('cancellation');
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
    <section className="flex flex-col gap-5 pt-6 md:pt-10">
      <h1 id="bookings-heading" tabIndex={-1} className="type-display text-[38px] focus:outline-none md:text-[56px]">
        My Bookings
      </h1>

      {notice && (
        <div ref={noticeRef} tabIndex={-1} className="flex flex-col items-start gap-3 focus:outline-none">
          {notice.tone === 'success' ? (
            <StatusMessage tone="success">
              {notice.message}
              {notice.refreshFailed && ` ${REFRESH_FAILED}`}
            </StatusMessage>
          ) : (
            <ErrorMessage tone={notice.message === OUTCOME_UNKNOWN ? 'unknown' : 'error'}>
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
        <p aria-busy="true" className="rounded-2xl border border-dashed border-line bg-paper px-5 py-8 text-center text-ink-600">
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
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-paper px-5 py-8 text-center">
          <p className="text-ink-600">You have no bookings yet.</p>
          <Link to="/events" className={buttonClass('primary')}>
            Browse events
          </Link>
        </div>
      )}

      {/* The order the API returns: no regrouping, so a booking never moves when its state changes. */}
      {load.state === 'loaded' && load.bookings.length > 0 && (
        <ul className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {load.bookings.map((booking) => (
            <li key={booking.id}>
              <BookingCard booking={booking} now={now} transitioning={booking.id === transitionId} onCancel={() => setCancelling(booking)} />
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

/**
 * Booking history uses the brand's window pattern. The separate ticket view loads the live QR status.
 */
function BookingCard({ booking, now, transitioning, onCancel }: {
  booking: BookingHistoryItem; now: number; transitioning: boolean; onCancel(): void;
}) {
  const headingId = `booking-${booking.id}`;
  const confirmed = booking.status === 'confirmed';
  const started = Date.parse(booking.event.startsAt) <= now;
  return (
    <article
      aria-labelledby={headingId}
      data-cancellation-transition={transitioning ? 'active' : undefined}
      className={`grid h-full grid-cols-1 rounded-2xl border sm:grid-cols-[112px_auto_minmax(0,1fr)] ${
        confirmed ? 'border-line bg-paper' : 'border-dashed border-ink-400 bg-[repeating-linear-gradient(-45deg,transparent_0_10px,rgb(140_137_166/0.1)_10px_20px)] bg-paper'
      }`}
    >
      <div className="relative flex min-h-[86px] items-center overflow-hidden rounded-t-[15px] pl-4 sm:justify-center sm:rounded-l-[15px] sm:rounded-tr-none sm:pl-0">
        <div className={`absolute inset-0 ${confirmed ? '' : 'opacity-55'}`}>
          <EventArtwork category="other" seed={booking.eventId} palette={0} muted={!confirmed || started} />
        </div>
        <DateStub iso={booking.event.startsAt} withTime className="relative shadow-[0_0_0_1px_var(--color-line)]" />
      </div>
      <div className="ticket-tear sm:hidden" />
      <div className="ticket-tear-v hidden sm:block" />
      <div className="flex min-w-0 flex-col gap-2 p-4 sm:px-5 sm:py-[18px]">
        <div className="flex items-start justify-between gap-3">
          <h2 id={headingId} tabIndex={-1} className="type-title text-[22px] focus:outline-none">
            {booking.event.name}
          </h2>
          <p
            className={`shrink-0 rounded-full px-2.5 py-1 text-sm font-semibold ${
              confirmed ? 'bg-leaf-50 text-leaf-700' : 'bg-ink-100 text-ink-600'
            }`}
          >
            <span className="sr-only">Status: </span>
            {confirmed ? 'Confirmed' : 'Cancelled'}
          </p>
        </div>
        <p className="flex gap-2 font-semibold tabular-nums">
          <Clock aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
          <time dateTime={booking.event.startsAt}>{formatDateTime(booking.event.startsAt)}</time>
        </p>
        <p className="flex gap-2 text-ink-600">
          <MapPin aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{booking.event.venue}</span>
        </p>
        <dl className="mt-1 grid grid-cols-[auto_auto_1fr] gap-x-6 gap-y-0.5 border-t border-line pt-2.5 tabular-nums">
          <dt className="row-start-1 text-sm text-ink-600">Tickets</dt>
          <dd className="row-start-2 text-[19px] font-bold">{ticketsLabel(booking.tickets)}</dd>
          <dt className="row-start-1 text-sm text-ink-600">Total paid</dt>
          <dd className="row-start-2 text-[19px] font-bold">{formatPaise(booking.totalPricePaise)}</dd>
        </dl>
        <p className="text-sm text-ink-600 tabular-nums">
          Booked on <time dateTime={booking.bookedAt}>{formatDateTime(booking.bookedAt)}</time>
        </p>
        {booking.cancelledAt && (
          <p className="text-sm text-ink-600 tabular-nums">
            Cancelled on <time dateTime={booking.cancelledAt}>{formatDateTime(booking.cancelledAt)}</time>
          </p>
        )}
        {confirmed && started && (
          <p className="flex items-center gap-2 font-semibold text-ink-600">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            Event started; can&apos;t be cancelled
          </p>
        )}
        <div className="mt-auto flex flex-wrap justify-end gap-2 pt-1">
          <Link className={`${buttonClass('secondary')} max-sm:flex-1`} to={`/bookings/${encodeURIComponent(booking.id)}/ticket`}>
            View ticket
          </Link>
          {canCancel(booking, now) && (
            <Button
              variant="dangerQuiet"
              data-cancel-booking={booking.id}
              onClick={onCancel}
              className="max-sm:flex-1"
            >
              Cancel booking
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
