import { parseArgs } from 'node:util';
import pg from 'pg';
import { normalizeEmail } from '../auth/auth.service.js';
import { BcryptPasswordHasher } from '../auth/bcrypt-password.hasher.js';
import { EmailAlreadyRegisteredError } from '../auth/email-already-registered.error.js';
import { PostgresUserRepository } from '../auth/postgres-user.repository.js';
import { registrationSchema } from '../auth/registration.schema.js';
import { ConfigError, loadDatabaseConfig } from '../config.js';

const USAGE =
  'Usage: ADMIN_PASSWORD=<password> npm run admin:create -- --name "<name>" --email <email>\n' +
  'The password is read from ADMIN_PASSWORD so it never appears in shell history or process lists.';

/** Creates one admin account. Registration over HTTP can only create regular users. */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { name: { type: 'string' }, email: { type: 'string' } },
    strict: true,
  });
  const parsed = registrationSchema.safeParse({
    name: values.name,
    email: values.email,
    password: process.env.ADMIN_PASSWORD,
  });
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) =>
      issue.message.replace(/^password\b/, 'ADMIN_PASSWORD'),
    );
    throw new Error(`${problems.join('; ')}\n${USAGE}`);
  }

  const pool = new pg.Pool(loadDatabaseConfig(process.env));
  try {
    const admin = await new PostgresUserRepository(pool).create({
      name: parsed.data.name,
      email: normalizeEmail(parsed.data.email),
      passwordHash: await new BcryptPasswordHasher().hash(parsed.data.password),
      role: 'admin',
    });
    console.log(`Created admin ${admin.email} (id ${admin.id}).`);
  } catch (error) {
    if (error instanceof EmailAlreadyRegisteredError) {
      throw new Error('An account with this email already exists. Nothing was changed.');
    }
    throw error;
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof ConfigError ? error.message : error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
