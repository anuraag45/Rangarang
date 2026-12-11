import type { ClientBase, Pool } from 'pg';
import { EventCodeAlreadyExistsError } from './event-code-already-exists.error.js';
import type { Event, EventRepository, NewEvent } from './event.service.js';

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
       RETURNING id, code, name, venue, category,
                 starts_at          AS "startsAt",
                 ticket_price_paise AS "ticketPricePaise",
                 seats_available    AS "seatsAvailable"`,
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
}
