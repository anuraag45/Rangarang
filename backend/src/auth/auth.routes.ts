import { Router } from 'express';
import { z } from 'zod';
import type { AuthService } from './auth.service.js';
import { EmailAlreadyRegisteredError } from './email-already-registered.error.js';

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

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

/** HTTP adapter for authentication: translates requests into AuthService calls. */
export function createAuthRouter(authService: AuthService): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    // Validate first, so invalid requests never reach hashing or the database.
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).join('; ');
      res.status(400).json(errorBody('VALIDATION_FAILED', message));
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

  return router;
}
