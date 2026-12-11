import type { RequestHandler } from 'express';
import type { Role } from './auth.service.js';

/** The caller identified by a verified access token. */
export interface AuthenticatedUser {
  id: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Locals {
      /** Set by the authenticate middleware once the access token is verified. */
      auth?: AuthenticatedUser;
    }
  }
}

/** Requires a valid HS256 bearer token and records the caller in res.locals.auth. */
export function createAuthenticate(jwtSecret: string): RequestHandler {
  return (_req, _res, next) => {
    // Not implemented yet: the middleware integration tests drive this.
    next();
  };
}

/** Lets the request continue only when the authenticated caller has the given role. */
export function requireRole(role: Role): RequestHandler {
  return (_req, _res, next) => {
    // Not implemented yet: the middleware integration tests drive this.
    next();
  };
}
