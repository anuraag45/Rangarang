import bcrypt from 'bcryptjs';
import { z } from 'zod';

const MIN_PASSWORD_LENGTH = 8;

/**
 * Shape of a valid registration. Unknown fields (e.g. role) are stripped.
 * The password is checked but never trimmed or otherwise changed.
 */
export const registrationSchema = z.object(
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
      })
      .refine((password) => !bcrypt.truncates(password), {
        error: 'password must be at most 72 bytes in UTF-8',
      }),
  },
  { error: 'request body must be a JSON object' },
);
