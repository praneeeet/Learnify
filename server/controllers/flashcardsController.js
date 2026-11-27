import { query, withTransaction } from '../config/db.js';
import { notFound } from '../middleware/errors.js';
import { schedule, cardOut, ratingScore } from '../services/srsService.js';
import { recordEvidence, assertOwned } from '../services/masteryService.js';
import { recordFlashcardMiss } from '../services/misconceptionService.js';
import { awardXp } from '../services/xpService.js';

const CARD_SQL = `SELECT f.*, s.name AS subject_name, c.label AS concept_label, c.mastery AS concept_mastery,
    c.mastery_updated_at AS concept_mastery_updated_at
  FROM flashcards f LEFT JOIN subjects s ON s.id = f.subject_id LEFT JOIN concepts c ON c.id = f.concept_id`;

async function loadCard(userId, id, db = { query }) {
  const r = await db.query(`${CARD_SQL} WHERE f.id = $1 AND f.user_id = $2`, [id, userId]);
  if (!r.rowCount) throw notFound('Flashcard');
  return r.rows[0];
}

/** Validate subject/concept ownership; a concept without an explicit subject lends its subject to the card. */
async function resolveLinks(userId, { subjectId, conceptId }) {
  const concept = await assertOwned('concepts', conceptId, userId);
  await assertOwned('subjects', subjectId, userId);
  return { subjectId: subjectId === undefined && concept ? concept.subject_id : subjectId, conceptId };
}

export async function list(req, res) {
  const { due, subjectId, conceptId, limit } = req.valid.query;
  const params = [req.userId];
  const where = ['f.user_id = $1'];
  if (subjectId) { params.push(subjectId); where.push(`f.subject_id = $${params.length}`); }
  if (conceptId) { params.push(conceptId); where.push(`f.concept_id = $${params.length}`); }
  const counts = (await query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE f.due_at <= NOW())::int AS due
       FROM flashcards f WHERE ${where.join(' AND ')}`, params)).rows[0];
  if (due) where.push('f.due_at <= NOW()');
  params.push(limit);
  const r = await query(
    `${CARD_SQL} WHERE ${where.join(' AND ')}
      ORDER BY (f.due_at <= NOW()) DESC, f.due_at ASC, f.id ASC LIMIT $${params.length}`, params);
  const now = new Date();
  res.json({ cards: r.rows.map(row => cardOut(row, now)), dueCount: counts.due, total: counts.total });
}

export async function create(req, res) {
  const { front, back } = req.body;
  const links = await resolveLinks(req.userId, req.body);
  const r = await query(
    'INSERT INTO flashcards (user_id, subject_id, concept_id, front, back) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [req.userId, links.subjectId ?? null, links.conceptId ?? null, front, back]);
  res.status(201).json({ card: cardOut(await loadCard(req.userId, r.rows[0].id)) });
}

export async function update(req, res) {
  const { id } = req.valid.params;
  await loadCard(req.userId, id);
  const { front, back, subjectId, conceptId } = req.body;
  const concept = await assertOwned('concepts', conceptId, req.userId);
  await assertOwned('subjects', subjectId, req.userId);
  const sets = [];
  const params = [id, req.userId];
  const put = (col, v, expr) => { params.push(v); sets.push(`${col} = ${expr ? expr(`$${params.length}`) : `$${params.length}`}`); };
  if (front !== undefined) put('front', front);
  if (back !== undefined) put('back', back);
  if (subjectId !== undefined) put('subject_id', subjectId);
  else if (concept?.subject_id) put('subject_id', concept.subject_id, p => `COALESCE(subject_id, ${p})`);
  if (conceptId !== undefined) put('concept_id', conceptId);
  if (sets.length) await query(`UPDATE flashcards SET ${sets.join(', ')} WHERE id = $1 AND user_id = $2`, params);
  res.json({ card: cardOut(await loadCard(req.userId, id)) });
}

export async function remove(req, res) {
  const r = await query('DELETE FROM flashcards WHERE id = $1 AND user_id = $2', [req.valid.params.id, req.userId]);
  if (!r.rowCount) throw notFound('Flashcard');
  res.json({ ok: true });
}

export async function review(req, res) {
  const { id } = req.valid.params;
  const { rating, confidence, responseMs } = req.body;
  const result = await withTransaction(async db => {
    const r = await db.query('SELECT * FROM flashcards WHERE id = $1 AND user_id = $2 FOR UPDATE', [id, req.userId]);
    const card = r.rows[0];
    if (!card) throw notFound('Flashcard');
    const next = schedule({
      repetitions: card.repetitions, intervalDays: Number(card.interval_days), easeFactor: Number(card.ease_factor), lapses: card.lapses,
    }, rating, confidence ?? null);
    await db.query(
      `UPDATE flashcards SET repetitions = $3, interval_days = $4, ease_factor = $5, lapses = $6, due_at = $7, last_reviewed_at = NOW()
        WHERE id = $1 AND user_id = $2`,
      [id, req.userId, next.repetitions, next.intervalDays, next.easeFactor, next.lapses, next.dueAt]);
    await db.query(
      `INSERT INTO review_logs (user_id, flashcard_id, rating, confidence, response_ms, interval_before, interval_after)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [req.userId, id, rating, confidence ?? null, responseMs ?? null, Number(card.interval_days), next.intervalDays]);
    const mastery = await recordEvidence(req.userId, card.concept_id, ratingScore(rating), confidence ?? 2, db);
    const misconception = next.sureButWrong ? await recordFlashcardMiss({ userId: req.userId, card, db }) : null;
    const xp = await awardXp(req.userId, 'flashcard_review', id, db);
    return { mastery, misconception, xp };
  });
  res.json({ card: cardOut(await loadCard(req.userId, id)), xp: result.xp, mastery: result.mastery, misconception: result.misconception });
}

const ankiField = s => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/\t/g, '    ').replace(/\r?\n/g, '<br>');
const ankiTag = s => String(s || '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_:-]/gu, '');

export async function exportAnki(req, res) {
  const r = await query(`${CARD_SQL} WHERE f.user_id = $1 ORDER BY f.subject_id NULLS LAST, f.id`, [req.userId]);
  const lines = ['#separator:tab', '#html:true', '#tags column:3'];
  for (const row of r.rows) {
    const tags = ['StudyOS', row.subject_name && `subject::${ankiTag(row.subject_name)}`, row.concept_label && `concept::${ankiTag(row.concept_label)}`]
      .filter(Boolean).join(' ');
    lines.push([ankiField(row.front), ankiField(row.back), tags].join('\t'));
  }
  res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="studyos-flashcards.txt"');
  res.send(`${lines.join('\n')}\n`);
}
