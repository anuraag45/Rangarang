import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError, isOutcomeUnknown, messageFor } from '../api/client';
import type { BookingHistoryItem, CancelledBooking } from '../api/types';
import { formatDateTime } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, useModalDialog } from '../ui';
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
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-md border border-slate-300 bg-white p-0 text-slate-900 backdrop:bg-slate-900/50"
    >
      <form onSubmit={submit} className="flex flex-col gap-4 p-5">
        <h2 id={headingId} className="text-xl font-semibold">
          Cancel booking
        </h2>
        <div className="flex flex-col gap-1">
          <p className="font-medium">
            Cancel {ticketsLabel(booking.tickets)} for {booking.event.name}?
          </p>
          <p className="tabular-nums text-slate-700">
            <time dateTime={booking.event.startsAt}>{formatDateTime(booking.event.startsAt)}</time>
          </p>
          <p className="text-slate-700">{booking.event.venue}</p>
        </div>
        {allowed ? (
          <p className="text-slate-700">The tickets go back on sale. This can&apos;t be undone.</p>
        ) : (
          <ErrorMessage>{STARTED}</ErrorMessage>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <Button ref={keepRef} type="button" variant="secondary" disabled={pending} onClick={onKeep}>
            Keep booking
          </Button>
          {allowed && (
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? 'Cancelling…' : 'Cancel booking'}
            </Button>
          )}
        </div>
      </form>
    </dialog>
  );
}
