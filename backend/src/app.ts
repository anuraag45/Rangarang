import express, { type Express } from 'express';
import { createAuthenticate } from './auth/auth.middleware.js';
import { createAuthRouter } from './auth/auth.routes.js';
import { AuthService, type PasswordHasher, type UserRepository } from './auth/auth.service.js';
import { BcryptPasswordHasher } from './auth/bcrypt-password.hasher.js';
import { JwtTokenIssuer } from './auth/jwt-token.issuer.js';
import { BookingService, type BookingRepository } from './bookings/booking.service.js';
import { createBookingsRouter } from './bookings/bookings.routes.js';
import type { CheckInRepository } from './check-ins/check-in.repository.js';
import { createCheckInsRouter } from './check-ins/check-ins.routes.js';
import { EventService, type EventRepository } from './events/event.service.js';
import { createEventsRouter } from './events/events.routes.js';
import type { WaitlistRepository } from './waitlist/waitlist.repository.js';
import { createWaitlistRouter } from './waitlist/waitlist.routes.js';

export interface AppDependencies {
  users: UserRepository;
  events: EventRepository;
  bookings: BookingRepository;
  checkIns: CheckInRepository;
  waitlist: WaitlistRepository;
  /** Secret used to sign access tokens (HS256). Never log it. */
  jwtSecret: string;
  /** Defaults to bcrypt at its production cost. Tests pass a cheaper one. */
  passwordHasher?: PasswordHasher;
}

/** Builds the Express app from its dependencies, so tests can supply their own. */
export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  const authenticate = createAuthenticate(dependencies.jwtSecret);
  app.use('/api/admin/check-ins', createCheckInsRouter(dependencies.checkIns, authenticate));
  app.use(express.json());

  const authService = new AuthService(
    dependencies.users,
    dependencies.passwordHasher ?? new BcryptPasswordHasher(),
    new JwtTokenIssuer(dependencies.jwtSecret),
  );
  app.use('/api/auth', createAuthRouter(authService));

  app.use('/api/events', createEventsRouter(new EventService(dependencies.events), authenticate));
  app.use('/api/waitlist', createWaitlistRouter(dependencies.waitlist, authenticate));
  app.use('/api', createBookingsRouter(new BookingService(dependencies.bookings), authenticate));

  return app;
}
