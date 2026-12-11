/** Raised when deleting an event that bookings still refer to. */
export class EventHasBookingsError extends Error {
  constructor() {
    super('Event has bookings and cannot be deleted');
    this.name = 'EventHasBookingsError';
  }
}
