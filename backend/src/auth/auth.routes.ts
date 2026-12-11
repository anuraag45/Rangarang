import { Router } from 'express';
import { z } from 'zod';
import type { AuthService } from './auth.service.js';
import { EmailAlreadyRegisteredError } from './email-already-registered.error.js';
import { InvalidCredentialsError } from './invalid-credentials.error.js';

const MIN_PASSWORD_LENGTH = 8;

/**
 * Shape of a valid registration request. Unknown fields (e.g. role) are stripped.
 * The password is checked but never trimmed or otherwise changed.
 */
const registrationSchema = z.object(
  {
    name: z.string({ error: 'name is required' }).trim().min(1, { error: 'name must not be blank' }),
    email: z
      .string({ error: 'email is required' })
      .trim()
      .pipe(z.email({ error: 'email must be a valid email address' })),
    password: z
      .string({ error: 'password is required' })
      .min(MIN_PASSWORD_LENGTH, {
        error: `password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      }),
  },
  { error: 'request body must be a JSON object' },
);

/**
 * Login only checks that both fields are strings. Format and length rules are
 * not applied, so every wrong credential gets the same 401.
 */
const loginSchema = z.object(
  {
    email: z.string({ error: 'email is required' }),
    password: z.string({ error: 'password is required' }),
  },
  { error: 'request body must be a JSON object' },
);

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

function validationFailedBody(error: z.ZodError) {
  return errorBody('VALIDATION_FAILED', error.issues.map((issue) => issue.message).join('; '));
}

/** HTTP adapter for authentication: translates requests into AuthService calls. */
export function createAuthRouter(authService: AuthService): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    // Validate first, so invalid requests never reach hashing or the database.
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationFailedBody(parsed.error));
      return;
    }

    try {
      const user = await authService.register(parsed.data);
      res.status(201).json(user);
    } catch (error) {
      if (error instanceof EmailAlreadyRegisteredError) {
        res.status(409).json(errorBody('EMAIL_ALREADY_REGISTERED', error.message));
        return;
      }
      // Anything unexpected goes to Express's error handler.
      throw error;
    }
  });

  router.post('/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(validationFailedBody(parsed.error));
      return;
    }

    try {
      const accessToken = await authService.login(parsed.data);
      res.status(200).json({ accessToken });
    } catch (error) {
      if (error instanceof InvalidCredentialsError) {
        res.status(401).json(errorBody('INVALID_CREDENTIALS', error.message));
        return;
      }
      throw error;
    }
  });

  return router;
}
