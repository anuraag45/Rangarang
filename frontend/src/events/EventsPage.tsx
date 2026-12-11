import { useCallback, useEffect, useState } from 'react';
import { messageFor } from '../api/client';
import type { EventSummary } from '../api/types';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage } from '../ui';

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; events: EventSummary[] }
  | { state: 'failed'; message: string };

export function EventsPage() {
  const { api } = useSession();
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  const fetchEvents = useCallback(() => {
    let current = true;
    setLoad({ state: 'loading' });
    api.listEvents().then(
      (events) => current && setLoad({ state: 'loaded', events }),
      (failure: unknown) => current && setLoad({ state: 'failed', message: messageFor(failure) }),
    );
    return () => {
      current = false;
    };
  }, [api]);

  useEffect(fetchEvents, [fetchEvents]);

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold text-slate-900">Upcoming events</h1>
        {load.state === 'loaded' && load.events.length > 0 && (
          <p role="status" className="text-slate-700">
            {load.events.length === 1 ? '1 upcoming event' : `${load.events.length} upcoming events`}
          </p>
        )}
      </div>

      {load.state === 'loading' && (
        <p aria-busy="true" className="text-slate-700">
          Loading events…
        </p>
      )}

      {load.state === 'failed' && (
        <div className="flex flex-col items-start gap-3">
          <ErrorMessage>Couldn&apos;t load events. {load.message}</ErrorMessage>
          <Button variant="secondary" onClick={fetchEvents}>
            Retry
          </Button>
        </div>
      )}

      {load.state === 'loaded' && load.events.length === 0 && (
        <p className="text-slate-700">No upcoming events yet.</p>
      )}

      {load.state === 'loaded' && load.events.length > 0 && (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {load.events.map((event) => (
            <li key={event.id}>
              <EventCard event={event} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EventCard({ event }: { event: EventSummary }) {
  const soldOut = event.seatsAvailable === 0;
  return (
    <article aria-labelledby={`event-${event.id}`} className="flex h-full flex-col gap-3 rounded-md border border-slate-200 bg-white p-4">
      <h2 id={`event-${event.id}`} className="text-lg font-semibold text-slate-900">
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
        <p className={`tabular-nums ${soldOut ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
          {formatSeatsLeft(event.seatsAvailable)}
        </p>
      </div>
    </article>
  );
}
