// Shared test helpers. Users are created directly in the DB so tests don't depend on /auth routes.
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { query } from '../config/db.js';
import { signToken } from '../middleware/auth.js';

export const app = createApp();

let counter = 0;
/** Create a user and return { user, token, api } where api.get/post/patch/put/delete are authenticated supertest calls. */
export async function newUser({ name = 'Test Student', password = 'Password123' } = {}) {
  const email = `t${Date.now()}_${process.pid}_${++counter}@test.local`;
  const hash = await bcrypt.hash(password, 4);
  const r = await query(
    `INSERT INTO users (email, password_hash, name, avatar_text) VALUES ($1, $2, $3, $4) RETURNING *`,
    [email, hash, name, name[0].toUpperCase()]
  );
  const user = r.rows[0];
  const token = signToken(user);
  const wrap = method => (url) => request(app)[method](url).set('Authorization', `Bearer ${token}`);
  return {
    user, token, email, password,
    api: { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') },
  };
}

export const anon = request(app);
