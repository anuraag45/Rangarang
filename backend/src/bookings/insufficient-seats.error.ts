/** Raised when an event has fewer seats available than were requested. */
export class InsufficientSeatsError extends Error {
  constructor() {
    super('Not enough seats are available');
    this.name = 'InsufficientSeatsError';
  }
}
