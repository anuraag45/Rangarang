/** Raised when booking an event whose start time has passed. */
export class EventAlreadyStartedError extends Error {
  constructor() {
    super('This event has already started');
    this.name = 'EventAlreadyStartedError';
  }
}
