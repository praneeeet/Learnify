import { z } from 'zod';
import { query } from '../config/db.js';
import { notFound } from '../middleware/errors.js';

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export const createSchema = z.object({
  name: z.string().trim().min(1, { error: 'is required' }).max(120),
  category: z.string().trim().min(1).max(60).optional(),
  color: z.string().trim().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, { error: 'must be a hex colour like #3555F5' }).optional(),
});
export const updateSchema = createSchema.partial();

export const toSubjectDto = r => ({
  id: r.id,
  name: r.name,
  category: r.category,
  color: r.color,
  progress: Math.round(Number(r.progress) || 0),
  conceptCount: r.concept_count,
  materialCount: r.material_count,
});

/** Subject[] for a user (progress = average concept mastery). Pass `id` for a single subject. */
export async function listSubjects(userId, { id } = {}) {
  const params = [userId];
  if (id) params.push(id);
  const r = await query(
    `SELECT s.*,
            COALESCE((SELECT avg(c.mastery) FROM concepts c WHERE c.user_id = s.user_id AND c.subject_id = s.id), 0) AS progress,
            (SELECT count(*) FROM concepts c WHERE c.user_id = s.user_id AND c.subject_id = s.id)::int AS concept_count,
            (SELECT count(*) FROM materials m WHERE m.user_id = s.user_id AND m.subject_id = s.id)::int AS material_count
       FROM subjects s
      WHERE s.user_id = $1 ${id ? 'AND s.id = $2' : ''}
      ORDER BY s.created_at, s.id`, params);
  return r.rows.map(toSubjectDto);
}

async function getOne(userId, id) {
  const [subject] = await listSubjects(userId, { id });
  if (!subject) throw notFound('Subject');
  return subject;
}

export async function list(req, res) {
  res.json({ subjects: await listSubjects(req.userId) });
}

export async function create(req, res) {
  const { name, category = 'General', color = '#3555F5' } = req.body;
  const r = await query(
    'INSERT INTO subjects (user_id, name, category, color) VALUES ($1, $2, $3, $4) RETURNING id',
    [req.userId, name, category, color]);
  res.status(201).json({ subject: await getOne(req.userId, r.rows[0].id) });
}

export async function update(req, res) {
  const { id } = req.valid.params;
  const map = { name: 'name', category: 'category', color: 'color' };
  const sets = [];
  const params = [id, req.userId];
  for (const [key, col] of Object.entries(map)) {
    if (req.body[key] === undefined) continue;
    params.push(req.body[key]);
    sets.push(`${col} = $${params.length}`);
  }
  const r = await query(
    sets.length
      ? `UPDATE subjects SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2 RETURNING id`
      : 'SELECT id FROM subjects WHERE id = $1 AND user_id = $2', params);
  if (!r.rowCount) throw notFound('Subject');
  res.json({ subject: await getOne(req.userId, id) });
}

export async function remove(req, res) {
  const r = await query('DELETE FROM subjects WHERE id = $1 AND user_id = $2', [req.valid.params.id, req.userId]);
  if (!r.rowCount) throw notFound('Subject');
  res.json({ ok: true });
}
