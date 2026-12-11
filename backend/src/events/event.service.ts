export interface EventInput {
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAt: Date;
  ticketPricePaise: number;
  seatsAvailable: number;
}

export interface NewEvent extends EventInput {
  capacity: number;
}

/** The fields of an event that are sent to clients. */
export interface Event extends EventInput {
  id: string;
}

/** Optional search filters. Every filter that is present must match. */
export interface EventFilters {
  name?: string;
  venue?: string;
  category?: string;
  from?: Date;
  to?: Date;
  minPricePaise?: number;
  maxPricePaise?: number;
}

export interface EventRepository {
  create(event: NewEvent): Promise<Event>;
  /** Events that have not started yet, earliest first. */
  findUpcoming(filters: EventFilters): Promise<Event[]>;
}

/** Applies the event rules. Knows nothing about HTTP or PostgreSQL. */
export class EventService {
  constructor(private readonly events: EventRepository) {}

  /** A new event starts with every seat available, so capacity equals seatsAvailable. */
  create(input: EventInput): Promise<Event> {
    return this.events.create({ ...input, capacity: input.seatsAvailable });
  }

  /** Lists upcoming events. Listing passes no filters; search passes the caller's filters. */
  listUpcoming(filters: EventFilters = {}): Promise<Event[]> {
    return this.events.findUpcoming(filters);
  }
}
