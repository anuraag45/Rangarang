import type { ClientBase, Pool } from 'pg';
import { INT4_MAX, isCheckViolation, isForeignKeyViolation, isUniqueViolation } from '../db/postgres.js';
import { EventCodeAlreadyExistsError } from './event-code-already-exists.error.js';
import { EventHasBookingsError } from './event-has-bookings.error.js';
import { EventNotFoundError } from './event-not-found.error.js';
import type {
  Event,
  EventDetails,
  EventFilters,
  EventRepository,
  EventWithDetails,
  NewEvent,
} from './event.service.js';
import { InvalidEventEndTimeError } from './invalid-event-end-time.error.js';
import { SeatCapacityExceededError } from './seat-capacity-exceeded.error.js';

const EVENT_CODE_CONSTRAINT = 'events_code_key';
const BOOKING_EVENT_FOREIGN_KEY = 'bookings_event_id_fkey';
const EVENT_END_TIME_CONSTRAINT = 'events_end_after_start';

/** The public event fields, named as the API returns them. */
export const EVENT_COLUMNS = `id, code, name, venue, category,
  starts_at          AS "startsAt",
  ticket_price_paise AS "ticketPricePaise",
  seats_available    AS "seatsAvailable"`;

/** Makes %, _ and \ match themselves in a LIKE pattern. */
function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

/** Stores events in the PostgreSQL events table. */
export class PostgresEventRepository implements EventRepository {
  constructor(private readonly db: ClientBase | Pool) {}

  async create(event: NewEvent): Promise<Event> {
    // ON CONFLICT avoids raising an error, so a caller's open transaction stays usable.
    const { rows } = await this.db.query<Event>(
      `INSERT INTO events
         (code, name, venue, category, starts_at, ticket_price_paise, capacity, seats_available,
          description, ends_at, accessibility_info)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (code) DO NOTHING
       RETURNING ${EVENT_COLUMNS}`,
      [
        event.code,
        event.name,
        event.venue,
        event.category,
        event.startsAt,
        event.ticketPricePaise,
        event.capacity,
        event.seatsAvailable,
        event.description ?? null,
        event.endsAt ?? null,
        event.accessibilityInfo ?? null,
      ],
    );
    const [created] = rows;
    if (!created) {
      throw new EventCodeAlreadyExistsError();
    }
    return created;
  }

  async findUpcoming(filters: EventFilters): Promise<Event[]> {
    // Only these fixed SQL fragments are ever added; user input travels as parameters.
    const conditions = ['starts_at > now()'];
    const values: unknown[] = [];
    const where = (fragment: (placeholder: string) => string, value: unknown) => {
      values.push(value);
      conditions.push(fragment(`$${values.length}`));
    };

    if (filters.name !== undefined) {
      where((p) => `name ILIKE ${p} ESCAPE '\\'`, `%${escapeLikePattern(filters.name)}%`);
    }
    if (filters.venue !== undefined) {
      where((p) => `venue ILIKE ${p} ESCAPE '\\'`, `%${escapeLikePattern(filters.venue)}%`);
    }
    if (filters.category !== undefined) {
      where((p) => `lower(category) = lower(${p})`, filters.category);
    }
    if (filters.from !== undefined) {
      where((p) => `starts_at >= ${p}`, filters.from);
    }
    if (filters.to !== undefined) {
      where((p) => `starts_at <= ${p}`, filters.to);
    }
    if (filters.minPricePaise !== undefined) {
      where((p) => `ticket_price_paise >= ${p}`, filters.minPricePaise);
    }
    if (filters.maxPricePaise !== undefined) {
      where((p) => `ticket_price_paise <= ${p}`, filters.maxPricePaise);
    }

    const { rows } = await this.db.query<Event>(
      `SELECT ${EVENT_COLUMNS}
       FROM events
       WHERE ${conditions.join(' AND ')}
       ORDER BY starts_at ASC, id ASC`,
      values,
    );
    return rows;
  }

  async findById(id: string): Promise<EventWithDetails> {
    const { rows: [event] } = await this.db.query<EventWithDetails>(
      `SELECT ${EVENT_COLUMNS}, description, ends_at AS "endsAt", accessibility_info AS "accessibilityInfo"
       FROM events WHERE id = $1`,
      [id],
    );
    if (!event) throw new EventNotFoundError();
    return event;
  }

  async update(id: string, details: EventDetails): Promise<Event> {
    // NOT EXISTS skips a duplicate code without raising an error. The unique
    // constraint still decides races, which surface as a 23505 below.
    let rows: Event[];
    try {
      ({ rows } = await this.db.query<Event>(
        `UPDATE events
         SET code = $2, name = $3, venue = $4, category = $5,
             starts_at = $6, ticket_price_paise = $7,
             description = CASE WHEN $8 THEN $9 ELSE description END,
             ends_at = CASE WHEN $10 THEN $11 ELSE ends_at END,
             accessibility_info = CASE WHEN $12 THEN $13 ELSE accessibility_info END
         WHERE id = $1
           AND NOT EXISTS (SELECT 1 FROM events other WHERE other.code = $2 AND other.id <> $1)
         RETURNING ${EVENT_COLUMNS}`,
        [
          id,
          details.code,
          details.name,
          details.venue,
          details.category,
          details.startsAt,
          details.ticketPricePaise,
          // Omission preserves the live value. An explicit null clears it.
          details.description !== undefined, details.description ?? null,
          details.endsAt !== undefined, details.endsAt ?? null,
          details.accessibilityInfo !== undefined, details.accessibilityInfo ?? null,
        ],
      ));
    } catch (error) {
      if (isUniqueViolation(error, EVENT_CODE_CONSTRAINT)) {
        throw new EventCodeAlreadyExistsError();
      }
      if (isCheckViolation(error, EVENT_END_TIME_CONSTRAINT)) {
        throw new InvalidEventEndTimeError();
      }
      throw error;
    }
    const [updated] = rows;
    if (updated) {
      return updated;
    }
    throw (await this.exists(id)) ? new EventCodeAlreadyExistsError() : new EventNotFoundError();
  }

  async delete(id: string): Promise<void> {
    // NOT EXISTS skips a booked event without raising an error. A booking committed
    // while this statement waits is still caught by the foreign key, below.
    let rowCount: number | null;
    try {
      ({ rowCount } = await this.db.query(
        `DELETE FROM events
         WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM bookings WHERE event_id = $1)
         RETURNING id`,
        [id],
      ));
    } catch (error) {
      if (isForeignKeyViolation(error, BOOKING_EVENT_FOREIGN_KEY)) {
        throw new EventHasBookingsError();
      }
      throw error;
    }
    if (rowCount === 0) {
      throw (await this.exists(id)) ? new EventHasBookingsError() : new EventNotFoundError();
    }
  }

  async addSeats(id: string, seats: number): Promise<Event> {
    // One statement: the row lock and the WHERE re-check make concurrent additions safe,
    // and the capacity guard stops integer overflow before it can raise an error.
    const { rows } = await this.db.query<Event>(
      `UPDATE events
       SET capacity = capacity + $2, seats_available = seats_available + $2
       WHERE id = $1 AND capacity <= ${INT4_MAX} - $2::integer
       RETURNING ${EVENT_COLUMNS}`,
      [id, seats],
    );
    const [updated] = rows;
    if (updated) {
      return updated;
    }
    throw (await this.exists(id)) ? new SeatCapacityExceededError() : new EventNotFoundError();
  }

  /** Used after a conditional update matched no row, to tell why. */
  private async exists(id: string): Promise<boolean> {
    const { rowCount } = await this.db.query('SELECT 1 FROM events WHERE id = $1', [id]);
    return rowCount !== 0;
  }
}
