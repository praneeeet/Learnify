// Users: DTO mapping, credentials, account deletion, and ownership checks for user-scoped rows.
import bcrypt from 'bcryptjs';
import fs from 'fs/promises';
import path from 'path';
import { query } from '../config/db.js';
import { HttpError, notFound } from '../middleware/errors.js';
import { UPLOADS_ROOT } from '../middleware/upload.js';
import { levelFor } from './xpService.js';
import { effectiveStreak } from './streakService.js';

export const BCRYPT_COST = 10;
const iso = v => (v instanceof Date ? v.toISOString() : v ?? null);

/** Public User shape (docs/API.md). Never includes the password hash. */
export function toUserDto(row) {
  if (!row) return null;
  const xp = row.xp ?? 0;
  const { level, levelXp, levelSpan } = levelFor(xp);
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarText: row.avatar_text,
    xp,
    level,
    levelXp,
    levelSpan,
    streakDays: effectiveStreak(row),
    longestStreak: row.longest_streak ?? 0,
    dailyHours: Number(row.daily_hours),
    focusMinutes: row.focus_minutes,
    breakMinutes: row.break_minutes,
    busyWeekdays: row.busy_weekdays || [],
    theme: row.theme,
    onboarded: row.onboarded,
    createdAt: iso(row.created_at),
  };
}

export const normalizeEmail = email => String(email || '').trim().toLowerCase();

/** Up to two initials from the name, e.g. "Ada Lovelace" -> "AL". */
export function avatarFor(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] || 'S').slice(0, 1);
  return letters.toUpperCase();
}

export async function getUserRow(userId, db = { query }) {
  const r = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
  return r.rows[0] || null;
}

/** Load the signed-in user; a token for a deleted account is treated as signed out. */
export async function requireUserRow(userId, db = { query }) {
  const row = await getUserRow(userId, db);
  if (!row) throw new HttpError(401, 'Your account no longer exists. Please sign in again.');
  return row;
}

/** Insert a user. Throws 409 when the email is taken. Returns the DB row. */
export async function createUser({ name, email, password }, db = { query }) {
  const hash = await bcrypt.hash(password, BCRYPT_COST);
  const r = await db.query(
    `INSERT INTO users (email, password_hash, name, avatar_text) VALUES ($1, $2, $3, $4)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [normalizeEmail(email), hash, name.trim(), avatarFor(name)]
  );
  if (!r.rowCount) throw new HttpError(409, 'An account with this email already exists', { code: 'email_taken' });
  return r.rows[0];
}

// Compared against when the email is unknown so both failure paths take similar time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-0', BCRYPT_COST);

/** Returns the user row when email + password match, otherwise null. */
export async function verifyCredentials(email, password) {
  const r = await query('SELECT * FROM users WHERE email = $1', [normalizeEmail(email)]);
  const row = r.rows[0];
  const ok = await bcrypt.compare(password, row?.password_hash || DUMMY_HASH);
  return row && ok ? row : null;
}

/** Throws 400 wrong_password unless `password` matches (400, not 401, so the client does not sign out). */
export async function assertPassword(row, password) {
  const ok = await bcrypt.compare(password || '', row.password_hash);
  if (!ok) throw new HttpError(400, 'Password is incorrect', { code: 'wrong_password' });
}

/** Delete the user (all rows cascade) and their uploads folder. */
export async function deleteUserCompletely(userId) {
  await query('DELETE FROM users WHERE id = $1', [userId]);
  const dir = path.join(UPLOADS_ROOT, String(userId));
  if (dir.startsWith(UPLOADS_ROOT + path.sep)) await fs.rm(dir, { recursive: true, force: true });
}

const OWNED = { subjects: 'Subject', concepts: 'Concept', exams: 'Exam', materials: 'Material', tasks: 'Task', notes: 'Note' };

/** 404 unless row `id` of `table` belongs to the user (null/undefined ids are allowed). */
export async function assertOwned(userId, table, id, db = { query }) {
  if (id === null || id === undefined) return;
  const label = OWNED[table];
  if (!label) throw new Error(`assertOwned: unsupported table ${table}`);
  const r = await db.query(`SELECT 1 FROM ${table} WHERE id = $1 AND user_id = $2`, [id, userId]);
  if (!r.rowCount) throw notFound(label);
}
