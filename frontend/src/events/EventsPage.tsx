import { Armchair, Clock, MapPin, Music, Presentation, Mic, Drama, Shapes, Trophy, type LucideIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { messageFor } from '../api/client';
import type { EventSummary } from '../api/types';
import { EventArtwork, artworkKind, type ArtworkKind } from '../artwork';
import { useBookingRecovery } from '../bookings/recovery';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, DateStub, ErrorMessage, linkClass } from '../ui';
import { BookingDialog } from './BookingDialog';
import { bookabilityOf, useNowUntilStarts } from './bookability';
import { ADVANCED_FILTERS, EventFilters, filterInputId } from './EventFilters';
import {
  FILTER_FIELDS,
  NO_FILTERS,
  filtersFromUrl,
  hasErrors,
  isFiltered,
  toSearchQuery,
  urlFromFilters,
  type FilterErrors,
  type FilterField,
} from './filters';

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; events: EventSummary[] }
  | { state: 'failed'; message: string }
  /** The URL holds filters that can't be sent, e.g. a hand-edited invalid date. */
  | { state: 'invalid' };

const hasAdvancedError = (errors: FilterErrors) => ADVANCED_FILTERS.some((field) => errors[field]);

export function EventsPage() {
  const { api } = useSession();
  const { pending, checkedThrough, acknowledge } = useBookingRecovery();
  const [searchParams, setSearchParams] = useSearchParams();

  // The URL is the applied search. Direct links, reloads and Back/Forward all start here.
  const urlKey = searchParams.toString();
  const applied = useMemo(() => filtersFromUrl(new URLSearchParams(urlKey)), [urlKey]);
  const { query, errors: urlErrors } = useMemo(() => toSearchQuery(applied), [applied]);
  const urlValid = !hasErrors(urlErrors);
  const filtered = isFiltered(query);

  // The form shows the applied filters until the user edits it; a new URL resets it.
  const [draft, setDraft] = useState(applied);
  const [errors, setErrors] = useState<FilterErrors>(urlErrors);
  const [draftFor, setDraftFor] = useState(urlKey);
  // On narrow screens the advanced filters start closed, unless the URL holds one that needs fixing.
  const [filtersOpen, setFiltersOpen] = useState(() => hasAdvancedError(urlErrors));
  if (draftFor !== urlKey) {
    setDraftFor(urlKey);
    setDraft(applied);
    setErrors(urlErrors);
    if (hasAdvancedError(urlErrors)) setFiltersOpen(true);
  }
  /** A field to focus after the next render, once the panel holding it is open. */
  const [focusFilter, setFocusFilter] = useState<FilterField | null>(null);
  useEffect(() => {
    if (focusFilter === null) return;
    document.getElementById(filterInputId(focusFilter))?.focus();
    setFocusFilter(null);
  }, [focusFilter]);

  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [reloads, setReloads] = useState(0);
  /** Only the latest list request may update the page. */
  const latestRequest = useRef(0);

  const fetchActiveList = useCallback(
    (signal?: AbortSignal) => (filtered ? api.searchEvents(query, { signal }) : api.listEvents({ signal })),
    [api, query, filtered],
  );

  useEffect(() => {
    if (!urlValid) {
      setLoad({ state: 'invalid' });
      return;
    }
    // Cancelling the previous request when the query changes means an older
    // response, or its error, can never replace newer results.
    const controller = new AbortController();
    const { signal } = controller;
    const request = ++latestRequest.current;
    setLoad({ state: 'loading' });
    fetchActiveList(signal).then(
      (events) => !signal.aborted && request === latestRequest.current && setLoad({ state: 'loaded', events }),
      (failure: unknown) =>
        !signal.aborted &&
        request === latestRequest.current &&
        setLoad({ state: 'failed', message: messageFor(failure) }),
    );
    return () => controller.abort();
  }, [fetchActiveList, urlValid, reloads]);

  /**
   * Re-fetches the active list (same URL and filters) without a loading state, so the
   * cards stay visible. Resolves to the fresh events, or null if the request failed.
   */
  const refreshList = useCallback(async (): Promise<EventSummary[] | null> => {
    if (!urlValid) return null;
    const request = ++latestRequest.current;
    try {
      const events = await fetchActiveList();
      if (request === latestRequest.current) setLoad({ state: 'loaded', events });
      return events;
    } catch {
      return null;
    }
  }, [fetchActiveList, urlValid]);

  const events = load.state === 'loaded' ? load.events : NO_EVENTS;
  const now = useNowUntilStarts(events);

  const [booking, setBooking] = useState<EventSummary | null>(null);
  const [returnFocusTo, setReturnFocusTo] = useState<string | null>(null);

  // After the dialog closes: back to its Book button, or to the card or page heading
  // if that button is now disabled or gone.
  useEffect(() => {
    if (returnFocusTo === null || booking !== null) return;
    const button = document.querySelector<HTMLButtonElement>(`button[data-book-event="${returnFocusTo}"]`);
    if (button && !button.disabled) button.focus();
    else (document.getElementById(`event-${returnFocusTo}`) ?? document.getElementById('events-heading'))?.focus();
    setReturnFocusTo(null);
  }, [returnFocusTo, booking, load]);

  function closeBooking() {
    if (booking) setReturnFocusTo(booking.id);
    setBooking(null);
  }

  const acknowledgeBooking = useCallback((eventId: string) => {
    acknowledge(eventId);
    setReturnFocusTo(eventId);
  }, [acknowledge]);

  function apply() {
    const { errors: draftErrors } = toSearchQuery(draft);
    setErrors(draftErrors);
    if (hasErrors(draftErrors)) {
      const first = FILTER_FIELDS.find((field) => draftErrors[field]);
      if (first) {
        // A collapsed panel is hidden, and hidden fields can't take focus: open it first.
        if (ADVANCED_FILTERS.includes(first)) setFiltersOpen(true);
        setFocusFilter(first);
      }
      return;
    }
    const next = urlFromFilters(draft);
    if (next.toString() === urlKey) {
      setReloads((count) => count + 1);
    } else {
      setSearchParams(next);
    }
  }

  function clear() {
    setDraft(NO_FILTERS);
    setErrors({});
    if (urlKey) setSearchParams(new URLSearchParams());
  }

  const change = (field: FilterField, value: string) => setDraft((current) => ({ ...current, [field]: value }));
  const appliedAdvanced = ADVANCED_FILTERS.filter((field) => applied[field].trim() !== '').length;

  return (
    <section className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-3.5 pb-3 md:pt-7 md:pb-[18px]">
        <h1
          id="events-heading"
          tabIndex={-1}
          className="type-display text-[34px] focus:outline-none min-[360px]:text-[38px] md:text-[52px] xl:text-[56px]"
        >
          Upcoming events
        </h1>
        {load.state === 'loaded' && load.events.length > 0 && (
          <p role="status" className="text-[15px] font-medium text-ink-600 tabular-nums md:text-base">
            {countLabel(load.events.length, filtered)}
          </p>
        )}
      </div>

      <EventFilters
        values={draft}
        errors={errors}
        expanded={filtersOpen}
        appliedAdvanced={appliedAdvanced}
        onToggle={() => setFiltersOpen((open) => !open)}
        onChange={change}
        onApply={apply}
        onClear={clear}
      />

      <div className="mt-3.5 flex min-w-0 flex-col gap-4 md:mt-5">
        {load.state === 'loading' && (
          <p aria-busy="true" className="rounded-2xl border border-dashed border-line bg-paper px-5 py-8 text-center text-ink-600">
            Loading events…
          </p>
        )}

        {load.state === 'invalid' && (
          <p className="rounded-2xl border border-line bg-paper px-5 py-6 text-ink-600">Fix the highlighted filters to see events.</p>
        )}

        {load.state === 'failed' && (
          <div className="flex flex-col items-start gap-3">
            <ErrorMessage>Couldn&apos;t load events. {load.message}</ErrorMessage>
            <Button variant="secondary" onClick={() => setReloads((count) => count + 1)}>
              Retry
            </Button>
          </div>
        )}

        {load.state === 'loaded' && load.events.length === 0 && !filtered && (
          <p className="rounded-2xl border border-line bg-paper px-5 py-8 text-center text-ink-600">No upcoming events yet.</p>
        )}

        {load.state === 'loaded' && load.events.length === 0 && filtered && (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-paper px-5 py-8 text-center">
            <p className="text-ink-600">No events match these filters.</p>
            <Button variant="secondary" onClick={clear}>
              Clear filters
            </Button>
          </div>
        )}

        {load.state === 'loaded' && load.events.length > 0 && (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-6 md:gap-y-5 lg:grid-cols-3">
            {load.events.map((event) => {
              const flaggedAt = pending.get(event.id);
              const recovery = flaggedAt === undefined ? undefined : flaggedAt <= checkedThrough ? 'checked' : 'pending';
              return (
                <li key={event.id}>
                  <EventCard
                    event={event}
                    now={now}
                    onBook={setBooking}
                    onAcknowledge={acknowledgeBooking}
                    recovery={recovery}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {booking && (
        <BookingDialog key={booking.id} event={booking} now={now} refreshList={refreshList} onClose={closeBooking} />
      )}
    </section>
  );
}

const NO_EVENTS: EventSummary[] = [];

function countLabel(count: number, filtered: boolean): string {
  const noun = filtered ? 'matching event' : 'upcoming event';
  return count === 1 ? `1 ${noun}` : `${count} ${noun}s`;
}

export const CATEGORY_ICONS: Record<ArtworkKind, LucideIcon> = {
  concert: Music,
  sports: Trophy,
  theatre: Drama,
  conference: Presentation,
  comedy: Mic,
  other: Shapes,
};

/**
 * Memoised: the page re-renders on every keystroke in the filter form, and a card only
 * changes when its event, the clock, or the (stable) book handler does.
 */
const EventCard = memo(function EventCard({
  event,
  now,
  onBook,
  onAcknowledge,
  recovery,
}: {
  event: EventSummary;
  now: number;
  onBook(event: EventSummary): void;
  onAcknowledge(eventId: string): void;
  recovery: 'pending' | 'checked' | undefined;
}) {
  const soldOut = event.seatsAvailable === 0;
  const bookability = bookabilityOf(event, now);
  const reasonId = `event-${event.id}-reason`;
  const CategoryIcon = CATEGORY_ICONS[artworkKind(event.category)];
  return (
    <article aria-labelledby={`event-${event.id}`} className="flex h-full flex-col rounded-2xl border border-line bg-paper">
      <div className="relative aspect-[12/5] overflow-hidden rounded-t-[15px] md:aspect-[2/1]">
        <EventArtwork category={event.category} seed={event.code} muted={bookability !== 'open'} />
        <DateStub iso={event.startsAt} className="absolute top-3 left-3" />
        {bookability !== 'open' && (
          <span aria-hidden="true" className="absolute top-3 right-3 rounded-full bg-ink-900 px-3 py-1 text-sm font-bold text-paper">
            {bookability === 'soldOut' ? 'Sold out' : 'Started'}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col items-start gap-1.5 px-4 pt-3 pb-3 md:px-5 md:pt-3.5">
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-page px-2.5 py-1 text-sm font-semibold capitalize">
          <CategoryIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 break-words">
            <span className="sr-only">Category: </span>
            {event.category}
          </span>
        </span>
        <h2 id={`event-${event.id}`} tabIndex={-1} className="type-title my-0.5 text-[23px] focus:outline-none">
          {event.name}
        </h2>
        <p className="flex gap-2 font-semibold tabular-nums">
          <Clock aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
          <span className="sr-only">Date and time: </span>
          <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
        </p>
        <p className="flex min-w-0 gap-2 text-ink-600">
          <MapPin aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
          <span className="sr-only">Venue: </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{event.venue}</span>
        </p>
      </div>
      <div className="ticket-tear" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-3.5 md:px-5 md:pb-4">
        <div className="min-w-0 flex-auto">
          <p className="type-price text-[28px] [overflow-wrap:anywhere]">
            <span className="sr-only">Price per ticket: </span>
            {formatPaise(event.ticketPricePaise)}
            <span className="ml-1 text-sm font-medium whitespace-nowrap text-ink-600 [font-stretch:100%]">per ticket</span>
          </p>
          <p
            id={bookability === 'soldOut' ? reasonId : undefined}
            className={`mt-1.5 flex items-center gap-1.5 text-sm tabular-nums [overflow-wrap:anywhere] ${soldOut ? 'font-bold text-ink-900' : 'font-medium text-ink-600'}`}
          >
            <Armchair aria-hidden="true" className="size-4 shrink-0" />
            {formatSeatsLeft(event.seatsAvailable)}
          </p>
          {bookability === 'started' && (
            <p id={reasonId} className="mt-1 text-sm font-semibold text-ink-900">
              This event has started
            </p>
          )}
        </div>
        {!recovery && (
          <Button
            data-book-event={event.id}
            disabled={bookability !== 'open'}
            aria-describedby={bookability === 'open' ? undefined : reasonId}
            onClick={() => onBook(event)}
            className="ml-auto min-h-12 min-w-[104px] text-[17px] max-[359px]:w-full"
          >
            Book
          </Button>
        )}
      </div>
      {recovery && (
        <div className="flex flex-col items-start gap-2 px-4 pb-4">
          <p className="text-haldi-800">Your booking may have gone through. Check My Bookings before booking again.</p>
          <Link to="/bookings" className={linkClass}>View My Bookings</Link>
          {recovery === 'checked' && (
            <Button type="button" variant="secondary" onClick={() => onAcknowledge(event.id)}>I checked My Bookings</Button>
          )}
        </div>
      )}
    </article>
  );
});
