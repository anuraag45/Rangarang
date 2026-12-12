import { randomBytes } from 'node:crypto';

/**
 * A signing key that exists only for this test run. It is random per process,
 * never written to disk, and must never be logged.
 */
export const TEST_JWT_SECRET = randomBytes(32).toString('base64url');
