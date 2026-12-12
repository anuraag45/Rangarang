/** Raised when cancelling a booking that is already cancelled. */
export class BookingAlreadyCancelledError extends Error {
  constructor() {
    super('Booking is already cancelled');
    this.name = 'BookingAlreadyCancelledError';
  }
}
