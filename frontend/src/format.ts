const rupees = new Intl.NumberFormat('en-IN');
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const zoneName = new Intl.DateTimeFormat('en-IN', { timeZoneName: 'short' });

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

export function formatSeatsLeft(seats: number): string {
  if (seats === 0) return 'Sold out';
  return seats === 1 ? '1 seat left' : `${seats} seats left`;
}
