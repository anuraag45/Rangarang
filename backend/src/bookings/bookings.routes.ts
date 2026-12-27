import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { isPositiveBigintId } from '../db/postgres.js';
import { eventIdFrom } from '../events/event-id.js';
import { EventNotFoundError } from '../events/event-not-found.error.js';
import { errorBody, validationFailedBody } from '../http/error-body.js';
import { wholeNumber } from '../http/validation.js';
import { BookingAlreadyCancelledError } from './booking-already-cancelled.error.js';
import { BookingNotFoundError } from './booking-not-found.error.js';
import type { BookingService } from './booking.service.js';
import { EventAlreadyStartedError } from './event-already-started.error.js';
import { InsufficientSeatsError } from './insufficient-seats.error.js';

/** Only the quantity comes from the caller; any other field is stripped. */
const bookingSchema = z.object(
  { tickets: wholeNumber('tickets', 'tickets', 1) },
  { error: 'request body must be a JSON object' },
);

/** Malformed text cannot name a booking, so it gets the same 404 as a missing one. */
function bookingIdFrom(value: string): string {
  if (!isPositiveBigintId(value)) {
    throw new BookingNotFoundError();
  }
  return value;
}

/** The verified caller's id. Identity never comes from the request. */
function callerIdFrom(res: Response): string {
  const caller = res.locals.auth;
  if (!caller) {
    throw new Error('authenticate must run before booking routes');
  }
  return caller.id;
}

/** Sends the response for a known booking error. Returns false for anything else. */
function sendBookingError(res: Response, error: unknown): boolean {
  if (error instanceof EventNotFoundError) {
    res.status(404).json(errorBody('EVENT_NOT_FOUND', error.message));
  } else if (error instanceof BookingNotFoundError) {
    res.status(404).json(errorBody('BOOKING_NOT_FOUND', error.message));
  } else if (error instanceof BookingAlreadyCancelledError) {
    res.status(409).json(errorBody('BOOKING_ALREADY_CANCELLED', error.message));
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
      const booking = await bookingService.book(callerIdFrom(res), eventId, parsed.data.tickets);
      res.status(201).json(booking);
    } catch (error) {
      if (!sendBookingError(res, error)) throw error;
    }
  });

  router.get('/bookings/me', authenticate, async (_req, res) => {
    res.status(200).json(await bookingService.history(callerIdFrom(res)));
  });

  router.get('/bookings/:id/ticket', authenticate, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const ticket = await bookingService.ticket(callerIdFrom(res), bookingIdFrom(req.params.id));
      res.status(200).json(ticket);
    } catch (error) {
      // PostgreSQL constraint errors can contain the QR identifier in their details.
      if (!sendBookingError(res, error)) {
        res.status(500).json(errorBody('TICKET_UNAVAILABLE', 'Could not load the ticket. Try again.'));
      }
    }
  });

  router.post('/bookings/:id/cancel', authenticate, async (req, res) => {
    try {
      const bookingId = bookingIdFrom(req.params.id);
      res.status(200).json(await bookingService.cancel(callerIdFrom(res), bookingId));
    } catch (error) {
      if (!sendBookingError(res, error)) throw error;
    }
  });

  return router;
}
