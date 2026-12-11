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

export interface EventRepository {
  create(event: NewEvent): Promise<Event>;
}

/** Applies the event rules. Knows nothing about HTTP or PostgreSQL. */
export class EventService {
  constructor(private readonly events: EventRepository) {}

  /** A new event starts with every seat available, so capacity equals seatsAvailable. */
  create(input: EventInput): Promise<Event> {
    return this.events.create({ ...input, capacity: input.seatsAvailable });
  }
}
