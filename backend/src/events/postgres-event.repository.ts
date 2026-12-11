import type { ClientBase, Pool } from 'pg';
import { EventCodeAlreadyExistsError } from './event-code-already-exists.error.js';
import type { Event, EventFilters, EventRepository, NewEvent } from './event.service.js';

/** The public event fields, named as the API returns them. */
const EVENT_COLUMNS = `id, code, name, venue, category,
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
         (code, name, venue, category, starts_at, ticket_price_paise, capacity, seats_available)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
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
}
