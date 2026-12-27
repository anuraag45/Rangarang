import { Clock, MapPin } from 'lucide-react';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError, isOutcomeUnknown, messageFor } from '../api/client';
import type { BookingHistoryItem, CancelledBooking } from '../api/types';
import { formatDateTime } from '../format';
import { useSound } from '../layout/sound';
import { useSession } from '../session/session';
import { Button, ErrorMessage, dialogClass, useModalDialog } from '../ui';
import { canCancel, ticketsLabel } from './eligibility';

const STARTED = 'The event has already started, so this booking can no longer be cancelled.';

/** How a confirmed cancellation ended. The page reports it and reconciles the list. */
export type CancelOutcome =
  | { kind: 'cancelled'; booking: CancelledBooking }
  /** The server refused, or the rules no longer allow it. The list should be refreshed. */
  | { kind: 'rejected'; message: string }
  /** No response, or an unexpected server failure: the booking may or may not be cancelled. */
  | { kind: 'unknown' };

function rejectionMessage(error: ApiError): string {
  switch (error.code) {
    case 'BOOKING_ALREADY_CANCELLED':
      return 'This booking was already cancelled, for example from another tab.';
    case 'EVENT_ALREADY_STARTED':
      return STARTED;
    case 'BOOKING_NOT_FOUND':
      return "This booking couldn't be found.";
    default:
      return error.message;
  }
}

interface CancelBookingDialogProps {
  booking: BookingHistoryItem;
  now: number;
  onKeep(): void;
  onOutcome(outcome: CancelOutcome): void;
}

export function CancelBookingDialog({ booking, now, onKeep, onOutcome }: CancelBookingDialogProps) {
  const { api } = useSession();
  const sound = useSound();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);

  // Start on the safe choice, since confirming can't be undone.
  useModalDialog(dialogRef, () => keepRef.current?.focus());

  const allowed = canCancel(booking, now);

  function onKeyDown(keyboard: KeyboardEvent<HTMLDialogElement>) {
    if (keyboard.key === 'Escape') {
      keyboard.preventDefault();
      if (!pending) onKeep();
    }
  }

  async function submit(form: FormEvent) {
    form.preventDefault();
    // One request per confirmation, however many clicks or Enter presses arrive.
    if (submitting.current) return;
    // Check again at the moment of confirming; the dialog may have been open a while.
    if (!canCancel(booking, Date.now())) {
      onOutcome({ kind: 'rejected', message: STARTED });
      return;
    }
    submitting.current = true;
    setPending(true);
    sound.prepare();
    try {
      onOutcome({ kind: 'cancelled', booking: await api.cancelBooking(booking.id) });
    } catch (failure) {
      if (isOutcomeUnknown(failure)) {
        onOutcome({ kind: 'unknown' });
      } else {
        onOutcome({
          kind: 'rejected',
          message: failure instanceof ApiError ? rejectionMessage(failure) : messageFor(failure),
        });
      }
    } finally {
      submitting.current = false;
    }
  }

  const headingId = `cancel-booking-${booking.id}-heading`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onKeyDown={onKeyDown}
      onCancel={(cancel) => cancel.preventDefault()}
      className={`${dialogClass} max-w-md`}
    >
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-1rem)] flex-col">
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-5">
          <h2 id={headingId} className="type-display text-[30px]">
            Cancel booking
          </h2>
          <div className="flex flex-col gap-1.5">
            <p className="font-semibold [overflow-wrap:anywhere]">
              Cancel {ticketsLabel(booking.tickets)} for {booking.event.name}?
            </p>
            <p className="flex gap-2 tabular-nums text-ink-600">
              <Clock aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
              <time dateTime={booking.event.startsAt}>{formatDateTime(booking.event.startsAt)}</time>
            </p>
            <p className="flex gap-2 text-ink-600">
              <MapPin aria-hidden="true" className="mt-[3px] size-4 shrink-0 text-ink-500" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{booking.event.venue}</span>
            </p>
          </div>
          {allowed ? (
            <p className="text-ink-600">The tickets go back on sale. This can&apos;t be undone.</p>
          ) : (
            <ErrorMessage>{STARTED}</ErrorMessage>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t border-line px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <Button ref={keepRef} type="button" variant="secondary" disabled={pending} onClick={onKeep} className="max-sm:flex-1">
            Keep booking
          </Button>
          {allowed && (
            <Button type="submit" variant="danger" disabled={pending} className="max-sm:flex-1">
              {pending ? 'Cancelling…' : 'Cancel booking'}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}
