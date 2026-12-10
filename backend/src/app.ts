import express, { type Express } from 'express';
import type { UserRepository } from './auth/auth.service.js';

export interface AppDependencies {
  users: UserRepository;
}

/** Builds the Express app from its dependencies, so tests can supply their own. */
export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  app.use(express.json());
  return app;
}
