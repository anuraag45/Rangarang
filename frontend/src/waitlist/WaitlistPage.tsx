import { Armchair, MapPin, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { messageFor } from '../api/client';
import type { WaitlistEntry } from '../api/types';
import { EventArtwork } from '../artwork';
import { bookabilityOf, useNowUntilStarts } from '../events/bookability';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, DateStub, ErrorMessage, StatusMessage, buttonClass } from '../ui';

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; entries: WaitlistEntry[] }
  | { state: 'failed'; message: string };

export function WaitlistPage() {
  const { api } = useSession();
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const removing = useRef(false);
  const statusPanel = useRef<HTMLDivElement>(null);
  const entries = load.state === 'loaded' ? load.entries : [];
  const now = useNowUntilStarts(entries);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.listWaitlist({ signal }).then(
      (results) => { if (!signal.aborted) setLoad({ state: 'loaded', entries: results }); },
      (failure: unknown) => { if (!signal.aborted) setLoad({ state: 'failed', message: messageFor(failure) }); },
    );
    return () => controller.abort();
  }, [api, refresh]);

  useEffect(() => {
    if (notice?.ok) statusPanel.current?.focus();
  }, [notice]);

  async function leave(eventId: string) {
    if (removing.current) return;
    removing.current = true;
    setLeaving(eventId);
    setNotice(null);
    try {
      await api.leaveWaitlist(eventId);
      setLoad((current) => current.state === 'loaded'
        ? { state: 'loaded', entries: current.entries.filter((event) => event.id !== eventId) }
        : current);
      setNotice({ ok: true, message: 'Removed from your waitlist.' });
    } catch (failure) {
      setNotice({ ok: false, message: messageFor(failure) });
    } finally {
      removing.current = false;
      setLeaving(null);
    }
  }

  return (
    <section className="mx-auto flex max-w-[960px] flex-col gap-4 pt-6 md:gap-6 md:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-2">
          <h1 className="type-display text-[38px] md:text-[54px]">My Waitlist</h1>
          <p className="text-ink-600">Check the latest seat availability. Joining the waitlist does not guarantee tickets.</p>
        </div>
        <Button variant="secondary" disabled={load.state === 'loading' || leaving !== null} onClick={() => {
          setNotice(null);
          setLoad({ state: 'loading' });
          setRefresh((current) => current + 1);
        }}><RefreshCw aria-hidden="true" className="size-4" /> Refresh availability</Button>
      </div>

      {notice && (
        <div ref={statusPanel} tabIndex={-1} className="focus:outline-none">
          {notice.ok ? <StatusMessage tone="success">{notice.message}</StatusMessage> : <ErrorMessage>{notice.message}</ErrorMessage>}
        </div>
      )}
      {load.state === 'loading' && <p role="status" className="rounded-2xl border border-dashed border-line bg-paper p-6 text-center">Loading your waitlist…</p>}
      {load.state === 'failed' && <ErrorMessage>Couldn&apos;t load your waitlist. {load.message}</ErrorMessage>}
      {load.state === 'loaded' && entries.length === 0 && (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line bg-paper p-6 text-center">
          <p className="text-ink-600">Your waitlist is empty.</p>
          <Link to="/events" className={buttonClass('primary')}>Browse events</Link>
        </div>
      )}
      {entries.length > 0 && (
        <ul className="grid gap-4">
          {entries.map((event) => (
            <li key={event.id}><WaitlistCard event={event} now={now} leaving={leaving} onLeave={() => void leave(event.id)} /></li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WaitlistCard({ event, now, leaving, onLeave }: {
  event: WaitlistEntry;
  now: number;
  leaving: string | null;
  onLeave(): void;
}) {
  const status = bookabilityOf(event, now);
  const heading = `waitlisted-event-${event.id}`;
  return (
    <article aria-labelledby={heading} className="grid min-w-0 overflow-hidden rounded-2xl border border-line bg-paper sm:grid-cols-[138px_minmax(0,1fr)]">
      <div className="relative h-24 overflow-hidden sm:h-full">
        <EventArtwork category={event.category} seed={event.code} muted={status === 'started'} />
        <DateStub iso={event.startsAt} className="absolute top-2.5 left-2.5" />
      </div>
      <div className="grid min-w-0 gap-2 p-4 [overflow-wrap:anywhere] md:p-5">
        <h2 id={heading} className="type-title text-[25px]">{event.name}</h2>
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-ink-600">
          <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
          <span className="flex items-center gap-1.5"><MapPin aria-hidden="true" className="size-4 shrink-0" />{event.venue}</span>
        </p>
        <div className="flex flex-wrap justify-between gap-3 border-t border-dashed border-line pt-3">
          <div className="flex flex-col gap-1">
            <p className="flex items-center gap-1.5 font-semibold"><Armchair aria-hidden="true" className="size-4" />
              {status === 'started' ? 'Event started' : formatSeatsLeft(event.seatsAvailable)}
            </p>
            <p className="text-sm text-ink-600">{formatPaise(event.ticketPricePaise)} per ticket</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            <Link className={`${buttonClass(status === 'open' ? 'primary' : 'secondary')} max-sm:flex-1`}
              to={`/events/${encodeURIComponent(event.id)}`}>
              {status === 'open' ? 'Book tickets' : 'View event'}
            </Link>
            <Button variant="secondary" className="max-sm:flex-1" disabled={leaving !== null} onClick={onLeave}>
              {leaving === event.id ? 'Leaving…' : 'Leave waitlist'}
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
