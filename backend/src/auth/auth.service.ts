import { InvalidCredentialsError } from './invalid-credentials.error.js';

export const ROLES = ['user', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export interface RegistrationInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface NewUser {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
}

/** The fields of a user that are safe to send to clients. */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

/** What login needs to check a password and issue a token. */
export interface UserCredentials {
  id: string;
  role: Role;
  passwordHash: string;
}

export interface UserRepository {
  create(user: NewUser): Promise<PublicUser>;
  /** Looks up a user by an email that is already normalized. */
  findByEmail(email: string): Promise<UserCredentials | null>;
}

export interface PasswordHasher {
  hash(plainPassword: string): Promise<string>;
  /**
   * Checks a password against a stored hash. Without a hash (unknown user) it
   * still does comparable work and returns false, so the response time does not
   * reveal whether an email is registered.
   */
  verify(plainPassword: string, passwordHash: string | undefined): Promise<boolean>;
}

export interface TokenIssuer {
  issue(user: Pick<UserCredentials, 'id' | 'role'>): Promise<string>;
}

/** Applies the registration and login rules. Knows nothing about HTTP or PostgreSQL. */
export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenIssuer,
  ) {}

  async register(input: RegistrationInput): Promise<PublicUser> {
    const passwordHash = await this.hasher.hash(input.password);

    return this.users.create({
      name: input.name,
      email: normalizeEmail(input.email),
      passwordHash,
      role: 'user',
    });
  }

  /** Returns an access token, or throws InvalidCredentialsError for any mismatch. */
  async login(input: LoginInput): Promise<string> {
    const user = await this.users.findByEmail(normalizeEmail(input.email));

    // Verify even when the user is unknown, so both failures take similar time.
    const passwordMatches = await this.hasher.verify(input.password, user?.passwordHash);
    if (!user || !passwordMatches) {
      throw new InvalidCredentialsError();
    }

    return this.tokens.issue({ id: user.id, role: user.role });
  }
}

/** Registration, login and admin provisioning must agree on what counts as the same email. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
