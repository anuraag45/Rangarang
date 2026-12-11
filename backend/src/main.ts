import pg from 'pg';
import { ConfigError, loadServerConfig } from './config.js';
import { startServer } from './server.js';

async function main(): Promise<void> {
  const config = loadServerConfig(process.env);
  const pool = new pg.Pool(config.database);
  // An idle connection can drop (e.g. the database restarts); log it instead of crashing.
  pool.on('error', (error) => console.error(`Idle database connection failed: ${error.message}`));

  const server = await startServer({ pool, port: config.port, jwtSecret: config.jwtSecret }).catch(
    async (error: unknown) => {
      await pool.end();
      throw error;
    },
  );
  console.log(`Event Ticket Booking API listening on port ${server.port}`);

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      console.log(`${signal} received, shutting down`);
      server.stop().then(
        () => {
          console.log('Shutdown complete');
          process.exit(0);
        },
        (error: unknown) => {
          console.error(`Shutdown failed: ${error instanceof Error ? error.message : String(error)}`);
          process.exit(1);
        },
      );
    });
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof ConfigError
      ? error.message
      : `Startup failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
