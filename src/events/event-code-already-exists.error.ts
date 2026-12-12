/** Raised when an event uses a code that another event already has. */
export class EventCodeAlreadyExistsError extends Error {
  constructor() {
    super('Event code is already in use');
    this.name = 'EventCodeAlreadyExistsError';
  }
}
