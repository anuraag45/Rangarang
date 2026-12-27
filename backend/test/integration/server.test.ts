import { describe, expect, it } from 'vitest';
import { startServer } from '../../src/server.js';
import { TEST_JWT_SECRET } from '../support/test-auth.js';
import { createTestPool } from '../support/test-database.js';

describe('startServer', () => {
  it('serves the API over real HTTP, then closes the server and its pool', async () => {
    const pool = await createTestPool();
    const server = await startServer({ pool, port: 0, jwtSecret: TEST_JWT_SECRET });
    const url = `http://127.0.0.1:${server.port}/api/events`;

    const response = await fetch(url);
    expect(response.status).toBe(401);

    await server.stop();

    await expect(fetch(url)).rejects.toThrow();
    await expect(pool.query('SELECT 1')).rejects.toThrow(/after calling end/);
  });
});
