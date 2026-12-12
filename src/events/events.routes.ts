import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth/auth.middleware.js';
import { INT4_MAX } from '../db/postgres.js';
import { errorBody, validationFailedBody } from '../http/error-body.js';
import { wholeNumber } from '../http/validation.js';
import { EventCodeAlreadyExistsError } from './event-code-already-exists.error.js';
import { EventHasBookingsError } from './event-has-bookings.error.js';
import { eventIdFrom } from './event-id.js';
import { EventNotFoundError } from './event-not-found.error.js';
import type { EventInput, EventService } from './event.service.js';
import { INVALID_EVENT_END_TIME, InvalidEventEndTimeError } from './invalid-event-end-time.error.js';
import { SeatCapacityExceededError } from './seat-capacity-exceeded.error.js';

function requiredText(field: string) {
  return z
    .string({ error: `${field} is required` })
    .trim()
    .min(1, { error: `${field} must not be blank` });
}

function optionalMetadataText(field: string, maxLength: number) {
  return requiredText(field)
    .max(maxLength, { error: `${field} must be at most ${maxLength} characters` })
    .refine((value) => !value.includes('\u0000'), { error: `${field} must not contain a null character` })
    .nullish();
}

const validEndTime = ({ startsAt, endsAt }: Pick<EventInput, 'startsAt' | 'endsAt'>) =>
  endsAt == null || endsAt > startsAt;

const endTimeIssue = { error: INVALID_EVENT_END_TIME, path: ['endsAt'] };

/** Shape of a valid event. Unknown fields are stripped; zero price and zero seats are allowed. */
const eventFields = z.object(
  {
    code: requiredText('code'),
    name: requiredText('name'),
    venue: requiredText('venue'),
    category: requiredText('category'),
    startsAt: z
      .iso.datetime({
        offset: true,
        error: 'startsAt must be an ISO 8601 date-time with a time zone',
      })
      .transform((value) => new Date(value)),
    ticketPricePaise: wholeNumber('ticketPricePaise', 'paise'),
    seatsAvailable: wholeNumber('seatsAvailable', 'seats'),
    description: optionalMetadataText('description', 5000),
    endsAt: optionalDateTime('endsAt').nullable(),
    accessibilityInfo: optionalMetadataText('accessibilityInfo', 1000),
  },
  { error: 'request body must be a JSON object' },
);

const eventSchema = eventFields.refine(validEndTime, endTimeIssue);

/** Seat fields are stripped, and omitted metadata stays as stored. */
const eventDetailsSchema = eventFields.omit({ seatsAvailable: true }).refine(validEndTime, endTimeIssue);

const addSeatsSchema = z.object(
  { seats: wholeNumber('seats', 'seats', 1) },
  { error: 'request body must be a JSON object' },
);


/** Sends the response for a known event error. Returns false for anything else. */
function sendEventError(res: Response, error: unknown): boolean {
  if (error instanceof EventNotFoundError) {
    res.status(404).json(errorBody('EVENT_NOT_FOUND', error.message));
  } else if (error instanceof EventCodeAlreadyExistsError) {
    res.status(409).json(errorBody('EVENT_CODE_ALREADY_EXISTS', error.message));
  } else if (error instanceof SeatCapacityExceededError) {
    res.status(409).json(errorBody('SEAT_CAPACITY_EXCEEDED', error.message));
  } else if (error instanceof EventHasBookingsError) {
    res.status(409).json(errorBody('EVENT_HAS_BOOKINGS', error.message));
  } else if (error instanceof InvalidEventEndTimeError) {
    res.status(400).json(errorBody('VALIDATION_FAILED', error.message));
  } else {
    return false;
  }
  return true;
}

function optionalSearchText(field: string) {
  return z
    .string({ error: `${field} must be a single text value` })
    .trim()
    .min(1, { error: `${field} must not be blank` })
    .optional();
}

function optionalDateTime(field: string) {
  return z
    .iso.datetime({ offset: true, error: `${field} must be an ISO 8601 date-time with a time zone` })
    .transform((value) => new Date(value))
    .optional();
}

/** Query values arrive as text, so digits are checked before converting to a number. */
function optionalPricePaise(field: string) {
  return z
    .string({ error: `${field} must be a whole number of paise` })
    .regex(/^\d+$/, { error: `${field} must be a whole number of paise` })
    .transform(Number)
    .pipe(z.int().max(INT4_MAX, { error: `${field} is too large` }))
    .optional();
}

/** Search query. Absent filters are ignored; unknown parameters are stripped. */
const searchSchema = z
  .object({
    name: optionalSearchText('name'),
    venue: optionalSearchText('venue'),
    category: optionalSearchText('category'),
    from: optionalDateTime('from'),
    to: optionalDateTime('to'),
    minPricePaise: optionalPricePaise('minPricePaise'),
    maxPricePaise: optionalPricePaise('maxPricePaise'),
  })
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
    error: 'from must not be after to',
    path: ['from'],
  })
  .refine(
    (q) =>
      q.minPricePaise === undefined ||
      q.maxPricePaise === undefined ||
      q.minPricePaise <= q.maxPricePaise,
    { error: 'minPricePaise must not be greater than maxPricePaise', path: ['minPricePaise'] },
  );


/** HTTP adapter for events. Every route requires a signed-in caller. */
export function createEventsRouter(eventService: EventService, authenticate: RequestHandler): Router {
  const router = Router();

  router.get('/', authenticate, async (_req, res) => {
    res.status(200).json(await eventService.listUpcoming());
  });

  // Registered as a fixed path, so a later "/:id" route cannot capture "search".
  router.get('/search', authenticate, async (req, res) => {
    const parsed = searchSchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json(validationFailedBody(parsed.error));
      return;
    }
    res.status(200).json(await eventService.listUpcoming(parsed.data));
  });

  router.get('/:id', authenticate, async (req, res) => {
    try {
      res.status(200).json(await eventService.getDetails(eventIdFrom(req.params.id)));
    } catch (error) {
      if (!sendEventError(res, error)) throw error;
    }
  });

  router.post('/', authenticate, requireRole('admin'), async (req, res) => {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationFailedBody(parsed.error));
      return;
    }

    try {
      res.status(201).json(await eventService.create(parsed.data));
    } catch (error) {
      if (!sendEventError(res, error)) throw error;
    }
  });

  router.put('/:id', authenticate, requireRole('admin'), async (req, res) => {
    try {
      const id = eventIdFrom(req.params.id);
      const parsed = eventDetailsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationFailedBody(parsed.error));
        return;
      }
      res.status(200).json(await eventService.update(id, parsed.data));
    } catch (error) {
      if (!sendEventError(res, error)) throw error;
    }
  });

  router.delete('/:id', authenticate, requireRole('admin'), async (req, res) => {
    try {
      await eventService.delete(eventIdFrom(req.params.id));
      res.status(204).end();
    } catch (error) {
      if (!sendEventError(res, error)) throw error;
    }
  });

  router.post('/:id/add-seats', authenticate, requireRole('admin'), async (req, res) => {
    try {
      const id = eventIdFrom(req.params.id);
      const parsed = addSeatsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationFailedBody(parsed.error));
        return;
      }
      res.status(200).json(await eventService.addSeats(id, parsed.data.seats));
    } catch (error) {
      if (!sendEventError(res, error)) throw error;
    }
  });

  return router;
}
