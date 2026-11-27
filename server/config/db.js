import pg from 'pg';
import { config } from './env.js';

const { Pool, types } = pg;
// Return DATE columns as 'YYYY-MM-DD' strings instead of JS Dates (avoids timezone shifts)
types.setTypeParser(1082, v => v);
// BIGINT counts as numbers
types.setTypeParser(20, v => parseInt(v, 10));

export const pool = new Pool(config.db);
pool.on('error', err => console.error('[db] idle client error:', err.message));

export const query = (text, params) => pool.query(text, params);

/** Run fn(client) inside a transaction. fn receives a client with .query(). */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

let vectorPromise = null;
/** True when chunks.embedding_v (pgvector) exists. Cached for the process lifetime. */
export function hasVector() {
  if (!vectorPromise) {
    vectorPromise = query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'chunks' AND column_name = 'embedding_v'`
    ).then(r => r.rowCount > 0).catch(() => false);
  }
  return vectorPromise;
}
export function resetVectorCache() { vectorPromise = null; }
