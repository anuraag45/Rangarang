import type { BookingHistoryItem } from '../api/types';

/** The PDF's rule: only a confirmed booking can be cancelled, and only before its event starts. */
export function canCancel(booking: BookingHistoryItem, now: number): boolean {
  return booking.status === 'confirmed' && Date.parse(booking.event.startsAt) > now;
}

export function ticketsLabel(tickets: number): string {
  return tickets === 1 ? '1 ticket' : `${tickets} tickets`;
}
