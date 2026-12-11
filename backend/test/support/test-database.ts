import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

// Connection settings come from the standard PG* variables in .env.test.
process.loadEnvFile(fileURLToPath(new URL('../../.env.test', import.meta.url)));

const EXPECTED_DATABASE = 'etb_test';

/** Guard: never write to anything except the dedicated test database. */
async function assertTestDatabase(client: pg.ClientBase | pg.Pool): Promise<void> {
  const { rows } = await client.query<{ name: string }>('SELECT current_database() AS name');
  if (rows[0]?.name !== EXPECTED_DATABASE) {
    throw new Error(
      `Refusing to run: connected to "${rows[0]?.name}", expected "${EXPECTED_DATABASE}"`,
    );
  }
}

/** A connection pool for etb_test, as production uses. The caller must end it and clean up its rows. */
export async function createTestPool(): Promise<pg.Pool> {
  const pool = new pg.Pool();
  await assertTestDatabase(pool);
  return pool;
}

/** A plain autocommit client for etb_test. The caller must end it and clean up its rows. */
export async function connectToTestDatabase(): Promise<pg.Client> {
  const client = new pg.Client();
  await client.connect();
  await assertTestDatabase(client);
  return client;
}

/**
 * Gives the calling suite its own PostgreSQL client for etb_test.
 * Call it inside a describe block. Each test runs inside a transaction
 * that is rolled back afterwards, so nothing a test writes persists.
 */
export function useTransactionalTestDatabase(): pg.Client {
  const client = new pg.Client();

  beforeAll(async () => {
    await client.connect();
    await assertTestDatabase(client);
  });

  beforeEach(async () => {
    await client.query('BEGIN');
  });

  afterEach(async () => {
    await client.query('ROLLBACK');
  });

  afterAll(async () => {
    await client.end();
  });

  return client;
}
