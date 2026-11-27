import { query, withTransaction } from '../config/db.js';
import { HttpError, notFound, badRequest } from '../middleware/errors.js';
import { assertOwned, displayMastery } from '../services/masteryService.js';
import { loadQuestions, questionOut } from '../services/quizService.js';
import { recordWrongAnswer } from '../services/misconceptionService.js';
import { awardXp } from '../services/xpService.js';
import { recordAttempt } from './quizController.js';

/**
 * Weak concepts first with a difficulty mix (≈30% easy, 50% medium, 20% hard) and at most ~30% of the paper from one
 * concept while other questions are available.
 */
export function pickMockQuestions(candidates, count) {
  const sorted = candidates.map(q => ({ ...q, m: q.concept_id ? displayMastery({ mastery: q.mastery, mastery_updated_at: q.mastery_updated_at }) : 50 }))
    .sort((a, b) => a.m - b.m || (a.last_attempt ? new Date(a.last_attempt) : 0) - (b.last_attempt ? new Date(b.last_attempt) : 0) || a.id - b.id);
  const n = Math.min(count, sorted.length);
  const quota = { 1: Math.round(n * 0.3), 3: Math.round(n * 0.2) };
  quota[2] = n - quota[1] - quota[3];
  const perConcept = Math.max(2, Math.ceil(n * 0.3));
  const chosen = new Set();
  const byConcept = new Map();
  const take = q => { chosen.add(q.id); byConcept.set(q.concept_id, (byConcept.get(q.concept_id) || 0) + 1); };
  const fits = q => !q.concept_id || (byConcept.get(q.concept_id) || 0) < perConcept;
  for (const d of [1, 2, 3]) {
    for (const q of sorted) {
      if (quota[d] <= 0) break;
      if ((q.difficulty || 2) === d && !chosen.has(q.id) && fits(q)) { take(q); quota[d]--; }
    }
  }
  for (const strict of [true, false]) {
    for (const q of sorted) {
      if (chosen.size >= n) break;
      if (!chosen.has(q.id) && (!strict || fits(q))) take(q);
    }
  }
  return sorted.filter(q => chosen.has(q.id)).sort((a, b) => (a.difficulty || 2) - (b.difficulty || 2) || a.m - b.m || a.id - b.id).map(q => q.id);
}

export async function create(req, res) {
  const { examId, subjectId, count, minutes } = req.body;
  let subjectIds = null;
  if (examId) {
    await assertOwned('exams', examId, req.userId);
    const s = (await query('SELECT subject_id FROM exam_subjects WHERE exam_id = $1', [examId])).rows.map(r => r.subject_id);
    if (s.length) subjectIds = s;
  } else if (subjectId) {
    await assertOwned('subjects', subjectId, req.userId);
    subjectIds = [subjectId];
  }
  const params = [req.userId];
  let where = 'q.user_id = $1';
  if (subjectIds) { params.push(subjectIds); where += ' AND (q.subject_id = ANY($2::int[]) OR c.subject_id = ANY($2::int[]))'; }
  const cands = (await query(
    `SELECT q.id, q.difficulty, q.concept_id, c.mastery, c.mastery_updated_at,
            (SELECT max(a.created_at) FROM quiz_attempts a WHERE a.question_id = q.id AND a.user_id = q.user_id) AS last_attempt
       FROM quiz_questions q LEFT JOIN concepts c ON c.id = q.concept_id WHERE ${where}`, params)).rows;
  if (!cands.length) {
    throw new HttpError(409, 'There are no quiz questions for this selection yet. Generate a quiz from your materials first.', { code: 'no_questions' });
  }
  const ids = pickMockQuestions(cands, count);
  const timeLimitS = (minutes ?? Math.max(5, Math.ceil(ids.length * 1.5))) * 60;
  const m = (await query(
    `INSERT INTO mock_exams (user_id, exam_id, subject_id, question_ids, time_limit_s) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [req.userId, examId ?? null, examId ? null : subjectId ?? null, ids, timeLimitS])).rows[0];
  const questions = (await loadQuestions(req.userId, ids)).map(questionOut);
  res.status(201).json({ mockExam: { id: m.id, timeLimitS, startedAt: new Date(m.started_at).toISOString(), questions } });
}

export async function submit(req, res) {
  const { id } = req.valid.params;
  const answers = new Map(req.body.answers.map(a => [a.questionId, a]));
  const out = await withTransaction(async db => {
    const mock = (await db.query('SELECT *, EXTRACT(EPOCH FROM (NOW() - started_at)) AS elapsed FROM mock_exams WHERE id = $1 AND user_id = $2 FOR UPDATE',
      [id, req.userId])).rows[0];
    if (!mock) throw notFound('Mock exam');
    if (mock.submitted_at) throw new HttpError(409, 'This mock exam has already been submitted.', { code: 'already_submitted' });
    const questions = await loadQuestions(req.userId, mock.question_ids, db);
    for (const q of questions) {
      const a = answers.get(q.id);
      if (a && a.selectedIndex >= q.options.length) throw badRequest(`Answer for question ${q.id} is out of range`);
    }
    const results = [];
    const wrong = [];
    const byConcept = new Map();
    for (const q of questions) {
      const a = answers.get(q.id);
      let isCorrect = false;
      if (a) {
        ({ isCorrect } = await recordAttempt(db, req.userId, q, { selectedIndex: a.selectedIndex, confidence: a.confidence ?? null, context: 'mock' }));
        if (!isCorrect) wrong.push({ q, selectedIndex: a.selectedIndex });
      }
      results.push({ questionId: q.id, selectedIndex: a ? a.selectedIndex : null, isCorrect, correctIndex: q.correct_index, explanation: q.explanation });
      const key = q.concept_id ?? 0;
      const agg = byConcept.get(key) || { conceptId: q.concept_id ?? null, label: q.concept_label || 'Not linked to a concept', correct: 0, total: 0 };
      agg.total++;
      if (isCorrect) agg.correct++;
      byConcept.set(key, agg);
    }
    const score = results.filter(r => r.isCorrect).length;
    const total = results.length;
    await db.query('UPDATE mock_exams SET submitted_at = NOW(), score = $2, total = $3 WHERE id = $1', [id, score, total]);
    const xp = await awardXp(req.userId, 'mock_exam', id, db);
    return {
      score, total, percent: total ? Math.round((100 * score) / total) : 0, timeTakenS: Math.round(Number(mock.elapsed)),
      timeLimitS: mock.time_limit_s, results,
      byConcept: [...byConcept.values()].sort((a, b) => a.correct / a.total - b.correct / b.total), xp, wrong,
    };
  });
  // Misconceptions from a mock use derived text only (no AI calls for a whole paper).
  for (const w of out.wrong) {
    await recordWrongAnswer({ userId: req.userId, question: w.q, selectedIndex: w.selectedIndex, useAI: false })
      .catch(err => console.warn('[mock] misconception not recorded:', err.message));
  }
  delete out.wrong;
  res.json(out);
}

const mockOut = m => ({
  id: m.id, examId: m.exam_id, subjectId: m.subject_id, startedAt: new Date(m.started_at).toISOString(),
  submittedAt: m.submitted_at ? new Date(m.submitted_at).toISOString() : null, timeLimitS: m.time_limit_s,
  score: m.score == null ? null : Number(m.score), total: m.total ?? m.question_ids.length,
  percent: m.submitted_at && m.total ? Math.round((100 * Number(m.score)) / m.total) : null,
});

export async function list(req, res) {
  const r = await query('SELECT * FROM mock_exams WHERE user_id = $1 ORDER BY started_at DESC LIMIT 50', [req.userId]);
  res.json({ mockExams: r.rows.map(mockOut) });
}

/** Resume an unfinished mock (questions without answers) or view a finished one's summary. */
export async function get(req, res) {
  const m = await assertOwned('mock_exams', req.valid.params.id, req.userId);
  const questions = m.submitted_at ? [] : (await loadQuestions(req.userId, m.question_ids)).map(questionOut);
  res.json({ mockExam: { ...mockOut(m), questions } });
}
