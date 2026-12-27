import type { BookingHistoryItem, BookingStatus } from '../bookings/booking.service.js';
import type { TicketIdentifier } from '../bookings/ticket-identifier.js';

export interface CheckInTicket {
  reference: string;
  event: BookingHistoryItem['event'];
  tickets: number;
  bookingStatus: BookingStatus;
  attendance: { checkedInAt: Date; checkedInBy: string } | null;
}

export interface CheckInResult {
  outcome: 'checked_in' | 'already_checked_in' | 'cancelled';
  ticket: CheckInTicket;
}

export interface CheckInRepository {
  lookup(identifier: TicketIdentifier): Promise<CheckInTicket | null>;
  admit(bookingId: string, adminId: string): Promise<CheckInResult | null>;
}
