import pg, { type ClientBase, type Pool } from 'pg';

const SAVEPOINT = 'repository_transaction';

/**
 * Runs `work` on one connection, all-or-nothing.
 *
 * - Given the pool (production), it checks out one connection and wraps the work in
 *   BEGIN/COMMIT, rolling back on any error.
 * - Given a single client, the caller owns that connection and an open transaction on
 *   it (the integration tests do this). The work runs inside a savepoint, so it never
 *   commits the caller's transaction, and a failure rolls back only the savepoint,
 *   leaving the caller's transaction usable.
 */
export async function withTransaction<T>(
  db: ClientBase | Pool,
  work: (tx: ClientBase) => Promise<T>,
): Promise<T> {
  if (db instanceof pg.Pool) {
    const client = await db.connect();
    let discardConnection = false;
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {
        // The connection is unusable; drop it from the pool rather than reuse it.
        discardConnection = true;
      });
      throw error;
    } finally {
      client.release(discardConnection);
    }
  }

  await db.query(`SAVEPOINT ${SAVEPOINT}`);
  try {
    const result = await work(db);
    await db.query(`RELEASE SAVEPOINT ${SAVEPOINT}`);
    return result;
  } catch (error) {
    await db.query(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`);
    await db.query(`RELEASE SAVEPOINT ${SAVEPOINT}`);
    throw error;
  }
}
