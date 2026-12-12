/** Raised for a booking that does not exist or belongs to someone else; callers cannot tell which. */
export class BookingNotFoundError extends Error {
  constructor() {
    super('Booking not found');
    this.name = 'BookingNotFoundError';
  }
}
