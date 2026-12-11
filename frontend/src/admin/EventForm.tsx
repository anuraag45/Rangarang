import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button, ErrorMessage, Field, buttonClass, linkClass } from '../ui';
import {
  EVENT_FORM_FIELDS,
  EVENT_FORM_LABELS,
  readEventForm,
  type EventFormErrors,
  type EventFormField,
  type EventFormResult,
  type EventFormValues,
  type OriginalStart,
} from './event-form';

/** What happened to a submitted form, as decided by the page that sent it. */
export type EventFormOutcome =
  | { kind: 'done' }
  | { kind: 'fieldError'; field: EventFormField; message: string }
  /** checkList: the change may or may not have been saved; look before trying again. */
  | { kind: 'alert'; message: string; checkList?: boolean };

interface EventFormProps {
  mode: 'create' | 'edit';
  initial: EventFormValues;
  original?: OriginalStart;
  submitLabel: string;
  pendingLabel: string;
  onSubmit(result: EventFormResult): Promise<EventFormOutcome>;
}

const zone = new Intl.DateTimeFormat('en-IN', { timeZoneName: 'short' })
  .formatToParts(new Date())
  .find((part) => part.type === 'timeZoneName')?.value;

export const fieldId = (field: EventFormField) => `event-${field}`;

export function EventForm({ mode, initial, original, submitLabel, pendingLabel, onSubmit }: EventFormProps) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [alert, setAlert] = useState<{ message: string; checkList?: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const [focusField, setFocusField] = useState<EventFormField | null>(null);
  const submitting = useRef(false);
  const fields = EVENT_FORM_FIELDS.filter((field) => mode === 'create' || field !== 'seats');

  // Focus after the fieldset is enabled again, or the browser ignores it.
  useEffect(() => {
    if (focusField === null || pending) return;
    document.getElementById(fieldId(focusField))?.focus();
    setFocusField(null);
  }, [focusField, pending]);

  async function submit(form: FormEvent) {
    form.preventDefault();
    if (submitting.current) return;
    setAlert(null);
    const { result, errors: found } = readEventForm(values, { withSeats: mode === 'create', original, now: Date.now() });
    setErrors(found);
    if (!result) {
      setFocusField(fields.find((field) => found[field]) ?? null);
      return;
    }
    submitting.current = true;
    setPending(true);
    try {
      const outcome = await onSubmit(result);
      if (outcome.kind === 'fieldError') {
        setErrors({ [outcome.field]: outcome.message });
        setFocusField(outcome.field);
      } else if (outcome.kind === 'alert') {
        setAlert({ message: outcome.message, checkList: outcome.checkList });
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const input = (field: EventFormField, extra: Record<string, unknown> = {}) => (
    <Field
      label={EVENT_FORM_LABELS[field]}
      id={fieldId(field)}
      name={field}
      value={values[field]}
      error={errors[field]}
      onChange={(change) => setValues((current) => ({ ...current, [field]: change.target.value }))}
      {...extra}
    />
  );

  return (
    <form onSubmit={submit} noValidate className="flex max-w-xl flex-col gap-4">
      {alert && (
        <ErrorMessage>
          {alert.message}{' '}
          {alert.checkList && (
            <Link to="/admin/events" className={linkClass}>
              Check upcoming events
            </Link>
          )}
        </ErrorMessage>
      )}
      <fieldset disabled={pending} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {input('code', { autoComplete: 'off', spellCheck: false })}
          {input('name')}
          {input('venue')}
          {input('category')}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            {input('startsAt', { type: 'datetime-local', 'aria-describedby': 'event-startsAt-hint' })}
            <p id="event-startsAt-hint" className="text-sm text-slate-600">
              Your local time{zone ? ` (${zone})` : ''}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            {input('price', { inputMode: 'decimal', placeholder: '1499.00', 'aria-describedby': 'event-price-hint' })}
            <p id="event-price-hint" className="text-sm text-slate-600">
              Enter 0 for a free event.
            </p>
          </div>
          {mode === 'create' && input('seats', { type: 'number', inputMode: 'numeric', min: 0, step: 1 })}
        </div>
        {mode === 'edit' && (
          <p className="text-sm text-slate-600">Seats are changed with Add seats on the Manage events page.</p>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? pendingLabel : submitLabel}
        </Button>
        <Link to="/admin/events" className={buttonClass('secondary')}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
