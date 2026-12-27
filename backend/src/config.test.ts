import { describe, expect, it } from 'vitest';
import { ConfigError, loadDatabaseConfig, loadServerConfig } from './config.js';

const SECRET = 'a-jwt-secret-that-is-long-enough-123';
const VALID_ENV = {
  PGHOST: 'localhost',
  PGPORT: '5432',
  PGDATABASE: 'etb_dev',
  PGUSER: 'etb',
  PGPASSWORD: 'database-password',
  JWT_SECRET: SECRET,
};

function problemsFor(env: NodeJS.ProcessEnv, load: (env: NodeJS.ProcessEnv) => unknown = loadServerConfig): string[] {
  try {
    load(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  throw new Error('expected a ConfigError');
}

describe('loadServerConfig', () => {
  it('reads every setting and defaults the port to 3000', () => {
    expect(loadServerConfig(VALID_ENV)).toEqual({
      port: 3000,
      jwtSecret: SECRET,
      database: {
        host: 'localhost',
        port: 5432,
        database: 'etb_dev',
        user: 'etb',
        password: 'database-password',
      },
    });
  });

  it('reads PORT when it is set', () => {
    expect(loadServerConfig({ ...VALID_ENV, PORT: '8080' }).port).toBe(8080);
  });

  it('reports every missing variable at once', () => {
    expect(problemsFor({})).toEqual([
      'PGHOST is required',
      'PGPORT is required',
      'PGDATABASE is required',
      'PGUSER is required',
      'PGPASSWORD is required',
      'JWT_SECRET is required',
    ]);
  });

  it.each([
    { port: 'abc', problem: 'PORT must be a port number' },
    { port: '0', problem: 'PORT must be between 1 and 65535' },
    { port: '70000', problem: 'PORT must be between 1 and 65535' },
  ])('rejects PORT=$port', ({ port, problem }) => {
    expect(problemsFor({ ...VALID_ENV, PORT: port })).toEqual([problem]);
  });

  it('rejects a short JWT secret without echoing it', () => {
    const problems = problemsFor({ ...VALID_ENV, JWT_SECRET: 'change-me' });

    expect(problems).toEqual(['JWT_SECRET must be at least 32 characters']);
    expect(problems.join(' ')).not.toContain('change-me');
  });

  it('refuses the test database', () => {
    expect(problemsFor({ ...VALID_ENV, PGDATABASE: 'etb_test' }).join(' ')).toContain(
      'PGDATABASE must not be etb_test',
    );
  });
});

describe('loadDatabaseConfig', () => {
  it('needs only the database settings', () => {
    const { JWT_SECRET: _unused, ...databaseOnly } = VALID_ENV;

    expect(loadDatabaseConfig(databaseOnly).database).toBe('etb_dev');
  });

  it('refuses the test database too', () => {
    expect(problemsFor({ ...VALID_ENV, PGDATABASE: 'etb_test' }, loadDatabaseConfig).join(' ')).toContain(
      'etb_test',
    );
  });
});
