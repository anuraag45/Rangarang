import { Clock, MapPin, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError, isOutcomeUnknown, messageFor } from '../api/client';
import type { Booking, EventSummary } from '../api/types';
import { EventArtwork } from '../artwork';
import { ticketsLabel } from '../bookings/eligibility';
import { useBookingRecovery } from '../bookings/recovery';
import { formatDateTime, formatPaise, formatSeatsLeft } from '../format';
import { useSound } from '../layout/sound';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, buttonClass, dialogClass, focusRing, useModalDialog } from '../ui';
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

const UNKNOWN_PHASE = { kind: 'stopped', notice: OUTCOME_UNKNOWN, checkBookings: true } as const;

interface BookingDialogProps {
  event: EventSummary;
  now: number;
  /** Refreshes inventory. Undefined means the event is gone, and null means the request failed. */
  refreshEvent(eventId: string): Promise<EventSummary | null | undefined>;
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

/** The typed quantity as a whole number, or null while it isn't one (e.g. empty or "1.5"). */
function wholeNumber(text: string): number | null {
  const value = text.trim();
  return /^\d+$/.test(value) ? Number(value) : null;
}

export function BookingDialog({ event: initialEvent, now, refreshEvent, onClose }: BookingDialogProps) {
  const { api } = useSession();
  const { pending, flag } = useBookingRecovery();
  const sound = useSound();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ticketsRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [event, setEvent] = useState(initialEvent);
  const [tickets, setTickets] = useState('1');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [localPhase, setPhase] = useState<Phase>({ kind: 'choosing' });
  const phase = localPhase.kind === 'choosing' && pending.has(event.id) ? UNKNOWN_PHASE : localPhase;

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
  const typed = wholeNumber(tickets);

  function dismiss() {
    if (!busy) onClose();
  }

  function onKeyDown(keyboard: KeyboardEvent<HTMLDialogElement>) {
    if (keyboard.key === 'Escape') {
      keyboard.preventDefault();
      dismiss();
    }
  }

  /** The stepper edits the same text as typing does, within 1 and the seats available. */
  function step(by: 1 | -1) {
    const next = typed === null ? 1 : Math.max(1, Math.min(typed + by, event.seatsAvailable));
    setTickets(String(next));
    setFieldError(null);
  }

  /** After a seats conflict, show availability only from a successful refresh. */
  async function recheckAvailability(notice: string) {
    setPhase({ kind: 'refreshing', notice: `${notice} Checking the latest availability…` });
    const latest = await refreshEvent(event.id);
    if (latest === null) {
      setPhase({ kind: 'stopped', notice: `${notice} The latest availability couldn't be loaded. Close this and try again.` });
      return;
    }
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
    sound.prepare();
    try {
      const booking = await api.bookTickets(event.id, Number(tickets.trim()));
      setPhase({ kind: 'booked', booking });
      void sound.play('booking');
      void refreshEvent(event.id);
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : null;
      if (code === 'INSUFFICIENT_SEATS') {
        await recheckAvailability(messageFor(failure));
      } else if (code === 'EVENT_ALREADY_STARTED') {
        setPhase({ kind: 'stopped', notice: 'This event has already started, so it can no longer be booked.' });
        void refreshEvent(event.id);
      } else if (code === 'EVENT_NOT_FOUND') {
        setPhase({ kind: 'stopped', notice: 'This event is no longer available.' });
        void refreshEvent(event.id);
      } else if (isOutcomeUnknown(failure)) {
        // Never resend: the first request may have booked the seats.
        flag(event.id);
        setPhase(UNKNOWN_PHASE);
        void refreshEvent(event.id);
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
  const ticketsId = `book-event-${event.id}-tickets`;
  const notice = phase.kind === 'choosing' || phase.kind === 'refreshing' || phase.kind === 'stopped' ? phase.notice : undefined;
  const booked = phase.kind === 'booked' ? phase.booking : null;

  /** The event half of the ticket. After booking it keeps the event's identity, not the old quote. */
  const eventPart = (
    <div className="flex min-w-0 flex-col">
      <div className="h-24 shrink-0 overflow-hidden short:h-14 sm:h-32 sm:rounded-tl-[18px]">
        <EventArtwork category={event.category} seed={event.code} muted={bookability !== 'open' && !booked} />
      </div>
      <div className="flex flex-col gap-1.5 px-[18px] pt-4 pb-1.5 sm:px-6 sm:pb-6">
        <h2 id={headingId} className="type-display text-[28px] [overflow-wrap:anywhere] short:text-2xl sm:text-[32px]">
          <span className="mb-1 block text-sm font-semibold text-ink-600 [font-stretch:100%]">Book tickets: </span>
          {event.name}
        </h2>
        <p className="flex gap-2 font-semibold tabular-nums">
          <Clock aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
          <time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time>
        </p>
        <p className="flex gap-2 text-ink-600">
          <MapPin aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{event.venue}</span>
        </p>
        {!booked && (
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-line pt-2.5 tabular-nums">
            <dt className="text-ink-600">Price per ticket</dt>
            <dd className="text-right font-semibold">{formatPaise(event.ticketPricePaise)}</dd>
            <dt className="text-ink-600">Availability</dt>
            <dd className="text-right font-semibold">{formatSeatsLeft(event.seatsAvailable)}</dd>
          </dl>
        )}
      </div>
    </div>
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onKeyDown={onKeyDown}
      onCancel={(cancel) => cancel.preventDefault()}
      className={`${dialogClass} max-w-[480px] sm:max-w-[760px]`}
    >
      {booked ? (
        <TicketFrame
          eventPart={eventPart}
          stub={
            <>
              <span
                aria-hidden="true"
                className="booked-stamp mx-auto grid size-[132px] -rotate-[9deg] place-items-center rounded-full border-4 border-double border-leaf-700 text-center text-leaf-700"
              >
                <span className="type-display text-[30px] leading-[0.9]">
                  Booked
                  <span className="mt-1 block text-[13px] font-semibold [font-stretch:100%]">{ticketsLabel(booked.tickets)}</span>
                </span>
              </span>
              <p role="status" className="rounded-[10px] border-l-4 border-leaf-700 bg-leaf-50 px-3.5 py-3 font-medium text-leaf-700">
                Booked {booked.tickets} {booked.tickets === 1 ? 'ticket' : 'tickets'} for {event.name}.
              </p>
              {/* What the server recorded, which can differ from the price the list showed. */}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 tabular-nums">
                <dt className="text-ink-600">Tickets</dt>
                <dd className="text-right font-semibold">{ticketsLabel(booked.tickets)}</dd>
                <dt className="text-ink-600">Price per ticket</dt>
                <dd className="text-right font-semibold">{formatPaise(booked.unitPricePaise)}</dd>
                <dt className="col-span-2 mt-2 border-t border-line pt-2.5 text-sm text-ink-600">Total paid</dt>
                <dd className="type-price col-span-2 text-[34px]">{formatPaise(booked.totalPricePaise)}</dd>
              </dl>
            </>
          }
          actions={
            <>
              <Link to="/bookings" className={buttonClass('secondary')}>
                View My Bookings
              </Link>
              <Button ref={closeRef} variant="ink" onClick={onClose}>
                Done
              </Button>
            </>
          }
        />
      ) : (
        <form onSubmit={submit} noValidate className="flex max-h-[calc(100dvh-1rem)] min-h-0 flex-col">
          <TicketFrame
            asFragment
            eventPart={eventPart}
            stub={
              <>
                {notice && <ErrorMessage tone={phase.kind === 'stopped' && phase.checkBookings ? 'unknown' : 'error'}>{notice}</ErrorMessage>}
                <fieldset disabled={!canChoose} className="flex min-w-0 flex-col gap-3">
                  {/* The step buttons line up with the input, below its label; the field's error shows under the input. */}
                  <div className="grid grid-cols-[48px_minmax(0,1fr)_48px] items-start gap-2 [&>button]:mt-[26px]">
                      <StepButton label="Remove a ticket" controls={ticketsId} disabled={typed === null || typed <= 1} onClick={() => step(-1)}>
                        <Minus aria-hidden="true" className="size-[18px]" />
                      </StepButton>
                      <Field
                        ref={ticketsRef}
                        label="Tickets"
                        id={ticketsId}
                        name="tickets"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={event.seatsAvailable}
                        step={1}
                        value={tickets}
                        error={fieldError ?? undefined}
                        inputClassName="no-spinner min-h-12 text-center text-xl font-bold tabular-nums aria-invalid:scroll-mb-12"
                        onChange={(change) => {
                          setTickets(change.target.value);
                          setFieldError(null);
                        }}
                      />
                      <StepButton label="Add a ticket" controls={ticketsId} disabled={typed !== null && typed >= event.seatsAvailable} onClick={() => step(1)}>
                        <Plus aria-hidden="true" className="size-[18px]" />
                      </StepButton>
                  </div>
                  {phase.kind !== 'stopped' && bookability === 'started' && (
                    <p className="font-medium">This event has started, so it can no longer be booked.</p>
                  )}
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-3 tabular-nums">
                    <span className="text-ink-600">Total</span>
                    <span className="type-price text-[28px]">
                      {count === null ? '—' : formatPaise((BigInt(event.ticketPricePaise) * count).toString())}
                    </span>
                    {count !== null && (
                      <span className="basis-full text-right text-sm text-ink-600">
                        {count.toString()} × {formatPaise(event.ticketPricePaise)}
                      </span>
                    )}
                  </div>
                </fieldset>
              </>
            }
            actions={
              phase.kind === 'stopped' ? (
                <>
                  {phase.checkBookings && (
                    <Link to="/bookings" className={buttonClass('secondary')}>
                      View My Bookings
                    </Link>
                  )}
                  <Button ref={closeRef} type="button" variant="ink" onClick={onClose}>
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
              )
            }
          />
        </form>
      )}
    </dialog>
  );
}

/**
 * The ticket's layout: the event part, a tear line, and the stub with the quantity or the result.
 * The content scrolls; the actions stay below it, in the flow, so they never cover the input,
 * its error, or whatever has focus, even on short phones.
 */
function TicketFrame({
  eventPart,
  stub,
  actions,
  asFragment = false,
}: {
  eventPart: ReactNode;
  stub: ReactNode;
  actions: ReactNode;
  /** Inside the booking form, which already provides the outer column. */
  asFragment?: boolean;
}) {
  const content = (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="grid sm:grid-cols-[minmax(0,1fr)_auto_17rem]">
          {eventPart}
          <div className="ticket-tear my-3 [--tear-cutout:rgb(29_26_63/0.6)] sm:hidden" />
          <div className="ticket-tear-v hidden [--tear-cutout:rgb(29_26_63/0.6)] sm:block" />
          <div className="flex min-w-0 flex-col gap-3.5 px-[18px] pb-4 sm:px-5 sm:pt-6">{stub}</div>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-2.5 border-t border-line bg-paper px-[18px] pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:flex sm:justify-end sm:px-5 [&>*]:min-h-12 [&>*]:px-3 [&>*]:whitespace-normal [&>*]:text-center [&>*:only-child]:col-span-2">
        {actions}
      </div>
    </>
  );
  return asFragment ? content : <div className="flex max-h-[calc(100dvh-1rem)] min-h-0 flex-col">{content}</div>;
}

function StepButton({ label, controls, disabled, onClick, children }: { label: string; controls: string; disabled: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-controls={controls}
      disabled={disabled}
      onClick={onClick}
      className={`grid min-h-12 place-items-center rounded-[10px] border border-ink-400 bg-paper text-ink-900 hover:border-ink-900 hover:bg-page disabled:cursor-not-allowed disabled:border-line disabled:text-ink-400 ${focusRing}`}
    >
      {children}
    </button>
  );
}
