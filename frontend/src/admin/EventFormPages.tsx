import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, isOutcomeUnknown, messageFor } from '../api/client';
import type { EventDetails } from '../api/types';
import { useSession } from '../session/session';
import { Button, ErrorMessage, buttonClass } from '../ui';
import { EMPTY_EVENT_FORM, END_MUST_FOLLOW_START, formFromEvent } from './event-form';
import { EventForm, type EventFormOutcome } from './EventForm';

/** Passed to the Manage events page after a successful change. */
export interface AdminNoticeState {
  notice?: string;
}

const OUTCOME_UNKNOWN =
  "We couldn't confirm the change. It may have been saved. Check the upcoming events before trying again.";

/** Maps a failed create or update to what the form should show. Never resends. */
function formOutcomeFor(failure: unknown): EventFormOutcome {
  if (failure instanceof ApiError && failure.code === 'EVENT_CODE_ALREADY_EXISTS') {
    return { kind: 'fieldError', field: 'code', message: 'Another event already uses this code.' };
  }
  if (failure instanceof ApiError && failure.code === 'EVENT_NOT_FOUND') {
    return { kind: 'alert', message: 'This event no longer exists.', checkList: true };
  }
  if (failure instanceof ApiError && failure.code === 'VALIDATION_FAILED' &&
    failure.message === 'endsAt must be later than startsAt') {
    return { kind: 'fieldError', field: 'endsAt', message: END_MUST_FOLLOW_START };
  }
  if (isOutcomeUnknown(failure)) return { kind: 'alert', message: OUTCOME_UNKNOWN, checkList: true };
  return { kind: 'alert', message: messageFor(failure) };
}

export function CreateEventPage() {
  const { api } = useSession();
  const navigate = useNavigate();

  return (
    <section className="mx-auto flex w-full max-w-[760px] flex-col gap-5 pt-6 md:pt-10">
      <div className="flex flex-col gap-1.5">
        <h1 className="type-display text-[38px] md:text-[56px]">New event</h1>
        <p className="text-ink-600">Times are in your local time zone.</p>
      </div>
      <EventForm
        mode="create"
        initial={EMPTY_EVENT_FORM}
        submitLabel="Create event"
        pendingLabel="Creating…"
        onSubmit={async ({ details, seatsAvailable }) => {
          try {
            const created = await api.createEvent({ ...details, seatsAvailable: seatsAvailable ?? 0 });
            const state: AdminNoticeState = { notice: `Created ${created.code}.` };
            navigate('/admin/events', { state });
            return { kind: 'done' };
          } catch (failure) {
            return formOutcomeFor(failure);
          }
        }}
      />
    </section>
  );
}

type EditLoad =
  | { state: 'loading' }
  | { state: 'found'; event: EventDetails }
  | { state: 'missing' }
  | { state: 'failed'; message: string };

/** A direct edit link loads the current fields for an upcoming event. */
export function EditEventPage() {
  const { api } = useSession();
  const navigate = useNavigate();
  const { id = '' } = useParams();
  const [load, setLoad] = useState<EditLoad>({ state: 'loading' });
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoad({ state: 'loading' });
    api.getEvent(id, { signal }).then(
      (event) => {
        if (signal.aborted) return;
        setLoad(Date.parse(event.startsAt) > Date.now() ? { state: 'found', event } : { state: 'missing' });
      },
      (failure: unknown) => {
        if (signal.aborted) return;
        setLoad(failure instanceof ApiError && failure.status === 404
          ? { state: 'missing' }
          : { state: 'failed', message: messageFor(failure) });
      },
    );
    return () => controller.abort();
  }, [api, id, reloads]);

  return (
    <section className="mx-auto flex w-full max-w-[760px] flex-col gap-5 pt-6 md:pt-10">
      <h1 className="type-display text-[38px] [overflow-wrap:anywhere] md:text-[56px]">
        {load.state === 'found' ? `Edit event: ${load.event.code}` : 'Edit event'}
      </h1>

      {load.state === 'loading' && (
        <p aria-busy="true" className="rounded-2xl border border-dashed border-line bg-paper px-5 py-8 text-center text-ink-600">
          Loading event…
        </p>
      )}

      {load.state === 'failed' && (
        <div className="flex flex-col items-start gap-3">
          <ErrorMessage>Couldn&apos;t load the event. {load.message}</ErrorMessage>
          <Button variant="secondary" onClick={() => setReloads((count) => count + 1)}>
            Retry
          </Button>
        </div>
      )}

      {load.state === 'missing' && (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-line bg-paper px-5 py-6">
          <p className="text-ink-600">
            This event isn&apos;t upcoming any more, or it was deleted, so it can&apos;t be edited here.
          </p>
          <Link to="/admin/events" className={buttonClass('secondary')}>
            Back to Manage events
          </Link>
        </div>
      )}

      {load.state === 'found' && (
        <EventForm
          key={load.event.id}
          mode="edit"
          initial={formFromEvent(load.event)}
          original={load.event}
          submitLabel="Save changes"
          pendingLabel="Saving…"
          onSubmit={async ({ details }) => {
            try {
              const updated = await api.updateEvent(load.event.id, details);
              const state: AdminNoticeState = { notice: `Saved changes to ${updated.code}.` };
              navigate('/admin/events', { state });
              return { kind: 'done' };
            } catch (failure) {
              return formOutcomeFor(failure);
            }
          }}
        />
      )}
    </section>
  );
}
