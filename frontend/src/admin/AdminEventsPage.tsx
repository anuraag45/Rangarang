import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { messageFor } from '../api/client';
import type { EventSummary } from '../api/types';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, buttonClass } from '../ui';
import { AddSeatsDialog, DeleteEventDialog } from './AdminDialogs';
import type { AdminNoticeState } from './EventFormPages';

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; events: EventSummary[] }
  | { state: 'failed'; message: string };

type OpenDialog = { kind: 'addSeats' | 'delete'; event: EventSummary };
/** Where focus goes once a dialog closes. */
type FocusTarget = 'notice' | { eventId: string; action: 'addSeats' | 'delete' };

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
  const noticeRef = useRef<HTMLParagraphElement>(null);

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
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="manage-events-heading" tabIndex={-1} className="text-2xl font-semibold text-slate-900">
          Manage events
        </h1>
        <Link to="/admin/events/new" className={buttonClass('primary')}>
          New event
        </Link>
      </div>

      {notice && (
        <p ref={noticeRef} tabIndex={-1} role="status" className="rounded-md border border-green-800 bg-white p-3 text-green-800">
          {notice}
        </p>
      )}

      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-slate-900">Upcoming events</h2>
        <p className="text-slate-700">Events appear here until they start.</p>
      </div>

      {load.state === 'loading' && (
        <p aria-busy="true" className="text-slate-700">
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
        <p className="text-slate-700">No upcoming events. Create one with New event.</p>
      )}

      {load.state === 'loaded' && load.events.length > 0 && (
        <ul className="flex flex-col gap-3">
          {load.events.map((event) => (
            <li key={event.id}>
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
  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-4 md:flex-row md:items-center md:justify-between"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h3 id={headingId} tabIndex={-1} className="text-lg font-semibold text-slate-900">
          {event.name}
        </h3>
        <p className="text-sm font-medium text-slate-700">
          <span className="sr-only">Code: </span>
          {event.code}
        </p>
        <p className="tabular-nums text-slate-900">
          <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
        </p>
        <p className="text-slate-700">
          {event.venue} · <span className="capitalize">{event.category}</span>
        </p>
        <p className="tabular-nums text-slate-700">
          <span className="sr-only">Price per ticket: </span>
          {formatPaise(event.ticketPricePaise)} · {formatSeatsLeft(event.seatsAvailable)}
        </p>
      </div>
      <div className="grid grid-cols-3 gap-2 md:flex md:shrink-0">
        <Link to={`/admin/events/${event.id}/edit`} aria-describedby={headingId} className={buttonClass('secondary')}>
          Edit
        </Link>
        <Button variant="secondary" data-admin-add-seats={event.id} aria-describedby={headingId} onClick={() => onOpen('addSeats')}>
          Add seats
        </Button>
        <Button
          variant="secondary"
          data-admin-delete={event.id}
          aria-describedby={headingId}
          onClick={() => onOpen('delete')}
          className="text-red-700"
        >
          Delete
        </Button>
      </div>
    </article>
  );
}
