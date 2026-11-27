import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../config/db.js';
import { levelFor } from '../services/xpService.js';
import { effectiveStreak } from '../services/streakService.js';
import {
  toUserDto, requireUserRow, assertPassword, deleteUserCompletely, avatarFor, BCRYPT_COST,
} from '../services/userService.js';
import { passwordSchema } from './authController.js';

export const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  dailyHours: z.number().min(0.5).max(12).optional(),
  focusMinutes: z.number().int().min(5).max(90).optional(),
  breakMinutes: z.number().int().min(1).max(30).optional(),
  busyWeekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  onboarded: z.boolean().optional(),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, { error: 'is required' }).max(128),
  newPassword: passwordSchema,
});

export const deleteSchema = z.object({ password: z.string().min(1, { error: 'is required' }).max(128) });

export async function getMe(req, res) {
  res.json({ user: toUserDto(await requireUserRow(req.userId)) });
}

export async function updateMe(req, res) {
  await requireUserRow(req.userId);
  const b = req.body;
  const sets = [];
  const params = [req.userId];
  const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
  if (b.name !== undefined) { set('name', b.name); set('avatar_text', avatarFor(b.name)); }
  if (b.dailyHours !== undefined) set('daily_hours', Math.round(b.dailyHours * 10) / 10);
  if (b.focusMinutes !== undefined) set('focus_minutes', b.focusMinutes);
  if (b.breakMinutes !== undefined) set('break_minutes', b.breakMinutes);
  if (b.busyWeekdays !== undefined) set('busy_weekdays', [...new Set(b.busyWeekdays)].sort((x, y) => x - y));
  if (b.theme !== undefined) set('theme', b.theme);
  if (b.onboarded !== undefined) set('onboarded', b.onboarded);
  const r = sets.length
    ? await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params)
    : await query('SELECT * FROM users WHERE id = $1', [req.userId]);
  res.json({ user: toUserDto(r.rows[0]) });
}

export async function changePassword(req, res) {
  const row = await requireUserRow(req.userId);
  await assertPassword(row, req.body.currentPassword);
  const hash = await bcrypt.hash(req.body.newPassword, BCRYPT_COST);
  await query('UPDATE users SET password_hash = $2 WHERE id = $1', [req.userId, hash]);
  res.json({ ok: true });
}

export async function getXp(req, res) {
  const row = await requireUserRow(req.userId);
  const recent = await query(
    `SELECT event, amount, created_at FROM xp_events WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20`, [req.userId]);
  const { level, levelXp, levelSpan } = levelFor(row.xp);
  res.json({
    xp: row.xp, level, levelXp, levelSpan,
    streakDays: effectiveStreak(row), longestStreak: row.longest_streak,
    recent: recent.rows.map(e => ({ event: e.event, amount: e.amount, createdAt: e.created_at.toISOString() })),
  });
}

export async function deleteMe(req, res) {
  const row = await requireUserRow(req.userId);
  await assertPassword(row, req.body.password);
  await deleteUserCompletely(req.userId);
  res.json({ ok: true });
}

// ---------------------------------------------------------------------------------------------------------------
// Export: every table that holds the user's rows, discovered from the catalog so tables added by later
// migrations are included automatically. Secrets and derived search data (hash, embeddings, tsvector) are left out.
// ---------------------------------------------------------------------------------------------------------------
const SKIP_COLUMNS = new Set(['password_hash', 'embedding', 'embedding_v', 'tsv']);
const SKIP_TABLES = new Set(['users', 'schema_migrations']);
const camel = s => s.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
const ident = s => `"${s.replace(/"/g, '""')}"`;

async function exportTables(userId) {
  const [cols, fks] = await Promise.all([
    query(`SELECT table_name, column_name, data_type FROM information_schema.columns
            WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`),
    query(`SELECT cl.relname AS child, a.attname AS fk, pl.relname AS parent
             FROM pg_constraint c
             JOIN pg_class cl ON cl.oid = c.conrelid
             JOIN pg_class pl ON pl.oid = c.confrelid
             JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
            WHERE c.contype = 'f' AND array_length(c.conkey, 1) = 1 AND c.connamespace = 'public'::regnamespace
            ORDER BY cl.relname, a.attnum`),
  ]);
  const tables = new Map();
  for (const c of cols.rows) {
    if (!tables.has(c.table_name)) tables.set(c.table_name, []);
    tables.get(c.table_name).push(c);
  }
  const hasUserId = t => tables.get(t)?.some(c => c.column_name === 'user_id');
  const columnsOf = (t, alias) => tables.get(t)
    .filter(c => !SKIP_COLUMNS.has(c.column_name) && c.data_type !== 'tsvector' && c.data_type !== 'USER-DEFINED')
    .map(c => `${alias}.${ident(c.column_name)}`);
  const orderOf = (t, alias) => (tables.get(t).some(c => c.column_name === 'id') ? ` ORDER BY ${alias}.id` : '');

  const out = {};
  for (const t of [...tables.keys()].sort()) {
    if (SKIP_TABLES.has(t)) continue;
    let sql = null;
    if (hasUserId(t)) {
      sql = `SELECT ${columnsOf(t, 't').join(', ')} FROM ${ident(t)} t WHERE t.user_id = $1${orderOf(t, 't')}`;
    } else {
      // Link tables without user_id (exam_subjects, note_blocks, chunk_concepts, question_concepts, ...)
      const link = fks.rows.find(f => f.child === t && f.parent !== 'users' && hasUserId(f.parent));
      if (!link) continue;
      sql = `SELECT ${columnsOf(t, 't').join(', ')} FROM ${ident(t)} t JOIN ${ident(link.parent)} p ON p.id = t.${ident(link.fk)}
              WHERE p.user_id = $1${orderOf(t, 't')}`;
    }
    const r = await query(sql, [userId]);
    out[camel(t)] = r.rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])));
  }
  return out;
}

export async function exportMe(req, res) {
  const row = await requireUserRow(req.userId);
  const data = { exportedAt: new Date().toISOString(), format: 'studyos-export-v2', user: toUserDto(row), tables: await exportTables(req.userId) };
  const day = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="studyos-export-${day}.json"`);
  res.send(JSON.stringify(data, null, 2));
}
