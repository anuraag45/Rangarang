/** Largest value a PostgreSQL integer column can hold. */
export const INT4_MAX = 2_147_483_647;

/** Largest value a PostgreSQL bigint column can hold, kept as a BigInt to stay exact. */
export const INT8_MAX = 9_223_372_036_854_775_807n;

const UNIQUE_VIOLATION = '23505';

/** True only when the named unique constraint rejected the statement. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_VIOLATION &&
    'constraint' in error &&
    error.constraint === constraint
  );
}
