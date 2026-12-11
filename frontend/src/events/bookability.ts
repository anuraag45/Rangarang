import { useEffect, useState } from 'react';
import type { EventSummary } from '../api/types';

export type Bookability = 'open' | 'soldOut' | 'started';

/** Whether the event can be booked at `now` (ms since the epoch). The server re-checks every booking. */
export function bookabilityOf(event: EventSummary, now: number): Bookability {
  if (Date.parse(event.startsAt) <= now) return 'started';
  if (event.seatsAvailable === 0) return 'soldOut';
  return 'open';
}

/** setTimeout's largest delay; later starts are re-checked when it fires. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * The current time, re-read when the next of these events starts, so an event that
 * starts while the page is open stops being bookable without a reload.
 */
export function useNowUntilStarts(events: ReadonlyArray<{ startsAt: string }>): number {
  const [now, setNow] = useState(() => Date.now());
  const startTimes = events.map((event) => Date.parse(event.startsAt)).join(',');

  useEffect(() => {
    // Starts that `now` still treats as upcoming.
    const pending = startTimes
      .split(',')
      .filter(Boolean)
      .map(Number)
      .filter((start) => start > now);
    if (pending.length === 0) return;
    // Measure from the real current time, not `now`: time has passed since `now` was
    // read, and an event may already have started. Then the update happens at once.
    const delay = Math.max(0, Math.min(Math.min(...pending) - Date.now(), MAX_TIMEOUT_MS));
    const timer = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [startTimes, now]);

  return now;
}
