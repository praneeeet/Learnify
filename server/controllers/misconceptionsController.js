import { query } from '../config/db.js';
import { notFound } from '../middleware/errors.js';
import { listMisconceptions } from '../services/misconceptionService.js';

export async function list(req, res) {
  const { resolved, conceptId } = req.valid.query;
  res.json({ misconceptions: await listMisconceptions(req.userId, { resolved: resolved ?? null, conceptId }) });
}

export async function update(req, res) {
  const r = await query('UPDATE misconceptions SET resolved = $3 WHERE id = $1 AND user_id = $2',
    [req.valid.params.id, req.userId, req.body.resolved]);
  if (!r.rowCount) throw notFound('Misconception');
  res.json({ ok: true });
}
