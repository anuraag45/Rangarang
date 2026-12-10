import { describe, it, expect } from 'vitest';
import {
  AuthService,
  type NewUser,
  type PasswordHasher,
  type PublicUser,
  type UserRepository,
} from './auth.service.js';

class RecordingUserRepository implements UserRepository {
  readonly created: NewUser[] = [];

  async create(user: NewUser): Promise<PublicUser> {
    this.created.push(user);
    return { id: String(this.created.length), name: user.name, email: user.email, role: user.role };
  }
}

const fakeHasher: PasswordHasher = {
  hash: async (plainPassword) => `hashed:${plainPassword}`,
};

describe('AuthService.register', () => {
  it('saves a new user with the "user" role and the hashed password', async () => {
    const users = new RecordingUserRepository();
    const service = new AuthService(users, fakeHasher);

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
    const service = new AuthService(users, fakeHasher);

    await service.register({
      name: 'Asha Rao',
      email: '  Asha@Example.COM  ',
      password: 'correct-horse-battery',
    });

    expect(users.created.map((user) => user.email)).toEqual(['asha@example.com']);
  });
});
