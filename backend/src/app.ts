import express, { type Express } from 'express';
import { createAuthRouter } from './auth/auth.routes.js';
import { AuthService, type UserRepository } from './auth/auth.service.js';
import { BcryptPasswordHasher } from './auth/bcrypt-password.hasher.js';
import { JwtTokenIssuer } from './auth/jwt-token.issuer.js';

export interface AppDependencies {
  users: UserRepository;
  /** Secret used to sign access tokens (HS256). Never log it. */
  jwtSecret: string;
}

/** Builds the Express app from its dependencies, so tests can supply their own. */
export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  app.use(express.json());

  const authService = new AuthService(
    dependencies.users,
    new BcryptPasswordHasher(),
    new JwtTokenIssuer(dependencies.jwtSecret),
  );
  app.use('/api/auth', createAuthRouter(authService));

  return app;
}
