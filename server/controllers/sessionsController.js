import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { badRequest } from '../middleware/errors.js';
import { awardXp } from '../services/xpService.js';
import { assertOwned } from '../services/userService.js';
import { isoDate } from './examsController.js';

const MAX_MINUTES = 240;
const FOCUS_XP_MIN_MINUTES = 10;
const CLOCK_SKEW_MS = 5 * 60000;

const timestamp = z.string().min(1).max(40)
  .refine(s => !Number.isNaN(Date.parse(s)), { error: 'must be an ISO timestamp' });
const ref = z.number().int().positive().nullable().optional();

export const createSchema = z.object({
  kind: z.enum(['focus', 'break']).default('focus'),
  startedAt: timestamp,
  endedAt: timestamp,
  taskId: ref,
  subjectId: ref,
  conceptId: ref,
});

export const listQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });

export const toSessionDto = r => ({
  id: r.id,
  kind: r.kind,
  startedAt: new Date(r.started_at).toISOString(),
  endedAt: new Date(r.ended_at).toISOString(),
  minutes: r.minutes,
  taskId: r.task_id,
  taskTitle: r.task_title ?? null,
  subjectId: r.subject_id,
  subjectName: r.subject_name ?? null,
  conceptId: r.concept_id,
  createdAt: new Date(r.created_at).toISOString(),
});

const SELECT = `SELECT ss.*, t.title AS task_title, s.name AS subject_name
                  FROM study_sessions ss
                  LEFT JOIN tasks t ON t.id = ss.task_id
                  LEFT JOIN subjects s ON s.id = ss.subject_id`;

export async function create(req, res) {
  const b = req.body;
  const started = new Date(b.startedAt);
  const ended = new Date(b.endedAt);
  if (ended < started) throw badRequest('endedAt must be after startedAt');
  if (ended.getTime() > Date.now() + CLOCK_SKEW_MS) throw badRequest('endedAt cannot be in the future');
  const minutes = Math.round((ended - started) / 60000);
  if (minutes < 1) throw badRequest('A session must last at least 1 minute');
  if (minutes > MAX_MINUTES) throw badRequest(`A session can last at most ${MAX_MINUTES} minutes`);

  const result = await withTransaction(async db => {
    await assertOwned(req.userId, 'tasks', b.taskId, db);
    await assertOwned(req.userId, 'subjects', b.subjectId, db);
    await assertOwned(req.userId, 'concepts', b.conceptId, db);
    let { subjectId = null, conceptId = null } = b;
    if (b.taskId && (subjectId === null || conceptId === null)) {
      // A session for a task counts towards the task's subject/concept unless given explicitly
      const t = await db.query('SELECT subject_id, concept_id FROM tasks WHERE id = $1 AND user_id = $2', [b.taskId, req.userId]);
      subjectId = subjectId ?? t.rows[0].subject_id;
      conceptId = conceptId ?? t.rows[0].concept_id;
    }
    const ins = await db.query(
      `INSERT INTO study_sessions (user_id, task_id, subject_id, concept_id, kind, started_at, ended_at, minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [req.userId, b.taskId ?? null, subjectId, conceptId, b.kind, started, ended, minutes]);
    const sessionId = ins.rows[0].id;
    const xp = b.kind === 'focus' && minutes >= FOCUS_XP_MIN_MINUTES
      ? await awardXp(req.userId, 'focus_session', sessionId, db)
      : undefined;
    const r = await db.query(`${SELECT} WHERE ss.id = $1 AND ss.user_id = $2`, [sessionId, req.userId]);
    return { session: toSessionDto(r.rows[0]), ...(xp ? { xp } : {}) };
  });
  res.status(201).json(result);
}

/** Sessions that started within [from, to] (whole days); defaults to the last 30 days. */
export async function list(req, res) {
  const { from, to } = req.valid.query;
  const params = [req.userId];
  const where = ['ss.user_id = $1'];
  if (from) { params.push(from); where.push(`ss.started_at >= $${params.length}::date`); }
  if (to) { params.push(to); where.push(`ss.started_at < $${params.length}::date + 1`); }
  if (!from && !to) where.push(`ss.started_at >= CURRENT_DATE - 29`);
  const r = await query(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY ss.started_at DESC, ss.id DESC LIMIT 1000`, params);
  res.json({ sessions: r.rows.map(toSessionDto) });
}
