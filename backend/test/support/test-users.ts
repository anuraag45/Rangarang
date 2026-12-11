import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { ClientBase } from 'pg';

/** bcrypt.compare reads the cost from the hash, so a low cost keeps seeding fast. */
const FAST_TEST_COST = 4;

/** Inserts an admin user directly, because registration only ever creates regular users. */
export async function insertAdmin(
  client: ClientBase,
  password: string,
): Promise<{ id: string; email: string }> {
  const email = `admin.${randomUUID()}@example.com`;
  const passwordHash = await bcrypt.hash(password, FAST_TEST_COST);
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     RETURNING id`,
    ['Test Admin', email, passwordHash],
  );
  const [admin] = rows;
  if (!admin) {
    throw new Error('Seeding an admin returned no row');
  }
  return { id: admin.id, email };
}
