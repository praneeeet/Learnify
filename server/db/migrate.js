// Applies SQL migrations in server/db/migrations in filename order.
// Usage:
//   node server/db/migrate.js                 apply pending migrations
//   node server/db/migrate.js --create-db     create the database first if missing
//   node server/db/migrate.js --reset --yes   DROP all tables and re-apply (deletes data)
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import pg from 'pg';
import { config } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export async function ensureDatabase() {
  const client = new pg.Client({ ...config.db, database: 'postgres' });
  await client.connect();
  try {
    const r = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [config.db.database]);
    if (r.rowCount === 0) {
      await createUtf8Database(client, config.db.database);
      console.log(`[migrate] created database ${config.db.database}`);
    }
  } finally {
    await client.end();
  }
}

/**
 * Create a UTF-8 database. Windows installs often default to WIN1252, which rejects characters such as ∫, → or Greek
 * letters that AI output and course material contain. The C locale works with UTF-8 on every platform.
 */
export async function createUtf8Database(client, name) {
  const ident = `"${name.replace(/"/g, '')}"`;
  try {
    await client.query(`CREATE DATABASE ${ident} ENCODING 'UTF8' TEMPLATE template0 LC_COLLATE 'C' LC_CTYPE 'C'`);
  } catch (err) {
    console.warn(`[migrate] could not create UTF-8 database (${err.message}); using server defaults`);
    await client.query(`CREATE DATABASE ${ident}`);
  }
}

/** Warn when the database cannot store all Unicode text. */
export async function checkEncoding(db, log = console.warn) {
  const r = await db.query('SHOW server_encoding');
  const enc = r.rows[0]?.server_encoding;
  if (enc && enc.toUpperCase() !== 'UTF8') {
    log(`[migrate] WARNING: database encoding is ${enc}, not UTF8. Text with symbols like ∫ or → will fail to save. ` +
      'Recreate the database with UTF8 (drop it and run "npm run init:db").');
  }
  return enc;
}

export async function resetSchema(client) {
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
}

/** Apply pending migrations using an existing pg client or pool. Returns applied file names. */
export async function runMigrations(db, { log = console.log } = {}) {
  const legacy = await db.query(`
    SELECT
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='users') AS has_users,
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='schema_migrations') AS has_migrations`);
  if (legacy.rows[0].has_users && !legacy.rows[0].has_migrations) {
    throw new Error(
      'This database has the old StudyOS v1 schema. Back it up if you need the data, then run ' +
      '"npm run db:migrate -- --reset --yes" to recreate it with the v2 schema.'
    );
  }

  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort();
  const applied = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    await db.query('BEGIN');
    try {
      await db.query(sql);
      await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await db.query('COMMIT');
      applied.push(file);
      log(`[migrate] applied ${file}`);
    } catch (err) {
      await db.query('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    }
  }
  return applied;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has('--create-db')) await ensureDatabase();
  const client = new pg.Client(config.db);
  await client.connect();
  try {
    if (args.has('--reset')) {
      if (!args.has('--yes')) {
        console.error('Refusing to reset without --yes (this deletes all StudyOS data).');
        process.exitCode = 1;
        return;
      }
      await resetSchema(client);
      console.log('[migrate] schema reset');
    }
    await checkEncoding(client);
    const applied = await runMigrations(client);
    if (applied.length === 0) console.log('[migrate] database is up to date');
    const vec = await client.query(`SELECT 1 FROM pg_extension WHERE extname = 'vector'`);
    console.log(vec.rowCount ? '[migrate] pgvector: enabled' : '[migrate] pgvector: not installed (using REAL[] fallback)');
  } finally {
    await client.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(err => {
    console.error(`[migrate] ${err.message}`);
    process.exit(1);
  });
}
