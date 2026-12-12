import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { EventDetails } from '../api/types';
import { Button, ErrorMessage, Field, buttonClass, inputClass, linkClass } from '../ui';
import {
  EVENT_FORM_FIELDS,
  EVENT_FORM_LABELS,
  METADATA_MAX_LENGTH,
  readEventForm,
  type EventFormErrors,
  type EventFormField,
  type EventFormResult,
  type EventFormValues,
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
  original?: EventDetails;
  submitLabel: string;
  pendingLabel: string;
  onSubmit(result: EventFormResult): Promise<EventFormOutcome>;
}

const zone = new Intl.DateTimeFormat('en-IN', { timeZoneName: 'short' })
  .formatToParts(new Date())
  .find((part) => part.type === 'timeZoneName')?.value;

export const fieldId = (field: EventFormField) => `event-${field}`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-paper p-4 md:px-[22px] md:pt-5 md:pb-[22px]">
      <h2 className="type-title text-xl">{title}</h2>
      {children}
    </section>
  );
}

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

  function textArea(field: keyof typeof METADATA_MAX_LENGTH) {
    const id = fieldId(field);
    const error = errors[field];
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-semibold text-ink-900">{EVENT_FORM_LABELS[field]}</label>
        <textarea id={id} name={field} rows={3} maxLength={METADATA_MAX_LENGTH[field]} value={values[field]}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
          className={`${inputClass} resize-y py-2 ${error ? 'border-sindoor-700' : 'border-ink-400'}`}
          onChange={(change) => setValues((current) => ({ ...current, [field]: change.target.value }))} />
        {error && <p id={`${id}-error`} className="text-sm font-medium text-sindoor-700">{error}</p>}
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {alert && (
        <ErrorMessage tone={alert.checkList ? 'unknown' : 'error'}>
          {alert.message}{' '}
          {alert.checkList && (
            <Link to="/admin/events" className={linkClass}>
              Check upcoming events
            </Link>
          )}
        </ErrorMessage>
      )}
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4">
        <Section title="Event">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {input('code', { autoComplete: 'off', spellCheck: false, translate: 'no' })}
            {input('category', { autoComplete: 'off', hint: 'For example concert, sports, theatre or conference.' })}
          </div>
          {input('name', { autoComplete: 'off' })}
        </Section>
        <Section title="When and where">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {input('startsAt', { type: 'datetime-local', hint: `Your local time${zone ? ` (${zone})` : ''}` })}
            {input('endsAt', { type: 'datetime-local', hint: 'Optional. Use your local time.' })}
          </div>
          {input('venue', { autoComplete: 'off' })}
        </Section>
        <Section title="Additional information (optional)">
          {textArea('description')}
          {textArea('accessibilityInfo')}
        </Section>
        <Section title="Tickets">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {input('price', {
              inputMode: 'decimal',
              autoComplete: 'off',
              placeholder: '1499.00',
              leading: <span className="font-semibold text-ink-600">₹</span>,
              inputClassName: 'tabular-nums',
              hint: 'Enter 0 for a free event.',
            })}
            {mode === 'create' &&
              input('seats', { type: 'number', inputMode: 'numeric', min: 0, step: 1, inputClassName: 'tabular-nums' })}
          </div>
          {mode === 'edit' && (
            <p className="text-sm text-ink-600">Seats are changed with Add seats on the Manage events page.</p>
          )}
        </Section>
      </fieldset>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link to="/admin/events" className={`${buttonClass('secondary')} min-h-12 text-[17px]`}>
          Cancel
        </Link>
        <Button type="submit" disabled={pending} className="min-h-12 text-[17px]">
          {pending ? pendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}
