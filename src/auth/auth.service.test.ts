import { describe, it, expect } from 'vitest';
import {
  AuthService,
  type NewUser,
  type PasswordHasher,
  type PublicUser,
  type TokenIssuer,
  type UserRepository,
} from './auth.service.js';

class RecordingUserRepository implements UserRepository {
  readonly created: NewUser[] = [];

  async create(user: NewUser): Promise<PublicUser> {
    this.created.push(user);
    return { id: String(this.created.length), name: user.name, email: user.email, role: user.role };
  }

  // Registration never looks users up.
  async findByEmail(): Promise<null> {
    return null;
  }
}

const fakeHasher: PasswordHasher = {
  hash: async (plainPassword) => `hashed:${plainPassword}`,
  verify: async (plainPassword, passwordHash) => passwordHash === `hashed:${plainPassword}`,
};

const tokensNotExpected: TokenIssuer = {
  issue: async () => {
    throw new Error('registration must not issue tokens');
  },
};

describe('AuthService.register', () => {
  it('saves a new user with the "user" role and the hashed password', async () => {
    const users = new RecordingUserRepository();
    const service = new AuthService(users, fakeHasher, tokensNotExpected);

    await service.register({
      name: 'Asha Rao',
      email: 'asha@example.com',
      password: 'correct-horse-battery',
    });

    expect(users.created).toEqual([
      {
        name: 'Asha Rao',
        email: 'asha@example.com',
        passwordHash: 'hashed:correct-horse-battery',
        role: 'user',
      },
    ]);
  });

  it('saves the email trimmed and lowercased', async () => {
    const users = new RecordingUserRepository();
    const service = new AuthService(users, fakeHasher, tokensNotExpected);

    await service.register({
      name: 'Asha Rao',
      email: '  Asha@Example.COM  ',
      password: 'correct-horse-battery',
    });

    expect(users.created.map((user) => user.email)).toEqual(['asha@example.com']);
  });
});
