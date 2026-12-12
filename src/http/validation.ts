import { z } from 'zod';
import { INT4_MAX } from '../db/postgres.js';

/** A whole number that fits a PostgreSQL integer column, at or above the given minimum. */
export function wholeNumber(field: string, unit: string, minimum = 0) {
  return z
    .int({ error: `${field} must be a whole number of ${unit}` })
    .min(minimum, {
      error: minimum === 0 ? `${field} must not be negative` : `${field} must be at least ${minimum}`,
    })
    .max(INT4_MAX, { error: `${field} is too large` });
}
