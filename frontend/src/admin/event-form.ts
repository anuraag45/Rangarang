import type { EventDetails, EventDetailsInput } from '../api/types';
import { MAX_DB_INTEGER, paiseFromRupees, rupeesText } from '../format';

export const EVENT_FORM_FIELDS = [
  'code', 'name', 'category', 'startsAt', 'endsAt', 'venue', 'description', 'accessibilityInfo', 'price', 'seats',
] as const;
export type EventFormField = (typeof EVENT_FORM_FIELDS)[number];
/** What the admin typed, exactly as the form shows it. */
export type EventFormValues = Record<EventFormField, string>;
export type EventFormErrors = Partial<Record<EventFormField, string>>;

export const EVENT_FORM_LABELS: Record<EventFormField, string> = {
  code: 'Code',
  name: 'Name',
  venue: 'Venue',
  category: 'Category',
  startsAt: 'Date and time',
  endsAt: 'End date and time',
  description: 'Description',
  accessibilityInfo: 'Accessibility information',
  price: 'Ticket price (₹)',
  seats: 'Seats available',
};

export const EMPTY_EVENT_FORM: EventFormValues = {
  code: '',
  name: '',
  venue: '',
  category: '',
  startsAt: '',
  endsAt: '',
  description: '',
  accessibilityInfo: '',
  price: '',
  seats: '',
};

/** An instant as a datetime-local value ("YYYY-MM-DDTHH:mm") in the viewer's time zone. */
export function localInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The edit form for an existing event. Seats are never edited here. */
export function formFromEvent(event: EventDetails): EventFormValues {
  return {
    code: event.code,
    name: event.name,
    venue: event.venue,
    category: event.category,
    startsAt: localInputValue(event.startsAt),
    endsAt: event.endsAt ? localInputValue(event.endsAt) : '',
    description: event.description ?? '',
    accessibilityInfo: event.accessibilityInfo ?? '',
    price: rupeesText(event.ticketPricePaise),
    seats: '',
  };
}

export const METADATA_MAX_LENGTH = { description: 5000, accessibilityInfo: 1000 } as const;
export const END_MUST_FOLLOW_START = 'End date and time must be later than the start.';

export interface EventFormResult {
  details: EventDetailsInput;
  /** Set only by the create form. */
  seatsAvailable: number | null;
}

const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;

function dateFromLocal(value: string): Date | null {
  if (!LOCAL_DATE_TIME.test(value)) return null;
  // A datetime-local value has no offset, so Date reads it in the viewer's time zone.
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/**
 * Checks the form and converts it to the API's format: trimmed text, the date and time
 * read in the viewer's time zone and sent as ISO, rupees as exact whole paise.
 */
export function readEventForm(
  values: EventFormValues,
  options: { withSeats: boolean; original?: EventDetails; now: number },
): { result: EventFormResult | null; errors: EventFormErrors } {
  const errors: EventFormErrors = {};
  const text = (field: 'code' | 'name' | 'venue' | 'category') => {
    const value = values[field].trim();
    if (!value) errors[field] = `${EVENT_FORM_LABELS[field]} is required.`;
    return value;
  };
  const code = text('code');
  const name = text('name');
  const venue = text('venue');
  const category = text('category');

  let startsAt = '';
  const local = values.startsAt.trim();
  const original = options.original;
  if (original && local === localInputValue(original.startsAt)) {
    // A minute-resolution input must not round an untouched instant.
    startsAt = original.startsAt;
  } else if (!local) {
    errors.startsAt = 'Date and time is required.';
  } else {
    const instant = dateFromLocal(local);
    if (!instant) {
      errors.startsAt = 'Date and time must be a valid date and time.';
    } else if (instant.getTime() <= options.now) {
      // A past event would never appear in Upcoming events again, so it couldn't be managed.
      errors.startsAt = 'Date and time must be in the future.';
    } else {
      startsAt = instant.toISOString();
    }
  }

  const previousEnd = original?.endsAt ?? null;
  const localEnd = values.endsAt.trim();
  const endChanged = localEnd !== (previousEnd ? localInputValue(previousEnd) : '');
  let endsAt = previousEnd;
  if (endChanged) {
    const instant = dateFromLocal(localEnd);
    endsAt = instant?.toISOString() ?? null;
    if (localEnd && !instant) errors.endsAt = 'Enter a valid end date and time.';
  }
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    errors.endsAt = END_MUST_FOLLOW_START;
  }

  const optionalText = (field: keyof typeof METADATA_MAX_LENGTH) => {
    const value = values[field].trim();
    const max = METADATA_MAX_LENGTH[field];
    if (value.length > max) errors[field] = `Enter ${max.toLocaleString('en-IN')} characters or fewer.`;
    if (value.includes('\u0000')) errors[field] = 'Remove the invalid null character.';
    return value || null;
  };
  const description = optionalText('description');
  const accessibilityInfo = optionalText('accessibilityInfo');

  let ticketPricePaise = 0;
  const price = values.price.trim();
  const paise = price ? paiseFromRupees(price) : null;
  if (!price) errors.price = 'Ticket price is required. Enter 0 for a free event.';
  else if (paise === null) errors.price = 'Ticket price must be an amount in rupees, such as 499 or 1499.50.';
  else if (paise > BigInt(MAX_DB_INTEGER)) errors.price = 'Ticket price is too large.';
  else ticketPricePaise = Number(paise);

  let seatsAvailable: number | null = null;
  if (options.withSeats) {
    const seats = values.seats.trim();
    if (!seats) errors.seats = 'Seats available is required.';
    else if (!/^\d+$/.test(seats)) errors.seats = 'Seats available must be a whole number of 0 or more.';
    else if (Number(seats) > MAX_DB_INTEGER) errors.seats = 'Seats available is too large.';
    else seatsAvailable = Number(seats);
  }

  if (Object.keys(errors).length > 0) return { result: null, errors };
  const details: EventDetailsInput = { code, name, venue, category, startsAt, ticketPricePaise };
  if (endChanged) details.endsAt = endsAt;
  if (description !== (original?.description ?? null)) details.description = description;
  if (accessibilityInfo !== (original?.accessibilityInfo ?? null)) details.accessibilityInfo = accessibilityInfo;
  return { result: { details, seatsAvailable }, errors };
}
