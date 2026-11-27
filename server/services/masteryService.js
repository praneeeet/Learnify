// Concept mastery: recording evidence, display values and the Concept mapper.
import { query } from '../config/db.js';
import { effectiveMastery, masteryStatus, updateMastery } from './learningMath.js';
import { notFound } from '../middleware/errors.js';

const r1 = x => Math.round(x * 10) / 10;

/** Mastery as displayed now (decayed since the last evidence). */
export const displayMastery = row =>
  effectiveMastery(Number(row.mastery) || 0, row.mastery_updated_at);

/**
 * Apply one piece of evidence (score 0..1) to a concept. The update starts from the decayed mastery so old
 * knowledge that was not refreshed counts for less.
 * @returns {Promise<{conceptId:number, before:number, after:number}|null>}
 */
export async function recordEvidence(userId, conceptId, score, confidence = 2, db = { query }) {
  if (!conceptId) return null;
  const r = await db.query(
    'SELECT id, mastery, evidence_count, mastery_updated_at FROM concepts WHERE id = $1 AND user_id = $2 FOR UPDATE',
    [conceptId, userId]
  );
  const c = r.rows[0];
  if (!c) return null;
  const before = displayMastery(c);
  const after = updateMastery(before, c.evidence_count, Math.max(0, Math.min(1, score)), confidence || 2);
  await db.query(
    `UPDATE concepts SET mastery = $3, evidence_count = evidence_count + 1, mastery_updated_at = NOW()
      WHERE id = $1 AND user_id = $2`,
    [conceptId, userId, after]
  );
  return { conceptId: c.id, before: r1(before), after: r1(after) };
}

/** DB row (optionally with subject_name) → Concept. */
export function conceptOut(row) {
  const m = displayMastery(row);
  return {
    id: row.id,
    label: row.label,
    description: row.description ?? null,
    subjectId: row.subject_id,
    subjectName: row.subject_name ?? null,
    mastery: Math.round(m),
    status: masteryStatus(m, row.evidence_count),
    evidenceCount: row.evidence_count,
    x: row.pos_x ?? null,
    y: row.pos_y ?? null,
  };
}

/** Compact reference used inside other objects. */
export const conceptRef = row => ({ id: row.id, label: row.label, mastery: Math.round(displayMastery(row)) });

const OWNED = {
  subjects: 'Subject', concepts: 'Concept', materials: 'Material', exams: 'Exam', flashcards: 'Flashcard',
  quiz_questions: 'Question', learning_gaps: 'Gap', misconceptions: 'Misconception', past_papers: 'Past paper',
  paper_questions: 'Paper question', mock_exams: 'Mock exam', answer_submissions: 'Submission',
};

/** Throw 404 unless the row exists and belongs to the user. Returns the row. Null/undefined ids pass through. */
export async function assertOwned(table, id, userId, db = { query }) {
  if (id == null) return null;
  if (!OWNED[table]) throw new Error(`assertOwned: unknown table ${table}`);
  const r = await db.query(`SELECT * FROM ${table} WHERE id = $1 AND user_id = $2`, [id, userId]);
  if (!r.rowCount) throw notFound(OWNED[table]);
  return r.rows[0];
}

/** Load concepts for a user with subject names. */
export async function loadConcepts(userId, { subjectId, ids } = {}, db = { query }) {
  const params = [userId];
  let where = 'c.user_id = $1';
  if (subjectId) { params.push(subjectId); where += ` AND c.subject_id = $${params.length}`; }
  if (ids) { params.push(ids); where += ` AND c.id = ANY($${params.length}::int[])`; }
  const r = await db.query(
    `SELECT c.*, s.name AS subject_name FROM concepts c LEFT JOIN subjects s ON s.id = c.subject_id
      WHERE ${where} ORDER BY c.id`, params);
  return r.rows;
}
