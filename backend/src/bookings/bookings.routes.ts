import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { eventIdFrom } from '../events/event-id.js';
import { EventNotFoundError } from '../events/event-not-found.error.js';
import { errorBody, validationFailedBody } from '../http/error-body.js';
import { wholeNumber } from '../http/validation.js';
import type { BookingService } from './booking.service.js';
import { EventAlreadyStartedError } from './event-already-started.error.js';
import { InsufficientSeatsError } from './insufficient-seats.error.js';

/** Only the quantity comes from the caller; any other field is stripped. */
const bookingSchema = z.object(
  { tickets: wholeNumber('tickets', 'tickets', 1) },
  { error: 'request body must be a JSON object' },
);

/** Sends the response for a known booking error. Returns false for anything else. */
function sendBookingError(res: Response, error: unknown): boolean {
  if (error instanceof EventNotFoundError) {
    res.status(404).json(errorBody('EVENT_NOT_FOUND', error.message));
  } else if (error instanceof InsufficientSeatsError) {
    res.status(409).json(errorBody('INSUFFICIENT_SEATS', error.message));
  } else if (error instanceof EventAlreadyStartedError) {
    res.status(409).json(errorBody('EVENT_ALREADY_STARTED', error.message));
  } else {
    return false;
  }
  return true;
}

/** HTTP adapter for bookings. Every route requires a signed-in caller. */
export function createBookingsRouter(bookingService: BookingService, authenticate: RequestHandler): Router {
  const router = Router();

  router.post('/events/:id/book', authenticate, async (req, res) => {
    try {
      const eventId = eventIdFrom(req.params.id);
      const parsed = bookingSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json(validationFailedBody(parsed.error));
        return;
      }
      // The booker is always the verified caller, never a value from the request.
      const caller = res.locals.auth;
      if (!caller) {
        throw new Error('authenticate must run before booking routes');
      }
      res.status(201).json(await bookingService.book(caller.id, eventId, parsed.data.tickets));
    } catch (error) {
      if (!sendBookingError(res, error)) throw error;
    }
  });

  return router;
}
