import type { EventSearchQuery } from '../api/types';

/** Largest value the API accepts for a price, the PostgreSQL integer limit. */
const MAX_PAISE = 2_147_483_647n;

export const FILTER_FIELDS = ['name', 'venue', 'category', 'from', 'to', 'minPrice', 'maxPrice'] as const;
export type FilterField = (typeof FILTER_FIELDS)[number];

/** What the user typed, exactly as it appears in the form and the URL. */
export type FilterValues = Record<FilterField, string>;
export type FilterErrors = Partial<Record<FilterField, string>>;

export const NO_FILTERS: FilterValues = {
  name: '',
  venue: '',
  category: '',
  from: '',
  to: '',
  minPrice: '',
  maxPrice: '',
};

export const FILTER_LABELS: Record<FilterField, string> = {
  name: 'Name',
  venue: 'Venue',
  category: 'Category',
  from: 'From date',
  to: 'To date',
  minPrice: 'Min price (₹)',
  maxPrice: 'Max price (₹)',
};

/** The form values a URL describes. Missing parameters are blank. */
export function filtersFromUrl(params: URLSearchParams): FilterValues {
  const values = { ...NO_FILTERS };
  for (const field of FILTER_FIELDS) values[field] = params.get(field) ?? '';
  return values;
}

/** The URL for a set of filters: trimmed, with blank filters left out. */
export function urlFromFilters(values: FilterValues): URLSearchParams {
  const params = new URLSearchParams();
  for (const field of FILTER_FIELDS) {
    const value = values[field].trim();
    if (value) params.set(field, value);
  }
  return params;
}

/** Rupee text such as "1499.99" as exact whole paise ("149999"), or null if it isn't an amount. */
function paiseFrom(rupees: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(rupees);
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

/** A YYYY-MM-DD calendar date as a local Date at the given time, or null if no such date exists. */
function localDate(text: string, hours: number, minutes: number, seconds: number, ms: number): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(hours, minutes, seconds, ms);
  const exists = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return exists ? date : null;
}

/**
 * Turns form values into the API's search query. Text is trimmed and blanks omitted;
 * rupees become whole paise (zero included); dates become the start of the From day and
 * the last millisecond of the To day in the viewer's time zone, so both days are included.
 */
export function toSearchQuery(values: FilterValues): { query: EventSearchQuery; errors: FilterErrors } {
  const query: EventSearchQuery = {};
  const errors: FilterErrors = {};
  const trimmed = Object.fromEntries(FILTER_FIELDS.map((field) => [field, values[field].trim()])) as FilterValues;

  for (const field of ['name', 'venue', 'category'] as const) {
    if (trimmed[field]) query[field] = trimmed[field];
  }

  if (trimmed.from) {
    const from = localDate(trimmed.from, 0, 0, 0, 0);
    if (from) query.from = from.toISOString();
    else errors.from = 'From date must be a valid date.';
  }
  if (trimmed.to) {
    const to = localDate(trimmed.to, 23, 59, 59, 999);
    if (to) query.to = to.toISOString();
    else errors.to = 'To date must be a valid date.';
  }
  if (query.from && query.to && trimmed.to < trimmed.from) {
    errors.to = 'To date must be on or after From date.';
  }

  const prices: Partial<Record<'minPrice' | 'maxPrice', bigint>> = {};
  for (const [field, name, key] of [
    ['minPrice', 'Min price', 'minPricePaise'],
    ['maxPrice', 'Max price', 'maxPricePaise'],
  ] as const) {
    if (!trimmed[field]) continue;
    const paise = paiseFrom(trimmed[field]);
    if (paise === null) {
      errors[field] = `${name} must be an amount in rupees, such as 499 or 1499.50.`;
    } else if (paise > MAX_PAISE) {
      errors[field] = `${name} is too large.`;
    } else {
      prices[field] = paise;
      query[key] = paise.toString();
    }
  }
  if (prices.minPrice !== undefined && prices.maxPrice !== undefined && prices.maxPrice < prices.minPrice) {
    errors.maxPrice = 'Max price must be at least Min price.';
  }

  return { query, errors };
}

export function hasErrors(errors: FilterErrors): boolean {
  return Object.keys(errors).length > 0;
}

export function isFiltered(query: EventSearchQuery): boolean {
  return Object.keys(query).length > 0;
}
