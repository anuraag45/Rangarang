import type { z } from 'zod';

export function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

export function validationFailedBody(error: z.ZodError) {
  return errorBody('VALIDATION_FAILED', error.issues.map((issue) => issue.message).join('; '));
}
