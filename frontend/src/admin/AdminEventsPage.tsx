import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { messageFor } from '../api/client';
import type { EventSummary } from '../api/types';
import { EventArtwork } from '../artwork';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, StatusMessage, buttonClass } from '../ui';
import { AddSeatsDialog, DeleteEventDialog } from './AdminDialogs';
import type { AdminNoticeState } from './EventFormPages';

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; events: EventSummary[] }
  | { state: 'failed'; message: string };

type OpenDialog = { kind: 'addSeats' | 'delete'; event: EventSummary };
/** Where focus goes once a dialog closes. */
type FocusTarget = 'notice' | { eventId: string; action: 'addSeats' | 'delete' };

/**
 * The list's columns from xl: thumbnail, event and code, date, venue and category, price,
 * seats, actions. Every row lays its cells on these shared tracks (CSS subgrid), so the
 * columns line up without a table; below xl the same rows become cards.
 */
const COLUMNS = 'xl:grid-cols-[3.5rem_minmax(11rem,2fr)_minmax(9rem,1fr)_minmax(9.5rem,1.4fr)_6.5rem_7rem_auto]';

export function AdminEventsPage() {
  const { api } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const arrivedWith = (location.state as AdminNoticeState | null)?.notice;
  const [notice, setNotice] = useState<string | null>(arrivedWith ?? null);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [reloads, setReloads] = useState(0);
  const latestRequest = useRef(0);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  // Show a message from the create or edit page once, not again after a reload.
  useEffect(() => {
    if (arrivedWith) navigate(location.pathname, { replace: true, state: null });
  }, [arrivedWith, location.pathname, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const request = ++latestRequest.current;
    setLoad({ state: 'loading' });
    api.listEvents({ signal }).then(
      (events) => !signal.aborted && request === latestRequest.current && setLoad({ state: 'loaded', events }),
      (failure: unknown) =>
        !signal.aborted && request === latestRequest.current && setLoad({ state: 'failed', message: messageFor(failure) }),
    );
    return () => controller.abort();
  }, [api, reloads]);

  /** Re-fetches without hiding the list; the local update already shows the change. */
  const refreshList = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const events = await api.listEvents();
      if (request === latestRequest.current) setLoad({ state: 'loaded', events });
    } catch {
      // The list keeps the confirmed change; Retry is not needed for a background refresh.
    }
  }, [api]);

  useEffect(() => {
    if (focusTarget === null || dialog !== null) return;
    if (focusTarget === 'notice') {
      (noticeRef.current ?? document.getElementById('manage-events-heading'))?.focus();
    } else {
      const button = document.querySelector<HTMLButtonElement>(
        `button[data-admin-${focusTarget.action === 'addSeats' ? 'add-seats' : 'delete'}="${focusTarget.eventId}"]`,
      );
      (button ?? document.getElementById(`admin-event-${focusTarget.eventId}`))?.focus();
    }
    setFocusTarget(null);
  }, [focusTarget, dialog, notice]);

  function closeDialog(refresh: boolean) {
    if (dialog) setFocusTarget({ eventId: dialog.event.id, action: dialog.kind });
    setDialog(null);
    if (refresh) setReloads((count) => count + 1);
  }

  function replaceEvent(updated: EventSummary) {
    setLoad((current) =>
      current.state === 'loaded'
        ? { state: 'loaded', events: current.events.map((event) => (event.id === updated.id ? updated : event)) }
        : current,
    );
  }

  function removeEvent(eventId: string) {
    setLoad((current) =>
      current.state === 'loaded' ? { state: 'loaded', events: current.events.filter((event) => event.id !== eventId) } : current,
    );
  }

  return (
    <section className="flex flex-col gap-5 pt-6 md:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 id="manage-events-heading" tabIndex={-1} className="type-display text-[38px] focus:outline-none md:text-[56px]">
          Manage events
        </h1>
        <Link to="/admin/events/new" className={`${buttonClass('primary')} min-h-12 text-[17px]`}>
          <Plus aria-hidden="true" className="size-[18px]" />
          New event
        </Link>
      </div>

      {notice && (
        <div ref={noticeRef} tabIndex={-1} className="focus:outline-none">
          <StatusMessage tone="success">{notice}</StatusMessage>
        </div>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="type-title text-[22px]">Upcoming events</h2>
        <p className="text-ink-600">Events appear here until they start.</p>
      </div>

      {load.state === 'loading' && (
        <p aria-busy="true" className="rounded-2xl border border-dashed border-line bg-paper px-5 py-8 text-center text-ink-600">
          Loading events…
        </p>
      )}

      {load.state === 'failed' && (
        <div className="flex flex-col items-start gap-3">
          <ErrorMessage>Couldn&apos;t load events. {load.message}</ErrorMessage>
          <Button variant="secondary" onClick={() => setReloads((count) => count + 1)}>
            Retry
          </Button>
        </div>
      )}

      {load.state === 'loaded' && load.events.length === 0 && (
        <p className="rounded-2xl border border-line bg-paper px-5 py-8 text-center text-ink-600">
          No upcoming events. Create one with New event.
        </p>
      )}

      {load.state === 'loaded' && load.events.length > 0 && (
        <ul
          className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:gap-0 xl:gap-x-4 xl:overflow-hidden xl:rounded-2xl xl:border xl:border-line xl:bg-paper xl:px-4 ${COLUMNS}`}
        >
          {/* Column labels for sighted users; each cell carries its own label for screen readers. */}
          <li aria-hidden="true" className="col-span-full hidden grid-cols-subgrid py-3 text-sm font-semibold text-ink-600 xl:-mx-4 xl:grid xl:bg-[#f7f6fa] xl:px-4">
            <span />
            <span>Event</span>
            <span>Date and time</span>
            <span>Venue and category</span>
            <span className="text-right">Price</span>
            <span className="text-right">Seats</span>
            <span className="text-right">Actions</span>
          </li>
          {load.events.map((event) => (
            <li key={event.id} className="xl:col-span-full xl:grid xl:grid-cols-subgrid">
              <AdminEventRow event={event} onOpen={(kind) => setDialog({ kind, event })} />
            </li>
          ))}
        </ul>
      )}

      {dialog?.kind === 'addSeats' && (
        <AddSeatsDialog
          key={dialog.event.id}
          event={dialog.event}
          onClose={closeDialog}
          onAdded={(updated, seats) => {
            replaceEvent(updated);
            setNotice(
              `Added ${seats === 1 ? '1 seat' : `${seats} seats`} to ${updated.name}. ${formatSeatsLeft(updated.seatsAvailable)}.`,
            );
            setFocusTarget({ eventId: updated.id, action: 'addSeats' });
            setDialog(null);
            void refreshList();
          }}
        />
      )}

      {dialog?.kind === 'delete' && (
        <DeleteEventDialog
          key={dialog.event.id}
          event={dialog.event}
          onClose={closeDialog}
          onDeleted={() => {
            removeEvent(dialog.event.id);
            setNotice(`Deleted ${dialog.event.code}.`);
            setFocusTarget('notice');
            setDialog(null);
            void refreshList();
          }}
        />
      )}
    </section>
  );
}

function AdminEventRow({ event, onOpen }: { event: EventSummary; onOpen(kind: 'addSeats' | 'delete'): void }) {
  const headingId = `admin-event-${event.id}`;
  const soldOut = event.seatsAvailable === 0;
  return (
    <article
      aria-labelledby={headingId}
      className="grid h-full grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-x-3.5 gap-y-1.5 rounded-2xl border border-line bg-paper p-4 xl:col-span-full xl:grid-cols-subgrid xl:items-center xl:rounded-none xl:border-0 xl:border-t xl:bg-transparent xl:px-0 xl:py-3.5"
    >
      <div className="row-span-2 size-14 overflow-hidden rounded-[10px] xl:row-span-1">
        <EventArtwork category={event.category} seed={event.code} />
      </div>
      <div className="min-w-0">
        <h3 id={headingId} tabIndex={-1} className="type-title text-lg focus:outline-none">
          {event.name}
        </h3>
        <p className="text-sm font-semibold tracking-[0.02em] text-ink-600 [overflow-wrap:anywhere]">
          <span className="sr-only">Code: </span>
          {event.code}
        </p>
      </div>
      <p className="col-start-2 text-[15px] tabular-nums xl:col-start-auto">
        <span className="sr-only">Date and time: </span>
        <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
      </p>
      <p className="col-start-2 text-[15px] [overflow-wrap:anywhere] xl:col-start-auto">
        <span className="sr-only">Venue: </span>
        {event.venue}
        <span className="block text-sm text-ink-600 capitalize">
          <span className="sr-only">Category: </span>
          {event.category}
        </span>
      </p>
      <p className="col-start-2 text-[15px] tabular-nums xl:col-start-auto xl:text-right">
        <span className="sr-only">Price per ticket: </span>
        {formatPaise(event.ticketPricePaise)}
      </p>
      <p className={`col-start-2 text-[15px] tabular-nums xl:col-start-auto xl:text-right ${soldOut ? 'font-bold' : ''}`}>
        {formatSeatsLeft(event.seatsAvailable)}
      </p>
      {/* Editing and adding seats are neutral; Delete is set apart and opens a confirmation. */}
      {/* Below 400px, Delete takes its own row so no button is squeezed past its label. */}
      <div className="col-span-full mt-2.5 grid grid-cols-2 gap-2 min-[400px]:grid-cols-[1fr_1fr_auto_1fr] xl:col-span-1 xl:mt-0 xl:flex xl:justify-end">
        <Link
          to={`/admin/events/${event.id}/edit`}
          aria-describedby={headingId}
          className={`${buttonClass('secondary')} px-3 text-[15px]`}
        >
          <Pencil aria-hidden="true" className="size-4" />
          Edit
        </Link>
        <Button
          variant="secondary"
          data-admin-add-seats={event.id}
          aria-describedby={headingId}
          onClick={() => onOpen('addSeats')}
          className="px-3 text-[15px]"
        >
          <Plus aria-hidden="true" className="size-4" />
          Add seats
        </Button>
        <span aria-hidden="true" className="my-1.5 hidden w-px bg-line min-[400px]:block" />
        <Button
          variant="dangerQuiet"
          data-admin-delete={event.id}
          aria-describedby={headingId}
          onClick={() => onOpen('delete')}
          className="col-span-2 px-3 text-[15px] min-[400px]:col-span-1"
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Delete
        </Button>
      </div>
    </article>
  );
}
