import { Router, type RequestHandler, type Response } from 'express';
import { isPositiveBigintId } from '../db/postgres.js';
import { errorBody } from '../http/error-body.js';
import type { WaitlistRepository } from './waitlist.repository.js';

function notFound(res: Response) {
  return res.status(404).json(errorBody('EVENT_NOT_FOUND', 'Event not found'));
}

export function createWaitlistRouter(waitlist: WaitlistRepository, authenticate: RequestHandler): Router {
  const router = Router();
  router.use(authenticate, (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  router.get('/', async (_req, res) => {
    res.status(200).json(await waitlist.list(res.locals.auth!.id));
  });

  router.post('/:eventId', async (req, res) => {
    const { eventId } = req.params;
    if (!isPositiveBigintId(eventId)) return notFound(res);

    switch (await waitlist.join(res.locals.auth!.id, eventId)) {
      case 'joined': return res.status(201).json({ joined: true });
      case 'already_joined': return res.status(200).json({ joined: true });
      case 'missing': return notFound(res);
      case 'started': return res.status(409).json(errorBody('EVENT_ALREADY_STARTED', 'This event has already started'));
      case 'available': return res.status(409).json(errorBody('EVENT_HAS_AVAILABLE_SEATS', 'Seats are available for this event'));
    }
  });

  router.delete('/:eventId', async (req, res) => {
    const { eventId } = req.params;
    if (!isPositiveBigintId(eventId)) return notFound(res);
    await waitlist.leave(res.locals.auth!.id, eventId);
    res.status(204).end();
  });

  return router;
}
