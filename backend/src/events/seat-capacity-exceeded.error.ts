/** Raised when adding seats would push capacity past what the database can store. */
export class SeatCapacityExceededError extends Error {
  constructor() {
    super('Adding these seats would exceed the maximum capacity');
    this.name = 'SeatCapacityExceededError';
  }
}
