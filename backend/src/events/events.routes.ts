import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth/auth.middleware.js';
import { errorBody, validationFailedBody } from '../http/error-body.js';
import { EventCodeAlreadyExistsError } from './event-code-already-exists.error.js';
import type { EventService } from './event.service.js';

/** Largest value a PostgreSQL integer column can hold. */
const INT4_MAX = 2_147_483_647;

function requiredText(field: string) {
  return z
    .string({ error: `${field} is required` })
    .trim()
    .min(1, { error: `${field} must not be blank` });
}

function wholeNumber(field: string, unit: string) {
  return z
    .int({ error: `${field} must be a whole number of ${unit}` })
    .min(0, { error: `${field} must not be negative` })
    .max(INT4_MAX, { error: `${field} is too large` });
}

/** Shape of a valid event. Unknown fields are stripped; zero price and zero seats are allowed. */
const eventSchema = z.object(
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
  },
  { error: 'request body must be a JSON object' },
);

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

  router.post('/', authenticate, requireRole('admin'), async (req, res) => {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationFailedBody(parsed.error));
      return;
    }

    try {
      const event = await eventService.create(parsed.data);
      res.status(201).json(event);
    } catch (error) {
      if (error instanceof EventCodeAlreadyExistsError) {
        res.status(409).json(errorBody('EVENT_CODE_ALREADY_EXISTS', error.message));
        return;
      }
      throw error;
    }
  });

  return router;
}
