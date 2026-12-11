import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { ApiError, isOutcomeUnknown, messageFor } from '../api/client';
import type { Booking, EventSummary } from '../api/types';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, buttonClass, useModalDialog } from '../ui';
import { bookabilityOf } from './bookability';

const OUTCOME_UNKNOWN =
  "We couldn't confirm your booking. It may have gone through. Check My Bookings before trying again.";

type Phase =
  | { kind: 'choosing'; notice?: string }
  | { kind: 'booking' }
  | { kind: 'refreshing'; notice: string }
  | { kind: 'booked'; booking: Booking }
  /** No further attempt is allowed from this dialog. */
  | { kind: 'stopped'; notice: string; checkBookings?: boolean };

interface BookingDialogProps {
  event: EventSummary;
  now: number;
  /** Re-fetches the active list; resolves to its events, or null if the refresh failed. */
  refreshList(): Promise<EventSummary[] | null>;
  onClose(): void;
}

function ticketsError(text: string, seats: number): string | null {
  const value = text.trim();
  if (value === '') return 'Choose at least 1 ticket.';
  if (!/^-?\d+$/.test(value)) return 'Tickets must be a whole number.';
  const count = Number(value);
  if (count < 1) return 'Choose at least 1 ticket.';
  if (count > seats) return seats === 1 ? 'Only 1 seat is available.' : `Only ${seats} seats are available.`;
  return null;
}

function seatsNowLabel(seats: number): string {
  return seats === 1 ? 'Only 1 seat is left now.' : `Only ${seats} seats are left now.`;
}

export function BookingDialog({ event: initialEvent, now, refreshList, onClose }: BookingDialogProps) {
  const { api } = useSession();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ticketsRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [event, setEvent] = useState(initialEvent);
  const [tickets, setTickets] = useState('1');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'choosing' });

  useModalDialog(dialogRef, () => {
    ticketsRef.current?.focus();
    ticketsRef.current?.select();
  });

  useEffect(() => {
    if (phase.kind === 'stopped' || phase.kind === 'booked') closeRef.current?.focus();
  }, [phase.kind]);

  const busy = phase.kind === 'booking' || phase.kind === 'refreshing';
  const bookability = bookabilityOf(event, now);
  const canChoose = phase.kind === 'choosing' && bookability === 'open';
  const count = ticketsError(tickets, event.seatsAvailable) === null ? BigInt(tickets.trim()) : null;

  function dismiss() {
    if (!busy) onClose();
  }

  function onKeyDown(keyboard: KeyboardEvent<HTMLDialogElement>) {
    if (keyboard.key === 'Escape') {
      keyboard.preventDefault();
      dismiss();
    }
  }

  /** After a seats conflict, show availability only from a successful refresh. */
  async function recheckAvailability(notice: string) {
    setPhase({ kind: 'refreshing', notice: `${notice} Checking the latest availability…` });
    const events = await refreshList();
    if (events === null) {
      setPhase({ kind: 'stopped', notice: `${notice} The latest availability couldn't be loaded. Close this and try again.` });
      return;
    }
    const latest = events.find((candidate) => candidate.id === event.id);
    if (!latest) {
      setPhase({ kind: 'stopped', notice: `${notice} This event is no longer in the results.` });
      return;
    }
    setEvent(latest);
    const nowBookable = bookabilityOf(latest, Date.now());
    if (nowBookable === 'started') {
      setPhase({ kind: 'stopped', notice: `${notice} This event has started.` });
    } else if (nowBookable === 'soldOut') {
      setPhase({ kind: 'stopped', notice: `${notice} This event is now sold out.` });
    } else {
      setPhase({ kind: 'choosing', notice: `${notice} ${seatsNowLabel(latest.seatsAvailable)}` });
      ticketsRef.current?.focus();
    }
  }

  async function submit(form: FormEvent) {
    form.preventDefault();
    if (submitting.current || phase.kind !== 'choosing') return;

    const error = ticketsError(tickets, event.seatsAvailable);
    setFieldError(error);
    if (error) {
      ticketsRef.current?.focus();
      return;
    }
    // Check again at the moment of confirming; the page may have been open a while.
    if (bookabilityOf(event, Date.now()) !== 'open') return;

    submitting.current = true;
    setPhase({ kind: 'booking' });
    try {
      const booking = await api.bookTickets(event.id, Number(tickets.trim()));
      setPhase({ kind: 'booked', booking });
      void refreshList();
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : null;
      if (code === 'INSUFFICIENT_SEATS') {
        await recheckAvailability(messageFor(failure));
      } else if (code === 'EVENT_ALREADY_STARTED') {
        setPhase({ kind: 'stopped', notice: 'This event has already started, so it can no longer be booked.' });
        void refreshList();
      } else if (code === 'EVENT_NOT_FOUND') {
        setPhase({ kind: 'stopped', notice: 'This event is no longer available.' });
        void refreshList();
      } else if (isOutcomeUnknown(failure)) {
        // Never resend: the first request may have booked the seats.
        setPhase({ kind: 'stopped', notice: OUTCOME_UNKNOWN, checkBookings: true });
        void refreshList();
      } else if (code === 'VALIDATION_FAILED') {
        setFieldError(messageFor(failure));
        setPhase({ kind: 'choosing' });
      } else {
        setPhase({ kind: 'choosing', notice: messageFor(failure) });
      }
    } finally {
      submitting.current = false;
    }
  }

  const headingId = `book-event-${event.id}-heading`;
  const notice = phase.kind === 'choosing' || phase.kind === 'refreshing' || phase.kind === 'stopped' ? phase.notice : undefined;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onKeyDown={onKeyDown}
      onCancel={(cancel) => cancel.preventDefault()}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-md border border-slate-300 bg-white p-0 text-slate-900 backdrop:bg-slate-900/50"
    >
      <div className="flex max-h-[85vh] flex-col gap-4 overflow-y-auto p-5">
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="text-xl font-semibold">
            Book tickets: {event.name}
          </h2>
          <p className="tabular-nums text-slate-700">
            <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
          </p>
          <p className="text-slate-700">{event.venue}</p>
        </div>

        <dl className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 p-3">
          <dt className="text-slate-700">Price per ticket</dt>
          <dd className="text-right font-medium tabular-nums">{formatPaise(event.ticketPricePaise)}</dd>
          <dt className="text-slate-700">Availability</dt>
          <dd className="text-right font-medium tabular-nums">{formatSeatsLeft(event.seatsAvailable)}</dd>
        </dl>

        {notice && <ErrorMessage>{notice}</ErrorMessage>}

        {phase.kind === 'booked' ? (
          <div className="flex flex-col gap-4">
            <p role="status" className="rounded-md border border-green-800 p-3 text-green-800">
              Booked {phase.booking.tickets} {phase.booking.tickets === 1 ? 'ticket' : 'tickets'} for {event.name}.
            </p>
            <dl className="grid grid-cols-2 gap-2">
              <dt className="text-slate-700">Total paid</dt>
              <dd className="text-right text-lg font-semibold tabular-nums">
                {formatPaise(phase.booking.totalPricePaise)}
              </dd>
            </dl>
            <div className="flex flex-wrap justify-end gap-3">
              <Link to="/bookings" className={buttonClass('secondary')}>
                View My Bookings
              </Link>
              <Button ref={closeRef} onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <fieldset disabled={!canChoose} className="flex flex-col gap-4">
              <Field
                ref={ticketsRef}
                label="Tickets"
                id={`book-event-${event.id}-tickets`}
                name="tickets"
                type="number"
                inputMode="numeric"
                min={1}
                max={event.seatsAvailable}
                step={1}
                value={tickets}
                error={fieldError ?? undefined}
                onChange={(change) => {
                  setTickets(change.target.value);
                  setFieldError(null);
                }}
              />
              {phase.kind !== 'stopped' && bookability === 'started' && (
                <p className="text-slate-900">This event has started, so it can no longer be booked.</p>
              )}
              <div className="flex items-baseline justify-between gap-2 border-t border-slate-200 pt-3">
                <span className="text-slate-700">Total</span>
                <span className="text-lg font-semibold tabular-nums">
                  {count === null ? '—' : formatPaise((BigInt(event.ticketPricePaise) * count).toString())}
                </span>
              </div>
            </fieldset>
            <div className="flex flex-wrap justify-end gap-3">
              {phase.kind === 'stopped' ? (
                <>
                  {phase.checkBookings && (
                    <Link to="/bookings" className={buttonClass('secondary')}>
                      View My Bookings
                    </Link>
                  )}
                  <Button ref={closeRef} type="button" onClick={onClose}>
                    Close
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" variant="secondary" disabled={busy} onClick={dismiss}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={!canChoose}>
                    {phase.kind === 'booking' ? 'Booking…' : 'Confirm booking'}
                  </Button>
                </>
              )}
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
