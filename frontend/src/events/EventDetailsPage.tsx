import { ArrowLeft, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, messageFor } from '../api/client';
import type { EventDetails } from '../api/types';
import { EventArtwork } from '../artwork';
import { BookingRecoveryNotice } from '../bookings/BookingRecoveryNotice';
import { useBookingRecovery } from '../bookings/recovery';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, linkClass } from '../ui';
import { WaitlistJoin } from '../waitlist/WaitlistJoin';
import { BookingDialog } from './BookingDialog';
import { bookabilityOf, useNowUntilStarts } from './bookability';

type Load =
  | { kind: 'loading' | 'missing' }
  | { kind: 'failed'; message: string }
  | { kind: 'loaded'; event: EventDetails };

export function EventDetailsPage() {
  const { id = '' } = useParams();
  return <EventDetailsContent key={id} id={id} />;
}

function EventDetailsContent({ id }: { id: string }) {
  const { api } = useSession();
  const { pending, checkedThrough, acknowledge } = useBookingRecovery();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [booking, setBooking] = useState<EventDetails | null>(null);
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const bookButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const event = load.kind === 'loaded' ? load.event : null;
  const now = useNowUntilStarts(event ? [event] : []);
  const flaggedAt = pending.get(id);

  const fetchEvent = useCallback(async (background = false) => {
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    if (!background) setLoad({ kind: 'loading' });

    try {
      const result = await api.getEvent(id, { signal });
      if (signal.aborted) return null;
      setLoad({ kind: 'loaded', event: result });
      return result;
    } catch (failure) {
      if (signal.aborted) return null;
      if (failure instanceof ApiError && failure.status === 404) {
        setLoad({ kind: 'missing' });
        return undefined;
      }
      if (!background) setLoad({ kind: 'failed', message: messageFor(failure) });
      return null;
    }
  }, [api, id]);

  useEffect(() => {
    void fetchEvent();
    return () => request.current?.abort();
  }, [fetchEvent]);

  useEffect(() => {
    if (!booking && (load.kind === 'loaded' || load.kind === 'missing')) {
      heading.current?.focus({ preventScroll: true });
    }
  }, [load.kind]);

  useEffect(() => {
    if (booking || !restoreFocus.current) return;
    restoreFocus.current = false;
    const button = bookButton.current;
    (button && !button.disabled ? button : heading.current)?.focus();
  }, [booking, flaggedAt]);

  const availability = event ? bookabilityOf(event, now) : 'started';

  return (
    <section className="mx-auto flex max-w-[980px] flex-col gap-4 pt-5 md:gap-6 md:pt-8">
      <Link to="/events" className={`${linkClass} inline-flex min-h-11 items-center gap-2 self-start`}>
        <ArrowLeft aria-hidden="true" className="size-4" /> Back to events
      </Link>

      {load.kind === 'loading' && (
        <p role="status" className="rounded-2xl border border-dashed border-line bg-paper px-5 py-8 text-center text-ink-600">
          Loading event…
        </p>
      )}
      {load.kind === 'missing' && (
        <div className="rounded-2xl border border-line bg-paper p-6">
          <h1 ref={heading} tabIndex={-1} className="type-display text-[36px] focus:outline-none">Event not found</h1>
          <p className="mt-2 text-ink-600">This event may have been removed. You can find other upcoming events on the Events page.</p>
        </div>
      )}
      {load.kind === 'failed' && (
        <div className="flex flex-col items-start gap-3">
          <h1 className="type-display text-[36px]">Event details</h1>
          <ErrorMessage>Couldn&apos;t load the event. {load.message}</ErrorMessage>
          <Button variant="secondary" onClick={() => void fetchEvent()}>Retry</Button>
        </div>
      )}

      {event && (
        <article aria-labelledby="event-details-heading" className="min-w-0 [overflow-wrap:anywhere]">
          <header className="grid overflow-hidden rounded-2xl border border-line bg-paper md:grid-cols-[1.3fr_1fr]">
            <div className="flex min-w-0 flex-col items-start justify-center gap-3 p-5 md:p-8 lg:p-10">
              <p className="max-w-full rounded-full bg-page px-3 py-1 text-sm font-semibold capitalize">{event.category}</p>
              <h1 id="event-details-heading" ref={heading} tabIndex={-1}
                className="type-display text-[38px] focus:outline-none md:text-[54px]">{event.name}</h1>
            </div>
            <div className="h-36 overflow-hidden sm:h-44 md:h-full md:min-h-48">
              <EventArtwork category={event.category} seed={event.code} muted={availability !== 'open'} />
            </div>
          </header>

          <div className="mt-4 grid items-start gap-4 md:mt-6 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] md:gap-6">
            <section aria-labelledby="when-where" className="min-w-0 rounded-2xl border border-line bg-paper p-5 md:p-6">
              <h2 id="when-where" className="type-title mb-4 text-2xl">When and where</h2>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-sm font-semibold text-ink-600">Starts</dt>
                  <dd><time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time></dd>
                </div>
                {event.endsAt && (
                  <div>
                    <dt className="text-sm font-semibold text-ink-600">Ends</dt>
                    <dd><time dateTime={event.endsAt}>{formatDateTime(event.endsAt)}</time></dd>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-sm font-semibold text-ink-600">Venue</dt>
                  <dd>{event.venue}</dd>
                </div>
              </dl>
              <a href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: event.venue })}`}
                target="_blank" rel="noopener noreferrer" className={`${linkClass} mt-2 inline-flex min-h-11 items-center gap-2`}>
                View venue on map <ExternalLink aria-hidden="true" className="size-4" />
              </a>
            </section>

            <aside aria-labelledby="tickets-heading" className="rounded-2xl border border-line bg-paper md:col-start-2 md:row-span-2 md:row-start-1">
              <div className="flex flex-col gap-2 p-5 md:p-6">
                <h2 id="tickets-heading" className="type-title text-xl">Tickets</h2>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="type-price text-[34px]">{formatPaise(event.ticketPricePaise)}</span>
                  <span className="text-ink-600">per ticket</span>
                </p>
                <p aria-live="polite" className="text-ink-600" id={availability === 'soldOut' ? 'event-book-status' : undefined}>
                  {formatSeatsLeft(event.seatsAvailable)}
                </p>
                {availability === 'started' && <p id="event-book-status" className="font-semibold">This event has started</p>}
                {flaggedAt === undefined ? (
                  <Button ref={bookButton} className="mt-2 min-h-12" disabled={availability !== 'open'}
                    aria-describedby={availability === 'open' ? undefined : 'event-book-status'}
                    onClick={() => { if (bookabilityOf(event, Date.now()) === 'open') setBooking(event); }}>
                    Book
                  </Button>
                ) : (
                  <BookingRecoveryNotice checked={flaggedAt <= checkedThrough} onAcknowledge={() => {
                    restoreFocus.current = true;
                    acknowledge(id);
                  }} />
                )}
                {availability === 'soldOut' && <WaitlistJoin eventId={event.id} onEventChanged={() => void fetchEvent(true)} />}
              </div>
              <div className="ticket-tear" />
              <div className="p-5 md:p-6">
                <h3 className="type-title text-lg">Cancellation</h3>
                <p className="mt-1 text-ink-600">Only the person who booked can cancel, and only before the event starts.</p>
              </div>
            </aside>

            {(event.description || event.accessibilityInfo) && (
              <div className="grid min-w-0 gap-5 rounded-2xl border border-line bg-paper p-5 md:p-6">
                {event.description && (
                  <section aria-labelledby="about-event">
                    <h2 id="about-event" className="type-title text-2xl">About the event</h2>
                    <p className="mt-2 max-w-[65ch] whitespace-pre-line text-ink-600">{event.description}</p>
                  </section>
                )}
                {event.accessibilityInfo && (
                  <section aria-labelledby="event-accessibility">
                    <h2 id="event-accessibility" className="type-title text-2xl">Accessibility</h2>
                    <p className="mt-2 max-w-[65ch] whitespace-pre-line text-ink-600">{event.accessibilityInfo}</p>
                  </section>
                )}
              </div>
            )}
          </div>
        </article>
      )}

      {booking && <BookingDialog event={booking} now={now} refreshEvent={() => fetchEvent(true)} onClose={() => {
        restoreFocus.current = true;
        setBooking(null);
      }} />}
    </section>
  );
}
