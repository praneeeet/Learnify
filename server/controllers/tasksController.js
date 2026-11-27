import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { notFound } from '../middleware/errors.js';
import { awardXp } from '../services/xpService.js';
import { assertOwned } from '../services/userService.js';
import { isoDate, idParam } from './examsController.js';

export { idParam };

const STATUSES = ['todo', 'in_progress', 'done'];
const ref = z.number().int().positive().nullable();
// kind/source are open-ended identifiers (custom, review, gap, reading, practice, revision, past_paper / user, planner, ...)
const word = z.string().trim().regex(/^[a-z_]{1,20}$/, { error: 'must be a short lowercase identifier' });

export const createSchema = z.object({
  title: z.string().trim().min(1, { error: 'is required' }).max(255),
  minutes: z.number().int().min(1).max(600).optional(),
  status: z.enum(STATUSES).optional(),
  priority: z.number().int().min(1).max(3).optional(),
  kind: word.optional(),
  source: word.optional(),
  subjectId: ref.optional(),
  conceptId: ref.optional(),
  examId: ref.optional(),
  materialId: ref.optional(),
  dueDate: isoDate.nullable().optional(),
  scheduledDate: isoDate.nullable().optional(),
});
export const updateSchema = createSchema.partial();

export const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  date: isoDate.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  subjectId: z.coerce.number().int().positive().optional(),
  unscheduled: z.enum(['1', '0', 'true', 'false']).optional(),
});

const iso = v => (v ? new Date(v).toISOString() : null);

export const toTaskDto = r => ({
  id: r.id,
  title: r.title,
  minutes: r.minutes,
  status: r.status,
  priority: r.priority,
  kind: r.kind,
  source: r.source,
  subjectId: r.subject_id,
  subjectName: r.subject_name ?? null,
  conceptId: r.concept_id,
  conceptLabel: r.concept_label ?? null,
  examId: r.exam_id,
  materialId: r.material_id,
  dueDate: r.due_date,
  scheduledDate: r.scheduled_date,
  completedAt: iso(r.completed_at),
  createdAt: iso(r.created_at),
});

/**
 * Task[] for a user with subject name / concept label joined.
 * @param {{id?, ids?, status?, date?, from?, to?, subjectId?, unscheduled?: boolean}} f
 */
export async function fetchTasks(userId, f = {}, db = { query }) {
  const params = [userId];
  const where = ['t.user_id = $1'];
  const add = (sql, val) => { params.push(val); where.push(sql.replace('?', `$${params.length}`)); };
  if (f.id) add('t.id = ?', f.id);
  if (f.ids) add('t.id = ANY(?::int[])', f.ids);
  if (f.status) add('t.status = ?', f.status);
  if (f.date) add('t.scheduled_date = ?', f.date);
  if (f.from) add('t.scheduled_date >= ?', f.from);
  if (f.to) add('t.scheduled_date <= ?', f.to);
  if (f.subjectId) add('t.subject_id = ?', f.subjectId);
  if (f.unscheduled) where.push('t.scheduled_date IS NULL');
  const r = await db.query(
    `SELECT t.*, s.name AS subject_name, c.label AS concept_label
       FROM tasks t
       LEFT JOIN subjects s ON s.id = t.subject_id
       LEFT JOIN concepts c ON c.id = t.concept_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.scheduled_date ASC NULLS LAST, (t.status = 'done'), t.priority, t.id`, params);
  return r.rows.map(toTaskDto);
}

async function assertRefs(db, userId, b) {
  await assertOwned(userId, 'subjects', b.subjectId, db);
  await assertOwned(userId, 'concepts', b.conceptId, db);
  await assertOwned(userId, 'exams', b.examId, db);
  await assertOwned(userId, 'materials', b.materialId, db);
}

const COLUMNS = {
  title: 'title', minutes: 'minutes', priority: 'priority', kind: 'kind', source: 'source',
  subjectId: 'subject_id', conceptId: 'concept_id', examId: 'exam_id', materialId: 'material_id',
  dueDate: 'due_date', scheduledDate: 'scheduled_date',
};

export async function list(req, res) {
  const q = req.valid.query;
  res.json({ tasks: await fetchTasks(req.userId, { ...q, unscheduled: q.unscheduled === '1' || q.unscheduled === 'true' }) });
}

export async function create(req, res) {
  const b = req.body;
  await assertRefs({ query }, req.userId, b);
  const status = b.status ?? 'todo';
  const r = await query(
    `INSERT INTO tasks (user_id, title, minutes, status, priority, kind, source, subject_id, concept_id, exam_id, material_id,
                        due_date, scheduled_date, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
             ${b.scheduledDate === undefined ? 'CURRENT_DATE' : '$13::date'},
             ${status === 'done' ? 'NOW()' : 'NULL'})
     RETURNING id`,
    [req.userId, b.title, b.minutes ?? 25, status, b.priority ?? 2, b.kind ?? 'custom', b.source ?? 'user',
      b.subjectId ?? null, b.conceptId ?? null, b.examId ?? null, b.materialId ?? null, b.dueDate ?? null,
      ...(b.scheduledDate === undefined ? [] : [b.scheduledDate])]);
  const [task] = await fetchTasks(req.userId, { id: r.rows[0].id });
  res.status(201).json({ task });
}

export async function update(req, res) {
  const { id } = req.valid.params;
  const b = req.body;
  const result = await withTransaction(async db => {
    const cur = await db.query('SELECT status FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, req.userId]);
    if (!cur.rowCount) throw notFound('Task');
    await assertRefs(db, req.userId, b);
    const sets = [];
    const params = [id, req.userId];
    for (const [key, col] of Object.entries(COLUMNS)) {
      if (b[key] === undefined) continue;
      params.push(b[key]);
      sets.push(`${col} = $${params.length}`);
    }
    const before = cur.rows[0].status;
    const movedToDone = b.status === 'done' && before !== 'done';
    if (b.status !== undefined) {
      params.push(b.status);
      sets.push(`status = $${params.length}`);
      if (movedToDone) sets.push('completed_at = NOW()');
      else if (b.status !== 'done') sets.push('completed_at = NULL');
    }
    if (sets.length) await db.query(`UPDATE tasks SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2`, params);
    // awardXp ignores a repeat for the same task on the same day (done -> undone -> done)
    const xp = movedToDone ? await awardXp(req.userId, 'task_done', id, db) : undefined;
    const [task] = await fetchTasks(req.userId, { id }, db);
    return { task, xp };
  });
  res.json(result.xp ? result : { task: result.task });
}

export async function remove(req, res) {
  const r = await query('DELETE FROM tasks WHERE id = $1 AND user_id = $2', [req.valid.params.id, req.userId]);
  if (!r.rowCount) throw notFound('Task');
  res.json({ ok: true });
}
