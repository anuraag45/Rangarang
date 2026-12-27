const rupees = new Intl.NumberFormat('en-IN');
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const zoneName = new Intl.DateTimeFormat('en-IN', { timeZoneName: 'short' });
const stubParts = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const stubTime = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' });

/** The pieces of a date stub, in the viewer's time zone like formatDateTime: "Sun", "15", "Mar", "7:30 pm". */
export function dateParts(iso: string): { weekday: string; day: string; month: string; time: string } {
  const date = new Date(iso);
  const part = (type: Intl.DateTimeFormatPartTypes) => stubParts.formatToParts(date).find((p) => p.type === type)?.value ?? '';
  return { weekday: part('weekday'), day: part('day'), month: part('month'), time: stubTime.format(date) };
}

/** Formats whole paise exactly, using BigInt, e.g. 149950 -> "₹1,499.50". */
export function formatPaise(paise: number | string): string {
  const amount = BigInt(paise);
  const paisepart = (amount % 100n).toString().padStart(2, '0');
  return `₹${rupees.format(amount / 100n)}.${paisepart}`;
}

/** The instant in the viewer's time zone, e.g. "15 Mar 2030, 7:30 pm IST". */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  const zone = zoneName.formatToParts(date).find((part) => part.type === 'timeZoneName')?.value;
  return zone ? `${dateTime.format(date)} ${zone}` : dateTime.format(date);
}

/** Largest value the API accepts for a price or seat count, the PostgreSQL integer limit. */
export const MAX_DB_INTEGER = 2_147_483_647;

/** Rupee text such as "1499.99" as exact whole paise (149999n), or null if it isn't an amount. */
export function paiseFromRupees(text: string): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
}

/** Whole paise as plain rupee text for a form field, e.g. 149900 -> "1499.00". */
export function rupeesText(paise: number): string {
  const amount = BigInt(paise);
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}

export function formatSeatsLeft(seats: number): string {
  if (seats === 0) return 'Sold out';
  return seats === 1 ? '1 seat left' : `${seats} seats left`;
}
