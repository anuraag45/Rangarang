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

export interface UserRepository {
  create(user: NewUser): Promise<void>;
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

  async register(input: RegistrationInput): Promise<void> {
    const passwordHash = await this.hasher.hash(input.password);

    await this.users.create({
      name: input.name,
      email: input.email.trim().toLowerCase(),
      passwordHash,
      role: 'user',
    });
  }
}
