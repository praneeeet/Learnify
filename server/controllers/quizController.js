import { query, withTransaction } from '../config/db.js';
import { notFound, badRequest } from '../middleware/errors.js';
import { listQuestions, generate as generateQuestions, questionCitation } from '../services/quizService.js';
import { recordEvidence, assertOwned } from '../services/masteryService.js';
import { recordWrongAnswer } from '../services/misconceptionService.js';
import { applyAnswer } from '../services/gapService.js';
import { awardXp } from '../services/xpService.js';

export async function list(req, res) {
  const { subjectId, conceptId, materialId, limit, weakFirst } = req.valid.query;
  res.json({ questions: await listQuestions({ userId: req.userId, subjectId, conceptId, materialId, limit, weakFirst }) });
}

export async function generate(req, res) {
  const { subjectId, conceptId, materialId, topic, source, count } = req.body;
  const questions = await generateQuestions({ userId: req.userId, subjectId, conceptId, materialId, topic, source, count });
  res.status(201).json({ questions });
}

/** Merge two XP results into one response value. */
const sumXp = (a, b) => (!b ? a : !a ? b : { awarded: a.awarded + b.awarded, total: Math.max(a.total, b.total), event: a.event });

/**
 * Record one answer. Correctness is decided here from the stored correct_index; the client only sends its choice.
 * Shared with mock exams through recordAttempt().
 */
export async function recordAttempt(db, userId, q, { selectedIndex, confidence = null, responseMs = null, context = 'practice' }) {
  const isCorrect = selectedIndex === q.correct_index;
  await db.query(
    `INSERT INTO quiz_attempts (user_id, question_id, selected_index, is_correct, confidence, response_ms, context)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`, [userId, q.id, selectedIndex, isCorrect, confidence, responseMs, context]);
  const mastery = await recordEvidence(userId, q.concept_id, isCorrect ? 1 : 0, confidence ?? 2, db);
  return { isCorrect, mastery };
}

export async function attempt(req, res) {
  const { questionId, selectedIndex, confidence, responseMs, context } = req.body;
  const r = await query(
    `SELECT q.*, c.label AS concept_label FROM quiz_questions q LEFT JOIN concepts c ON c.id = q.concept_id
      WHERE q.id = $1 AND q.user_id = $2`, [questionId, req.userId]);
  const q = r.rows[0];
  if (!q) throw notFound('Question');
  const options = Array.isArray(q.options) ? q.options : JSON.parse(q.options || '[]');
  if (selectedIndex >= options.length) throw badRequest(`selectedIndex must be between 0 and ${options.length - 1}`);

  const core = await withTransaction(async db => {
    const { isCorrect, mastery } = await recordAttempt(db, req.userId, q, { selectedIndex, confidence, responseMs, context });
    const gap = await applyAnswer(req.userId, q.concept_id, isCorrect, context, db);
    const xp = await awardXp(req.userId, isCorrect ? 'quiz_correct' : 'quiz_attempt', q.id, db);
    return { isCorrect, mastery, gap: gap.gap, xp: sumXp(xp, gap.xp) };
  });

  const citation = await questionCitation(q);
  // Misconception text may need one AI call, so it runs after the attempt is safely stored.
  const misconception = core.isCorrect ? null
    : await recordWrongAnswer({ userId: req.userId, question: q, selectedIndex, citation, useAI: context !== 'mock' })
      .catch(err => { console.warn('[quiz] misconception not recorded:', err.message); return null; });

  res.json({
    isCorrect: core.isCorrect,
    correctIndex: q.correct_index,
    explanation: q.explanation,
    citation,
    mastery: core.mastery,
    gap: core.gap,
    misconception,
    xp: core.xp,
  });
}

export async function remove(req, res) {
  const { id } = req.valid.params;
  await assertOwned('quiz_questions', id, req.userId);
  await query('DELETE FROM quiz_questions WHERE id = $1 AND user_id = $2', [id, req.userId]);
  res.json({ ok: true });
}
