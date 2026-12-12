export const INVALID_EVENT_END_TIME = 'endsAt must be later than startsAt';

export class InvalidEventEndTimeError extends Error {
  constructor() {
    super(INVALID_EVENT_END_TIME);
  }
}
