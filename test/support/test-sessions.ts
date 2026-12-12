import { randomUUID } from 'node:crypto';
import type { Express } from 'express';
import type { ClientBase } from 'pg';
import request from 'supertest';
import { expect } from 'vitest';
import { insertAdmin } from './test-users.js';

const PASSWORD = 'correct-horse-battery';

export interface TestSession {
  id: string;
  accessToken: string;
}

async function logIn(app: Express, email: string): Promise<string> {
  const response = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

/** Registers and logs in a regular user through the real endpoints. */
export async function newUserSession(app: Express): Promise<TestSession> {
  const email = `user.${randomUUID()}@example.com`;
  const registered = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Test User', email, password: PASSWORD });
  expect(registered.status).toBe(201);
  return { id: registered.body.id as string, accessToken: await logIn(app, email) };
}

/** Seeds an admin in the database, then logs in through the real endpoint. */
export async function newAdminSession(app: Express, client: ClientBase): Promise<TestSession> {
  const admin = await insertAdmin(client, PASSWORD);
  return { id: admin.id, accessToken: await logIn(app, admin.email) };
}
