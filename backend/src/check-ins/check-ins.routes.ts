import { json, Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth/auth.middleware.js';
import { bookingIdFromReference, parseTicketIdentifier } from '../bookings/ticket-identifier.js';
import { errorBody } from '../http/error-body.js';
import type { CheckInRepository } from './check-in.repository.js';

const identifierText = z.string().trim().min(1).max(64);
const lookupSchema = z.object({ identifier: identifierText });
const admitSchema = z.object({ reference: identifierText });

function invalidTicket(res: Response, status: 400 | 404) {
  return res.status(status).json(errorBody('INVALID_TICKET', 'Invalid ticket.'));
}

function unavailable(res: Response) {
  // Database or parser errors can contain QR input. Use a fixed message instead of logging those errors.
  return res.status(500).json(errorBody('CHECK_IN_UNAVAILABLE', 'Could not complete the request. Try again.'));
}

export function createCheckInsRouter(repository: CheckInRepository, authenticate: RequestHandler): Router {
  const router = Router();
  const parseJson = json({ limit: '1kb' });
  router.use(authenticate, requireRole('admin'), (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    parseJson(req, res, (error) => {
      if (error) invalidTicket(res, 400);
      else next();
    });
  });

  router.post('/lookup', async (req, res) => {
    const body = lookupSchema.safeParse(req.body);
    const identifier = body.success ? parseTicketIdentifier(body.data.identifier) : null;
    if (!identifier) return invalidTicket(res, 400);
    try {
      const ticket = await repository.lookup(identifier);
      return ticket ? res.status(200).json(ticket) : invalidTicket(res, 404);
    } catch {
      return unavailable(res);
    }
  });

  router.post('/', async (req, res) => {
    const body = admitSchema.safeParse(req.body);
    const bookingId = body.success ? bookingIdFromReference(body.data.reference) : null;
    if (!bookingId) return invalidTicket(res, 400);
    try {
      const result = await repository.admit(bookingId, res.locals.auth!.id);
      if (!result) return invalidTicket(res, 404);
      if (result.outcome === 'checked_in') return res.status(201).json(result);
      const error = result.outcome === 'cancelled'
        ? errorBody('TICKET_CANCELLED', 'Cancelled ticket.')
        : errorBody('ALREADY_CHECKED_IN', 'Already checked in.');
      return res.status(409).json({ ...result, ...error });
    } catch {
      return unavailable(res);
    }
  });

  return router;
}
