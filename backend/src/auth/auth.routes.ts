import { Router } from 'express';
import type { AuthService } from './auth.service.js';

/** HTTP adapter for authentication: translates requests into AuthService calls. */
export function createAuthRouter(authService: AuthService): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    // Pass only the registration fields; anything else in the body (e.g. role) is ignored.
    const { name, email, password } = req.body;
    const user = await authService.register({ name, email, password });
    res.status(201).json(user);
  });

  return router;
}
