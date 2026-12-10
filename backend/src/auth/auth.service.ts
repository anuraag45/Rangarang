export type Role = 'user' | 'admin';

export interface RegistrationInput {
  name: string;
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

export interface UserRepository {
  create(user: NewUser): Promise<PublicUser>;
}

export interface PasswordHasher {
  hash(plainPassword: string): Promise<string>;
}

/** Applies the registration rules. Knows nothing about HTTP or PostgreSQL. */
export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async register(input: RegistrationInput): Promise<PublicUser> {
    const passwordHash = await this.hasher.hash(input.password);

    return this.users.create({
      name: input.name,
      email: input.email.trim().toLowerCase(),
      passwordHash,
      role: 'user',
    });
  }
}
