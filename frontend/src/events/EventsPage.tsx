import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { messageFor } from '../api/client';
import type { EventSummary } from '../api/types';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage } from '../ui';
import { BookingDialog } from './BookingDialog';
import { bookabilityOf, useNowUntilStarts } from './bookability';
import { EventFilters, filterInputId } from './EventFilters';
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

export function EventsPage() {
  const { api } = useSession();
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
  if (draftFor !== urlKey) {
    setDraftFor(urlKey);
    setDraft(applied);
    setErrors(urlErrors);
  }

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

  function apply() {
    const { errors: draftErrors } = toSearchQuery(draft);
    setErrors(draftErrors);
    if (hasErrors(draftErrors)) {
      const first = FILTER_FIELDS.find((field) => draftErrors[field]);
      if (first) document.getElementById(filterInputId(first))?.focus();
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

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 id="events-heading" tabIndex={-1} className="text-2xl font-semibold text-slate-900">
          Upcoming events
        </h1>
        {load.state === 'loaded' && load.events.length > 0 && (
          <p role="status" className="text-slate-700">
            {countLabel(load.events.length, filtered)}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-start">
        <EventFilters values={draft} errors={errors} onChange={change} onApply={apply} onClear={clear} />

        <div className="flex min-w-0 flex-col gap-4">
          {load.state === 'loading' && (
            <p aria-busy="true" className="text-slate-700">
              Loading events…
            </p>
          )}

          {load.state === 'invalid' && (
            <p className="text-slate-700">Fix the highlighted filters to see events.</p>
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
            <p className="text-slate-700">No upcoming events yet.</p>
          )}

          {load.state === 'loaded' && load.events.length === 0 && filtered && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-slate-700">No events match these filters.</p>
              <Button variant="secondary" onClick={clear}>
                Clear filters
              </Button>
            </div>
          )}

          {load.state === 'loaded' && load.events.length > 0 && (
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {load.events.map((event) => (
                <li key={event.id}>
                  <EventCard event={event} now={now} onBook={() => setBooking(event)} />
                </li>
              ))}
            </ul>
          )}
        </div>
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

function EventCard({ event, now, onBook }: { event: EventSummary; now: number; onBook(): void }) {
  const soldOut = event.seatsAvailable === 0;
  const bookability = bookabilityOf(event, now);
  const reasonId = `event-${event.id}-reason`;
  return (
    <article aria-labelledby={`event-${event.id}`} className="flex h-full flex-col gap-3 rounded-md border border-slate-200 bg-white p-4">
      <h2 id={`event-${event.id}`} tabIndex={-1} className="text-lg font-semibold text-slate-900">
        {event.name}
      </h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-700">
        <dt className="sr-only">Date and time</dt>
        <dd className="col-span-2 font-medium text-slate-900 tabular-nums">
          <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
        </dd>
        <dt className="sr-only">Venue</dt>
        <dd className="col-span-2">{event.venue}</dd>
        <dt className="sr-only">Category</dt>
        <dd className="col-span-2 capitalize">{event.category}</dd>
      </dl>
      <div className="mt-auto flex flex-wrap items-baseline justify-between gap-2 border-t border-slate-200 pt-3">
        <p className="text-lg font-semibold text-slate-900 tabular-nums">
          <span className="sr-only">Price per ticket: </span>
          {formatPaise(event.ticketPricePaise)}
        </p>
        <p
          id={bookability === 'soldOut' ? reasonId : undefined}
          className={`tabular-nums ${soldOut ? 'font-semibold text-slate-900' : 'text-slate-700'}`}
        >
          {formatSeatsLeft(event.seatsAvailable)}
        </p>
      </div>
      {bookability === 'started' && (
        <p id={reasonId} className="font-medium text-slate-900">
          This event has started
        </p>
      )}
      <Button
        data-book-event={event.id}
        disabled={bookability !== 'open'}
        aria-describedby={bookability === 'open' ? undefined : reasonId}
        onClick={onBook}
        className="w-full sm:w-auto sm:self-end"
      >
        Book
      </Button>
    </article>
  );
}
