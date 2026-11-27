import { query } from '../config/db.js';
import { HttpError, notFound } from '../middleware/errors.js';
import { conceptOut, loadConcepts, assertOwned, displayMastery } from '../services/masteryService.js';
import { listMisconceptions } from '../services/misconceptionService.js';
import { retrieve, toCitation } from '../services/retrievalService.js';
import { layout } from '../services/graphLayout.js';

const duplicateLabel = err => err?.code === '23505'
  ? new HttpError(409, 'A concept with this name already exists.', { code: 'duplicate' }) : err;

async function loadOne(userId, id) {
  const [row] = await loadConcepts(userId, { ids: [id] });
  if (!row) throw notFound('Concept');
  return row;
}

/** Per-concept counts: attempts/accuracy, flashcards/due, questions. */
async function statsFor(userId, ids) {
  const stats = new Map(ids.map(id => [id, { attempts: 0, accuracy: null, cards: 0, dueCards: 0, questions: 0 }]));
  if (!ids.length) return stats;
  const [att, cards, qs] = await Promise.all([
    query(`SELECT q.concept_id, count(*)::int AS n, count(*) FILTER (WHERE a.is_correct)::int AS correct
             FROM quiz_attempts a JOIN quiz_questions q ON q.id = a.question_id
            WHERE a.user_id = $1 AND q.concept_id = ANY($2::int[]) GROUP BY q.concept_id`, [userId, ids]),
    query(`SELECT concept_id, count(*)::int AS n, count(*) FILTER (WHERE due_at <= NOW())::int AS due
             FROM flashcards WHERE user_id = $1 AND concept_id = ANY($2::int[]) GROUP BY concept_id`, [userId, ids]),
    query(`SELECT concept_id, count(*)::int AS n FROM quiz_questions WHERE user_id = $1 AND concept_id = ANY($2::int[])
            GROUP BY concept_id`, [userId, ids]),
  ]);
  for (const r of att.rows) Object.assign(stats.get(r.concept_id), { attempts: r.n, accuracy: Math.round((100 * r.correct) / r.n) });
  for (const r of cards.rows) Object.assign(stats.get(r.concept_id), { cards: r.n, dueCards: r.due });
  for (const r of qs.rows) stats.get(r.concept_id).questions = r.n;
  return stats;
}

export async function graph(req, res) {
  const concepts = await loadConcepts(req.userId, { subjectId: req.valid.query.subjectId });
  const ids = concepts.map(c => c.id);
  const [edges, stats, gaps] = await Promise.all([
    query(`SELECT id, prereq_id, concept_id FROM concept_prerequisites
            WHERE user_id = $1 AND prereq_id = ANY($2::int[]) AND concept_id = ANY($2::int[]) ORDER BY id`, [req.userId, ids]),
    statsFor(req.userId, ids),
    query('SELECT concept_id, id, status FROM learning_gaps WHERE user_id = $1', [req.userId]),
  ]);
  const edgeList = edges.rows.map(e => ({ id: e.id, from: e.prereq_id, to: e.concept_id }));
  const pos = layout(concepts.map(c => ({ id: c.id, label: c.label })), edgeList);
  const gapBy = new Map(gaps.rows.map(g => [g.concept_id, g]));
  const nodes = concepts.map(c => {
    const node = conceptOut(c);
    const p = pos.get(c.id);
    const gap = gapBy.get(c.id);
    return {
      ...node, x: node.x ?? p.x, y: node.y ?? p.y, stats: stats.get(c.id),
      gap: gap ? { id: gap.id, status: gap.status } : null,
    };
  });
  res.json({ nodes, edges: edgeList });
}

export async function list(req, res) {
  const concepts = await loadConcepts(req.userId, { subjectId: req.valid.query.subjectId });
  res.json({ concepts: concepts.map(conceptOut).sort((a, b) => a.label.localeCompare(b.label)) });
}

export async function get(req, res) {
  const { id } = req.valid.params;
  const row = await loadOne(req.userId, id);
  const rel = async (sql) => (await query(sql, [id, req.userId])).rows.map(r => ({
    id: r.id, label: r.label, mastery: Math.round(displayMastery(r)), edgeId: r.edge_id,
  }));
  const [prerequisites, dependents, stats, misconceptions] = await Promise.all([
    rel(`SELECT c.*, e.id AS edge_id FROM concept_prerequisites e JOIN concepts c ON c.id = e.prereq_id
          WHERE e.concept_id = $1 AND e.user_id = $2 ORDER BY c.label`),
    rel(`SELECT c.*, e.id AS edge_id FROM concept_prerequisites e JOIN concepts c ON c.id = e.concept_id
          WHERE e.prereq_id = $1 AND e.user_id = $2 ORDER BY c.label`),
    statsFor(req.userId, [id]),
    listMisconceptions(req.userId, { conceptId: id }),
  ]);
  let hits = (await query(
    `SELECT ch.id, ch.content, ch.page, ch.heading, ch.material_id, ch.note_id, m.name AS material_name, n.title AS note_title
       FROM chunk_concepts cc JOIN chunks ch ON ch.id = cc.chunk_id
       LEFT JOIN materials m ON m.id = ch.material_id LEFT JOIN notes n ON n.id = ch.note_id
      WHERE cc.concept_id = $1 AND ch.user_id = $2 ORDER BY ch.material_id, ch.chunk_index LIMIT 5`, [id, req.userId])).rows
    .map(x => ({ id: Number(x.id), content: x.content, page: x.page, heading: x.heading, materialId: x.material_id,
      materialName: x.material_name, noteId: x.note_id, noteTitle: x.note_title }));
  if (!hits.length) {
    hits = await retrieve({ userId: req.userId, query: `${row.label} ${row.description || ''}`.trim(), k: 3 }).catch(() => []);
  }
  res.json({
    concept: conceptOut(row), prerequisites, dependents, stats: stats.get(id),
    passages: hits.map((h, i) => toCitation(h, i)), misconceptions,
  });
}

export async function create(req, res) {
  const { label, subjectId, description } = req.body;
  await assertOwned('subjects', subjectId, req.userId);
  const r = await query(
    'INSERT INTO concepts (user_id, subject_id, label, description) VALUES ($1,$2,$3,$4) RETURNING id',
    [req.userId, subjectId ?? null, label, description ?? null]).catch(err => { throw duplicateLabel(err); });
  res.status(201).json({ concept: conceptOut(await loadOne(req.userId, r.rows[0].id)) });
}

export async function update(req, res) {
  const { id } = req.valid.params;
  await loadOne(req.userId, id);
  await assertOwned('subjects', req.body.subjectId, req.userId);
  const cols = { label: 'label', description: 'description', subjectId: 'subject_id', x: 'pos_x', y: 'pos_y' };
  const sets = [];
  const params = [id, req.userId];
  for (const [k, col] of Object.entries(cols)) {
    if (req.body[k] === undefined) continue;
    params.push(req.body[k]);
    sets.push(`${col} = $${params.length}`);
  }
  if (sets.length) {
    await query(`UPDATE concepts SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2`, params)
      .catch(err => { throw duplicateLabel(err); });
  }
  res.json({ concept: conceptOut(await loadOne(req.userId, id)) });
}

export async function remove(req, res) {
  const r = await query('DELETE FROM concepts WHERE id = $1 AND user_id = $2', [req.valid.params.id, req.userId]);
  if (!r.rowCount) throw notFound('Concept');
  res.json({ ok: true });
}

/** prereqId must be understood before :id. Rejects edges that would create a cycle. */
export async function addPrerequisite(req, res) {
  const { id } = req.valid.params;
  const { prereqId } = req.body;
  const concept = await loadOne(req.userId, id);
  const prereq = await loadOne(req.userId, prereqId);
  if (id === prereqId) throw new HttpError(409, 'A concept cannot be its own prerequisite.', { code: 'cycle' });
  const dup = await query('SELECT 1 FROM concept_prerequisites WHERE prereq_id = $1 AND concept_id = $2', [prereqId, id]);
  if (dup.rowCount) throw new HttpError(409, `"${prereq.label}" is already a prerequisite of "${concept.label}".`, { code: 'duplicate' });
  // Cycle if prereq already depends (directly or transitively) on the concept.
  const cyc = await query(
    `WITH RECURSIVE downstream(cid) AS (
       SELECT concept_id FROM concept_prerequisites WHERE prereq_id = $1 AND user_id = $3
       UNION
       SELECT e.concept_id FROM concept_prerequisites e JOIN downstream d ON e.prereq_id = d.cid WHERE e.user_id = $3
     ) SELECT 1 FROM downstream WHERE cid = $2 LIMIT 1`, [id, prereqId, req.userId]);
  if (cyc.rowCount) {
    throw new HttpError(409, `"${prereq.label}" already builds on "${concept.label}", so it cannot also be its prerequisite.`, { code: 'cycle' });
  }
  const r = await query(
    'INSERT INTO concept_prerequisites (user_id, prereq_id, concept_id) VALUES ($1,$2,$3) RETURNING id',
    [req.userId, prereqId, id]);
  res.status(201).json({ edge: { id: r.rows[0].id, from: prereqId, to: id } });
}

export async function removePrerequisite(req, res) {
  const r = await query('DELETE FROM concept_prerequisites WHERE id = $1 AND user_id = $2', [req.valid.params.edgeId, req.userId]);
  if (!r.rowCount) throw notFound('Prerequisite link');
  res.json({ ok: true });
}
