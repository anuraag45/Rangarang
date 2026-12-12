interface EventFields {
  code: string;
  name: string;
  venue: string;
  category: string;
  startsAt: Date;
  ticketPricePaise: number;
  seatsAvailable: number;
}

interface EventMetadata {
  description: string | null;
  endsAt: Date | null;
  accessibilityInfo: string | null;
}

export type EventInput = EventFields & Partial<EventMetadata>;

export interface NewEvent extends EventInput {
  capacity: number;
}

/** The fields an update may change. Seat inventory changes only through dedicated operations. */
export type EventDetails = Omit<EventInput, 'seatsAvailable'>;

/** The fields of an event that are sent to clients. */
export interface Event extends EventFields {
  id: string;
}

export interface EventWithDetails extends Event, EventMetadata {}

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
  /** Throws EventNotFoundError. Includes events that have started. */
  findById(id: string): Promise<EventWithDetails>;
  /** Throws EventNotFoundError or EventCodeAlreadyExistsError. */
  update(id: string, details: EventDetails): Promise<Event>;
  /** Throws EventNotFoundError or EventHasBookingsError. */
  delete(id: string): Promise<void>;
  /** Adds to capacity and seats available together. Throws EventNotFoundError or SeatCapacityExceededError. */
  addSeats(id: string, seats: number): Promise<Event>;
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

  getDetails(id: string): Promise<EventWithDetails> {
    return this.events.findById(id);
  }

  update(id: string, details: EventDetails): Promise<Event> {
    return this.events.update(id, details);
  }

  delete(id: string): Promise<void> {
    return this.events.delete(id);
  }

  /** Booked seats (capacity minus seats available) stay the same. */
  addSeats(id: string, seats: number): Promise<Event> {
    return this.events.addSeats(id, seats);
  }
}
