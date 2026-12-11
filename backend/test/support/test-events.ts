import { randomUUID } from 'node:crypto';
import type { ClientBase } from 'pg';

export interface EventFixture {
  startsAt: Date;
  name?: string;
  venue?: string;
  category?: string;
  ticketPricePaise?: number;
  seatsAvailable?: number;
  capacity?: number;
}

/** An event as the API returns it. */
export interface ApiEvent {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPricePaise: number;
  seatsAvailable: number;
}

/**
 * Inserts an event directly, so tests can create past events and exact prices
 * the API may reject. Returns the event in the API's response shape.
 */
export async function insertEvent(client: ClientBase, fixture: EventFixture): Promise<ApiEvent> {
  const event = {
    code: `EVT-${randomUUID().slice(0, 12).toUpperCase()}`,
    name: fixture.name ?? 'Test Event',
    venue: fixture.venue ?? 'Test Venue',
    category: fixture.category ?? 'concert',
    ticketPricePaise: fixture.ticketPricePaise ?? 100000,
    seatsAvailable: fixture.seatsAvailable ?? 100,
  };
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO events
       (code, name, venue, category, starts_at, ticket_price_paise, capacity, seats_available)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      event.code,
      event.name,
      event.venue,
      event.category,
      fixture.startsAt,
      event.ticketPricePaise,
      fixture.capacity ?? event.seatsAvailable,
      event.seatsAvailable,
    ],
  );
  const [inserted] = rows;
  if (!inserted) {
    throw new Error('Seeding an event returned no row');
  }
  return { id: inserted.id, ...event, startsAt: fixture.startsAt.toISOString() };
}

/** Reads the seat inventory, including capacity, which the API never returns. */
export async function readInventory(
  client: ClientBase,
  eventId: string,
): Promise<{ capacity: number; seatsAvailable: number } | null> {
  const { rows } = await client.query<{ capacity: number; seatsAvailable: number }>(
    'SELECT capacity, seats_available AS "seatsAvailable" FROM events WHERE id = $1',
    [eventId],
  );
  return rows[0] ?? null;
}