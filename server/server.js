import { config } from './config/env.js';
import { createApp } from './app.js';
import { pool } from './config/db.js';
import { runMigrations, checkEncoding } from './db/migrate.js';

async function start() {
  try {
    await runMigrations(pool, { log: m => console.log(m) });
    await checkEncoding(pool);
  } catch (err) {
    console.error(`\n[startup] Database not ready: ${err.message}\n` +
      'Check DB_* in .env, then run "npm run init:db".\n');
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`\nStudyOS API running on http://localhost:${config.port}  (client: http://localhost:5173)\n`);
  });

  if (config.startWorkers) {
    try {
      const { startIngestWorker } = await import('./services/ingestService.js');
      startIngestWorker?.();
    } catch (err) {
      console.warn('[startup] ingestion worker not started:', err.message);
    }
  }

  const shutdown = () => { server.close(() => pool.end().then(() => process.exit(0))); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

start();
