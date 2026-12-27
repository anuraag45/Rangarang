/** Largest value a PostgreSQL integer column can hold. */
export const INT4_MAX = 2_147_483_647;

/** Largest value a PostgreSQL bigint column can hold, kept as a BigInt to stay exact. */
export const INT8_MAX = 9_223_372_036_854_775_807n;

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';
const CHECK_VIOLATION = '23514';

function isConstraintError(error: unknown, code: string, constraint: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === code &&
    'constraint' in error &&
    error.constraint === constraint
  );
}

/** True only when the named unique constraint rejected the statement. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  return isConstraintError(error, UNIQUE_VIOLATION, constraint);
}

/** True only when the named foreign key rejected the statement. */
export function isForeignKeyViolation(error: unknown, constraint: string): boolean {
  return isConstraintError(error, FOREIGN_KEY_VIOLATION, constraint);
}

/** True only when the named check constraint rejected the statement. */
export function isCheckViolation(error: unknown, constraint: string): boolean {
  return isConstraintError(error, CHECK_VIOLATION, constraint);
}

/**
 * True for text that names a positive bigint. The check stays on text and BigInt,
 * so large ids are never rounded through a JavaScript number.
 */
export function isPositiveBigintId(value: string): boolean {
  return /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= INT8_MAX;
}
