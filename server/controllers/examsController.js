import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { notFound } from '../middleware/errors.js';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

/** 'YYYY-MM-DD' that is a real calendar date. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'must be a date like 2026-01-31' })
  .refine(s => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, { error: 'is not a valid date' });

const subjectIds = z.array(z.number().int().positive()).max(50);

export const createSchema = z.object({
  name: z.string().trim().min(1, { error: 'is required' }).max(150),
  examDate: isoDate,
  subjectIds: subjectIds.optional(),
  notes: z.string().max(5000).nullable().optional(),
});
export const updateSchema = createSchema.partial();

export const toExamDto = r => ({
  id: r.id,
  name: r.name,
  examDate: r.exam_date,
  daysLeft: r.days_left,
  notes: r.notes,
  subjectIds: r.subject_ids || [],
});

/** Exam[] sorted by date (daysLeft relative to today). Pass `id` for a single exam. */
export async function listExams(userId, { id } = {}) {
  const params = [userId];
  if (id) params.push(id);
  const r = await query(
    `SELECT e.*, (e.exam_date - CURRENT_DATE)::int AS days_left,
            COALESCE((SELECT array_agg(es.subject_id ORDER BY es.subject_id) FROM exam_subjects es WHERE es.exam_id = e.id), '{}') AS subject_ids
       FROM exams e
      WHERE e.user_id = $1 ${id ? 'AND e.id = $2' : ''}
      ORDER BY e.exam_date, e.id`, params);
  return r.rows.map(toExamDto);
}

async function getOne(userId, id) {
  const [exam] = await listExams(userId, { id });
  if (!exam) throw notFound('Exam');
  return exam;
}

/** 404 unless every subject id belongs to the user. */
async function assertSubjects(db, userId, ids) {
  const unique = [...new Set(ids)];
  if (!unique.length) return unique;
  const r = await db.query('SELECT id FROM subjects WHERE user_id = $1 AND id = ANY($2::int[])', [userId, unique]);
  if (r.rowCount !== unique.length) throw notFound('Subject');
  return unique;
}

async function setSubjects(db, examId, ids) {
  await db.query('DELETE FROM exam_subjects WHERE exam_id = $1', [examId]);
  if (ids.length) {
    await db.query('INSERT INTO exam_subjects (exam_id, subject_id) SELECT $1, unnest($2::int[])', [examId, ids]);
  }
}

const cleanNotes = n => (n === undefined ? undefined : (n && n.trim()) || null);

export async function list(req, res) {
  res.json({ exams: await listExams(req.userId) });
}

export async function create(req, res) {
  const { name, examDate, subjectIds: ids = [], notes } = req.body;
  const id = await withTransaction(async db => {
    const subjects = await assertSubjects(db, req.userId, ids);
    const r = await db.query(
      'INSERT INTO exams (user_id, name, exam_date, notes) VALUES ($1, $2, $3, $4) RETURNING id',
      [req.userId, name, examDate, cleanNotes(notes) ?? null]);
    await setSubjects(db, r.rows[0].id, subjects);
    return r.rows[0].id;
  });
  res.status(201).json({ exam: await getOne(req.userId, id) });
}

export async function update(req, res) {
  const { id } = req.valid.params;
  const b = req.body;
  await withTransaction(async db => {
    const cur = await db.query('SELECT id FROM exams WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, req.userId]);
    if (!cur.rowCount) throw notFound('Exam');
    const sets = [];
    const params = [id, req.userId];
    const set = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
    if (b.name !== undefined) set('name', b.name);
    if (b.examDate !== undefined) set('exam_date', b.examDate);
    if (b.notes !== undefined) set('notes', cleanNotes(b.notes));
    if (sets.length) await db.query(`UPDATE exams SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2`, params);
    if (b.subjectIds !== undefined) await setSubjects(db, id, await assertSubjects(db, req.userId, b.subjectIds));
  });
  res.json({ exam: await getOne(req.userId, id) });
}

export async function remove(req, res) {
  const r = await query('DELETE FROM exams WHERE id = $1 AND user_id = $2', [req.valid.params.id, req.userId]);
  if (!r.rowCount) throw notFound('Exam');
  res.json({ ok: true });
}
