import { isPositiveBigintId } from '../db/postgres.js';
import { EventNotFoundError } from './event-not-found.error.js';

/** Returns the id unchanged, or throws EventNotFoundError: malformed text cannot name an event. */
export function eventIdFrom(value: string): string {
  if (!isPositiveBigintId(value)) {
    throw new EventNotFoundError();
  }
  return value;
}
