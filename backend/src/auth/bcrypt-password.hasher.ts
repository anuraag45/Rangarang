import bcrypt from 'bcryptjs';
import type { PasswordHasher } from './auth.service.js';

const DEFAULT_COST = 12;

/**
 * A cost-12 bcrypt hash of a random value that was discarded after hashing.
 * Comparing against it costs about as much as checking a real password.
 */
const DUMMY_HASH = '$2b$12$8W1JlKhI798x6g7pNREDUODO8c4/1hsKPeJImmeoj4Nuhs7FpTE9i';

/** Hashes passwords with bcrypt. A higher cost makes each guess slower for an attacker. */
export class BcryptPasswordHasher implements PasswordHasher {
  constructor(private readonly cost: number = DEFAULT_COST) {}

  hash(plainPassword: string): Promise<string> {
    return bcrypt.hash(plainPassword, this.cost);
  }

  async verify(plainPassword: string, passwordHash: string | undefined): Promise<boolean> {
    if (passwordHash === undefined) {
      // Do the same work as a real check, then fail regardless of the result.
      await bcrypt.compare(plainPassword, DUMMY_HASH);
      return false;
    }
    return bcrypt.compare(plainPassword, passwordHash);
  }
}
