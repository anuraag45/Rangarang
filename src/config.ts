import { z } from 'zod';

/** Reserved for the automated tests, which roll back or delete everything they write. */
const TEST_DATABASE = 'etb_test';
const MIN_JWT_SECRET_LENGTH = 32;
const DEFAULT_PORT = 3000;

/** Lists every problem at once. Messages name variables, never their values. */
export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface ServerConfig {
  port: number;
  jwtSecret: string;
  database: DatabaseConfig;
}

function required(name: string) {
  return z
    .string({ error: `${name} is required` })
    .trim()
    .min(1, { error: `${name} is required` });
}

function portNumber(name: string) {
  return z
    .string({ error: `${name} is required` })
    .regex(/^\d+$/, { error: `${name} must be a port number` })
    .transform(Number)
    .pipe(
      z
        .int()
        .min(1, { error: `${name} must be between 1 and 65535` })
        .max(65_535, { error: `${name} must be between 1 and 65535` }),
    );
}

const databaseSchema = z.object({
  PGHOST: required('PGHOST'),
  PGPORT: portNumber('PGPORT'),
  PGDATABASE: required('PGDATABASE').refine((name) => name !== TEST_DATABASE, {
    error: `PGDATABASE must not be ${TEST_DATABASE}, which the automated tests use; use a separate database such as etb_dev`,
  }),
  PGUSER: required('PGUSER'),
  // May be empty for servers that use trust authentication.
  PGPASSWORD: z.string({ error: 'PGPASSWORD is required' }),
});

const serverSchema = databaseSchema.extend({
  PORT: portNumber('PORT').optional(),
  JWT_SECRET: z
    .string({ error: 'JWT_SECRET is required' })
    .min(MIN_JWT_SECRET_LENGTH, {
      error: `JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters`,
    }),
});

function parse<T extends z.ZodType>(schema: T, env: NodeJS.ProcessEnv): z.infer<T> {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((issue) => issue.message));
  }
  return result.data;
}

function toDatabaseConfig(env: z.infer<typeof databaseSchema>): DatabaseConfig {
  return {
    host: env.PGHOST,
    port: env.PGPORT,
    database: env.PGDATABASE,
    user: env.PGUSER,
    password: env.PGPASSWORD,
  };
}

/** For scripts that only need the database, such as admin provisioning. */
export function loadDatabaseConfig(env: NodeJS.ProcessEnv): DatabaseConfig {
  return toDatabaseConfig(parse(databaseSchema, env));
}

export function loadServerConfig(env: NodeJS.ProcessEnv): ServerConfig {
  const parsed = parse(serverSchema, env);
  return {
    port: parsed.PORT ?? DEFAULT_PORT,
    jwtSecret: parsed.JWT_SECRET,
    database: toDatabaseConfig(parsed),
  };
}
