import bcrypt from 'bcryptjs';
import type { PasswordHasher } from './auth.service.js';

const DEFAULT_COST = 12;

/** Hashes passwords with bcrypt. A higher cost makes each guess slower for an attacker. */
export class BcryptPasswordHasher implements PasswordHasher {
  constructor(private readonly cost: number = DEFAULT_COST) {}

  hash(plainPassword: string): Promise<string> {
    return bcrypt.hash(plainPassword, this.cost);
  }
}
