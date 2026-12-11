import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { ApiError, isOutcomeUnknown, messageFor } from '../api/client';
import type { EventSummary } from '../api/types';
import { MAX_DB_INTEGER, formatSeatsLeft } from '../format';
import { useSession } from '../session/session';
import { Button, ErrorMessage, Field, dialogClass, useModalDialog } from '../ui';

const OUTCOME_UNKNOWN =
  "We couldn't confirm the change. It may have gone through. Refresh the list to check before trying again.";

/** A dialog that can't be dismissed while its request is pending. */
function AdminDialog({
  dialogRef,
  headingId,
  heading,
  busy,
  onDismiss,
  children,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  headingId: string;
  heading: string;
  busy: boolean;
  onDismiss(): void;
  children: ReactNode;
}) {
  function onKeyDown(keyboard: KeyboardEvent<HTMLDialogElement>) {
    if (keyboard.key === 'Escape') {
      keyboard.preventDefault();
      if (!busy) onDismiss();
    }
  }
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onKeyDown={onKeyDown}
      onCancel={(cancel) => cancel.preventDefault()}
      className={`${dialogClass} max-w-md`}
    >
      <div className="flex max-h-[calc(100dvh-1rem)] flex-col gap-4 overflow-y-auto overscroll-contain p-5">
        <h2 id={headingId} className="type-display text-[30px] [overflow-wrap:anywhere]">
          {heading}
        </h2>
        {children}
      </div>
    </dialog>
  );
}

/** No further attempt is allowed from the dialog; `refresh` reloads the list on close. */
type Stopped = { message: string; refresh: boolean };

function StoppedActions({ stopped, onClose, closeRef }: { stopped: Stopped; onClose(refresh: boolean): void; closeRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <div className="flex justify-end">
      <Button ref={closeRef} type="button" variant="ink" onClick={() => onClose(stopped.refresh)}>
        {stopped.refresh ? 'Refresh list' : 'Close'}
      </Button>
    </div>
  );
}

function seatsError(text: string): string | null {
  const value = text.trim();
  if (value === '') return 'Enter at least 1 seat.';
  if (!/^-?\d+$/.test(value)) return 'Seats must be a whole number.';
  const seats = Number(value);
  if (seats < 1) return 'Enter at least 1 seat.';
  if (seats > MAX_DB_INTEGER) return 'That is more seats than can be stored.';
  return null;
}

export function AddSeatsDialog({
  event,
  onAdded,
  onClose,
}: {
  event: EventSummary;
  onAdded(updated: EventSummary, seats: number): void;
  onClose(refresh: boolean): void;
}) {
  const { api } = useSession();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const seatsRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [seats, setSeats] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [stopped, setStopped] = useState<Stopped | null>(null);

  useModalDialog(dialogRef, () => seatsRef.current?.focus());

  function stop(next: Stopped) {
    setStopped(next);
    queueMicrotask(() => closeRef.current?.focus());
  }

  async function submit(form: FormEvent) {
    form.preventDefault();
    if (submitting.current || stopped) return;
    const error = seatsError(seats);
    setFieldError(error);
    setAlert(null);
    if (error) {
      seatsRef.current?.focus();
      return;
    }
    const count = Number(seats.trim());
    submitting.current = true;
    setPending(true);
    try {
      onAdded(await api.addSeats(event.id, count), count);
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : null;
      if (code === 'SEAT_CAPACITY_EXCEEDED') setAlert(messageFor(failure));
      else if (code === 'VALIDATION_FAILED') setFieldError(messageFor(failure));
      else if (code === 'EVENT_NOT_FOUND') stop({ message: 'This event no longer exists.', refresh: true });
      else if (isOutcomeUnknown(failure)) stop({ message: OUTCOME_UNKNOWN, refresh: true });
      else setAlert(messageFor(failure));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const headingId = `add-seats-${event.id}-heading`;
  return (
    <AdminDialog
      dialogRef={dialogRef}
      headingId={headingId}
      heading={`Add seats: ${event.name}`}
      busy={pending}
      onDismiss={() => onClose(stopped?.refresh ?? false)}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-[10px] bg-page px-3.5 py-3 tabular-nums">
        <dt className="text-ink-600">Code</dt>
        <dd className="text-right font-semibold [overflow-wrap:anywhere]">{event.code}</dd>
        <dt className="text-ink-600">Currently</dt>
        <dd className="text-right font-semibold">{formatSeatsLeft(event.seatsAvailable)}</dd>
      </dl>
      {stopped ? (
        <>
          <ErrorMessage>{stopped.message}</ErrorMessage>
          <StoppedActions stopped={stopped} onClose={onClose} closeRef={closeRef} />
        </>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {alert && <ErrorMessage>{alert}</ErrorMessage>}
          <fieldset disabled={pending}>
            <Field
              ref={seatsRef}
              label="Seats to add"
              id={`add-seats-${event.id}-seats`}
              name="seats"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={seats}
              error={fieldError ?? undefined}
              onChange={(change) => {
                setSeats(change.target.value);
                setFieldError(null);
              }}
            />
          </fieldset>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="secondary" disabled={pending} onClick={() => onClose(false)} className="max-sm:flex-1">
              Close
            </Button>
            <Button type="submit" variant="ink" disabled={pending} className="max-sm:flex-1">
              {pending ? 'Adding…' : 'Add seats'}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}

export function DeleteEventDialog({
  event,
  onDeleted,
  onClose,
}: {
  event: EventSummary;
  onDeleted(): void;
  onClose(refresh: boolean): void;
}) {
  const { api } = useSession();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [stopped, setStopped] = useState<Stopped | null>(null);

  // Start on the safe choice, since deleting can't be undone.
  useModalDialog(dialogRef, () => keepRef.current?.focus());

  function stop(next: Stopped) {
    setStopped(next);
    queueMicrotask(() => closeRef.current?.focus());
  }

  async function submit(form: FormEvent) {
    form.preventDefault();
    if (submitting.current || stopped) return;
    submitting.current = true;
    setPending(true);
    try {
      await api.deleteEvent(event.id);
      onDeleted();
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : null;
      if (code === 'EVENT_HAS_BOOKINGS') {
        stop({ message: "This event has bookings, so it can't be deleted. Bookings are kept as history.", refresh: false });
      } else if (code === 'EVENT_NOT_FOUND') {
        stop({ message: 'This event no longer exists.', refresh: true });
      } else if (isOutcomeUnknown(failure)) {
        stop({ message: OUTCOME_UNKNOWN, refresh: true });
      } else {
        stop({ message: messageFor(failure), refresh: false });
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const headingId = `delete-event-${event.id}-heading`;
  return (
    <AdminDialog
      dialogRef={dialogRef}
      headingId={headingId}
      heading="Delete event"
      busy={pending}
      onDismiss={() => onClose(stopped?.refresh ?? false)}
    >
      <p className="font-semibold [overflow-wrap:anywhere]">
        Delete {event.name} ({event.code})?
      </p>
      {stopped ? (
        <>
          <ErrorMessage>{stopped.message}</ErrorMessage>
          <StoppedActions stopped={stopped} onClose={onClose} closeRef={closeRef} />
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-ink-600">This can&apos;t be undone.</p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button ref={keepRef} type="button" variant="secondary" disabled={pending} onClick={() => onClose(false)} className="max-sm:flex-1">
              Keep event
            </Button>
            <Button type="submit" variant="danger" disabled={pending} className="max-sm:flex-1">
              {pending ? 'Deleting…' : 'Delete event'}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
