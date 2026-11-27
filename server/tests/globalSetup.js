import pg from 'pg';

export default async function setup() {
  const cfg = {
    host: process.env.TEST_DB_HOST || 'localhost',
    port: parseInt(process.env.TEST_DB_PORT || '5544', 10),
    user: process.env.TEST_DB_USER || 'postgres',
    password: process.env.TEST_DB_PASSWORD || 'studyos_test',
  };
  const dbName = process.env.TEST_DB_NAME || 'studyos_test';
  const admin = new pg.Client({ ...cfg, database: 'postgres' });
  await admin.connect();
  // Import lazily so env from vitest config is not required here
  const { runMigrations, createUtf8Database } = await import('../db/migrate.js');
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!exists.rowCount) await createUtf8Database(admin, dbName);
  await admin.end();

  const client = new pg.Client({ ...cfg, database: dbName });
  await client.connect();
  await runMigrations(client, { log: () => {} });
  await client.end();
}
