import type { RequestHandler, Response } from 'express';
import { errors, jwtVerify, type JWTPayload } from 'jose';
import { ROLES, type Role } from './auth.service.js';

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

const BEARER_PATTERN = /^Bearer ([^\s]+)$/;

/** Every authentication failure looks the same, so callers learn nothing about why. */
function sendUnauthenticated(res: Response): void {
  res.status(401).json({
    error: { code: 'UNAUTHENTICATED', message: 'A valid access token is required' },
  });
}

function sendForbidden(res: Response): void {
  res.status(403).json({
    error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action' },
  });
}

/** Returns the caller only when the verified claims are complete and well formed. */
function callerFrom(payload: JWTPayload): AuthenticatedUser | null {
  const { sub, role } = payload;
  if (typeof sub !== 'string' || sub === '') return null;
  if (!ROLES.includes(role as Role)) return null;
  return { id: sub, role: role as Role };
}

/** Requires a valid HS256 bearer token and records the caller in res.locals.auth. */
export function createAuthenticate(jwtSecret: string): RequestHandler {
  const key = new TextEncoder().encode(jwtSecret);

  return async (req, res, next) => {
    const token = BEARER_PATTERN.exec(req.headers.authorization ?? '')?.[1];
    if (!token) {
      sendUnauthenticated(res);
      return;
    }

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, key, {
        algorithms: ['HS256'],
        requiredClaims: ['sub', 'exp'],
      }));
    } catch (error) {
      // jose reports every bad, expired or forged token as a JOSEError.
      if (error instanceof errors.JOSEError) {
        sendUnauthenticated(res);
        return;
      }
      throw error;
    }

    const caller = callerFrom(payload);
    if (!caller) {
      sendUnauthenticated(res);
      return;
    }

    res.locals.auth = caller;
    next();
  };
}

/** Lets the request continue only when the authenticated caller has the given role. */
export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    const caller = res.locals.auth;
    if (!caller) {
      sendUnauthenticated(res);
      return;
    }
    if (caller.role !== role) {
      sendForbidden(res);
      return;
    }
    next();
  };
}
