import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app, newUser } from './helpers.js';
import { query } from '../config/db.js';
import { schedule, preview, formatInterval, MIN_EASE, MAX_EASE } from '../services/srsService.js';
import { shuffleOptions } from '../services/quizService.js';
import { pickMockQuestions } from '../controllers/mockExamsController.js';

// --- seed helpers (direct SQL, so these tests don't depend on other areas' routes) ---
const subject = async (userId, name = 'Physics') =>
  (await query('INSERT INTO subjects (user_id, name) VALUES ($1,$2) RETURNING *', [userId, name])).rows[0];
const concept = async (userId, label, { mastery = 0, evidence = 0, subjectId = null } = {}) =>
  (await query(
    `INSERT INTO concepts (user_id, subject_id, label, mastery, evidence_count, mastery_updated_at)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [userId, subjectId, label, mastery, evidence, evidence ? new Date() : null])).rows[0];
const question = async (userId, { conceptId = null, subjectId = null, correct = 2, difficulty = 2, chunkId = null, materialId = null, text = 'Which is right?' } = {}) =>
  (await query(
    `INSERT INTO quiz_questions (user_id, subject_id, concept_id, material_id, chunk_id, source_page, question, options, correct_index, explanation, difficulty, origin)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,'seed') RETURNING *`,
    [userId, subjectId, conceptId, materialId, chunkId, chunkId ? 4 : null, text,
      JSON.stringify(['Option A', 'Option B', 'Option C', 'Option D']), correct, 'Because C follows from the definition.', difficulty])).rows[0];

describe('srsService', () => {
  const fresh = { repetitions: 0, intervalDays: 0, easeFactor: 2.5, lapses: 0 };

  it('previews human intervals for a new card', () => {
    expect(preview(fresh)).toEqual({ 1: '10m', 2: '1d', 3: '3d', 4: '8d' });
  });

  it('schedules again as ~10 minutes and counts lapses only for learned cards', () => {
    const a = schedule(fresh, 1);
    expect(a.intervalDays).toBeCloseTo(0.007, 3);
    expect(a.repetitions).toBe(0);
    expect(a.lapses).toBe(0);
    expect(a.easeFactor).toBeCloseTo(2.3);
    const learned = { repetitions: 3, intervalDays: 10, easeFactor: 2.5, lapses: 1 };
    const b = schedule(learned, 1);
    expect(b.lapses).toBe(2);
    expect(b.repetitions).toBe(0);
  });

  it('grows intervals with ease and orders hard < good < easy', () => {
    const card = { repetitions: 2, intervalDays: 6, easeFactor: 2.5, lapses: 0 };
    const [h, g, e] = [2, 3, 4].map(r => schedule(card, r));
    expect(g.intervalDays).toBe(15);
    expect(h.intervalDays).toBeLessThan(g.intervalDays);
    expect(e.intervalDays).toBeGreaterThan(g.intervalDays);
    expect(h.easeFactor).toBeCloseTo(2.35);
    expect(e.easeFactor).toBeCloseTo(2.65);
    expect(g.repetitions).toBe(3);
    const now = new Date('2026-01-01T00:00:00Z');
    expect(schedule(card, 3, null, now).dueAt.toISOString()).toBe('2026-01-16T00:00:00.000Z');
  });

  it('penalises sure-but-wrong answers more than plain misses', () => {
    const card = { repetitions: 2, intervalDays: 6, easeFactor: 2.5, lapses: 0 };
    const plain = schedule(card, 1, 2);
    const sure = schedule(card, 1, 3);
    expect(sure.sureButWrong).toBe(true);
    expect(plain.sureButWrong).toBe(false);
    expect(sure.intervalDays).toBeLessThan(plain.intervalDays);
    expect(sure.easeFactor).toBeLessThan(plain.easeFactor);
  });

  it('keeps ease within 1.3–3.0', () => {
    let low = { repetitions: 1, intervalDays: 1, easeFactor: 2.5, lapses: 0 };
    let high = { ...low };
    for (let i = 0; i < 20; i++) {
      low = schedule(low, 1, 3);
      high = schedule(high, 4);
    }
    expect(low.easeFactor).toBe(MIN_EASE);
    expect(high.easeFactor).toBe(MAX_EASE);
  });

  it('formats intervals', () => {
    expect(formatInterval(10 / 1440)).toBe('10m');
    expect(formatInterval(0.25)).toBe('6h');
    expect(formatInterval(12)).toBe('12d');
    expect(formatInterval(90)).toBe('3mo');
    expect(formatInterval(730)).toBe('2y');
  });
});

describe('quiz helpers', () => {
  it('shuffles options and keeps the correct answer', () => {
    const positions = new Set();
    for (let i = 0; i < 40; i++) {
      const s = shuffleOptions(['right', 'w1', 'w2', 'w3'], 0);
      expect(s.options[s.correctIndex]).toBe('right');
      positions.add(s.correctIndex);
    }
    expect(positions.size).toBeGreaterThan(1);
  });

  it('picks weak concepts first with a difficulty mix', () => {
    const cands = [];
    for (let i = 1; i <= 30; i++) {
      cands.push({ id: i, difficulty: (i % 3) + 1, concept_id: (i % 5) + 1, mastery: ((i % 5) + 1) * 15, mastery_updated_at: new Date() });
    }
    const ids = pickMockQuestions(cands, 10);
    expect(ids).toHaveLength(10);
    const chosen = cands.filter(c => ids.includes(c.id));
    expect(new Set(chosen.map(c => c.difficulty)).size).toBe(3);
    const perConcept = chosen.reduce((m, c) => m.set(c.concept_id, (m.get(c.concept_id) || 0) + 1), new Map());
    expect(Math.max(...perConcept.values())).toBeLessThanOrEqual(3);
    expect(perConcept.get(1)).toBeGreaterThanOrEqual(perConcept.get(5) || 0);
  });
});

describe('flashcards API', () => {
  it('creates, lists, edits, reviews and deletes cards', async () => {
    const { api, user, token } = await newUser();
    const s = await subject(user.id);
    const c = await concept(user.id, 'Newton second law', { subjectId: s.id });

    const created = await api.post('/api/flashcards').send({ front: 'F = ?', back: 'm·a', conceptId: c.id });
    expect(created.status).toBe(201);
    const card = created.body.card;
    expect(card).toMatchObject({ front: 'F = ?', back: 'm·a', conceptId: c.id, conceptLabel: 'Newton second law', subjectId: s.id, subjectName: 'Physics', isDue: true });
    expect(card.preview).toEqual({ 1: '10m', 2: '1d', 3: '3d', 4: '8d' });

    const list = await api.get('/api/flashcards?due=1');
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ dueCount: 1, total: 1 });
    expect(list.body.cards[0].id).toBe(card.id);

    const edited = await api.patch(`/api/flashcards/${card.id}`).send({ front: 'Newton 2: F = ?' });
    expect(edited.status).toBe(200);
    expect(edited.body.card.front).toBe('Newton 2: F = ?');

    const rev = await api.post(`/api/flashcards/${card.id}/review`).send({ rating: 3, confidence: 2, responseMs: 4200 });
    expect(rev.status).toBe(200);
    expect(rev.body.card).toMatchObject({ intervalDays: 3, repetitions: 1, isDue: false });
    expect(rev.body.xp.awarded).toBe(2);
    expect(rev.body.mastery.before).toBe(0);
    expect(rev.body.mastery.after).toBeGreaterThan(0);
    const log = await query('SELECT * FROM review_logs WHERE flashcard_id = $1', [card.id]);
    expect(log.rows[0]).toMatchObject({ rating: 3, confidence: 2, response_ms: 4200 });
    const cRow = (await query('SELECT evidence_count, mastery_updated_at FROM concepts WHERE id = $1', [c.id])).rows[0];
    expect(cRow.evidence_count).toBe(1);
    expect(cRow.mastery_updated_at).not.toBeNull();

    const due = await api.get('/api/flashcards?due=1');
    expect(due.body).toMatchObject({ dueCount: 0, total: 1, cards: [] });

    const anki = await request(app).get(`/api/flashcards/export/anki?token=${token}`);
    expect(anki.status).toBe(200);
    expect(anki.headers['content-disposition']).toMatch(/attachment/);
    expect(anki.text).toContain('#separator:tab');
    expect(anki.text).toContain('Newton 2: F = ?\tm·a\tStudyOS subject::Physics concept::Newton_second_law');

    expect((await api.delete(`/api/flashcards/${card.id}`)).body).toEqual({ ok: true });
    expect((await api.get('/api/flashcards')).body.total).toBe(0);
  });

  it('records a misconception signal for a sure-but-wrong review', async () => {
    const { api, user } = await newUser();
    const c = await concept(user.id, 'Entropy');
    const card = (await api.post('/api/flashcards').send({ front: 'Entropy of an isolated system', back: 'Never decreases', conceptId: c.id })).body.card;
    const rev = await api.post(`/api/flashcards/${card.id}/review`).send({ rating: 1, confidence: 3 });
    expect(rev.status).toBe(200);
    expect(rev.body.card.preview).toBeTruthy();
    expect(rev.body.card.intervalDays).toBeLessThan(0.007);
    expect(rev.body.misconception).toMatchObject({ conceptId: c.id, correction: 'Never decreases' });
  });

  it('validates input', async () => {
    const { api } = await newUser();
    expect((await api.post('/api/flashcards').send({ front: '', back: 'x' })).status).toBe(400);
    const card = (await api.post('/api/flashcards').send({ front: 'a', back: 'b' })).body.card;
    expect((await api.post(`/api/flashcards/${card.id}/review`).send({ rating: 5 })).status).toBe(400);
  });

  it("isolates users' cards", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await concept(a.user.id, 'Private concept');
    const card = (await a.api.post('/api/flashcards').send({ front: 'q', back: 'a' })).body.card;
    expect((await b.api.patch(`/api/flashcards/${card.id}`).send({ front: 'hacked' })).status).toBe(404);
    expect((await b.api.post(`/api/flashcards/${card.id}/review`).send({ rating: 4 })).status).toBe(404);
    expect((await b.api.delete(`/api/flashcards/${card.id}`)).status).toBe(404);
    expect((await b.api.get('/api/flashcards')).body.total).toBe(0);
    expect((await b.api.post('/api/flashcards').send({ front: 'x', back: 'y', conceptId: c.id })).status).toBe(404);
    expect((await a.api.get('/api/flashcards')).body.cards[0].front).toBe('q');
  });
});

describe('quiz API', () => {
  it('never sends the answer when listing and orders weak concepts first', async () => {
    const { api, user } = await newUser();
    const strong = await concept(user.id, 'Strong topic', { mastery: 90, evidence: 4 });
    const weak = await concept(user.id, 'Weak topic', { mastery: 20, evidence: 4 });
    await question(user.id, { conceptId: strong.id });
    await question(user.id, { conceptId: weak.id });
    const res = await api.get('/api/quiz/questions?weakFirst=1');
    expect(res.status).toBe(200);
    expect(res.body.questions.map(q => q.conceptId)).toEqual([weak.id, strong.id]);
    for (const q of res.body.questions) {
      expect(q).not.toHaveProperty('correctIndex');
      expect(q).not.toHaveProperty('correct_index');
      expect(q).not.toHaveProperty('explanation');
      expect(q.options).toHaveLength(4);
    }
  });

  it('grades attempts server-side, returns the answer, updates mastery and records misconceptions', async () => {
    const { api, user } = await newUser();
    const c = await concept(user.id, 'Momentum');
    const m = (await query(`INSERT INTO materials (user_id, name, type, ingest_status) VALUES ($1,'Lecture 3.pdf','PDF','ready') RETURNING id`, [user.id])).rows[0];
    const ch = (await query(`INSERT INTO chunks (user_id, material_id, chunk_index, page, content) VALUES ($1,$2,0,4,'Momentum p = m v is conserved in closed systems.') RETURNING id`, [user.id, m.id])).rows[0];
    const q = await question(user.id, { conceptId: c.id, correct: 2, chunkId: ch.id, materialId: m.id });

    // The client claims it was correct; the server ignores that.
    const wrong = await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 0, isCorrect: true, confidence: 3 });
    expect(wrong.status).toBe(200);
    expect(wrong.body).toMatchObject({ isCorrect: false, correctIndex: 2, explanation: 'Because C follows from the definition.' });
    expect(wrong.body.citation).toMatchObject({ chunkId: ch.id, materialId: m.id, page: 4, label: 'Lecture 3.pdf, p.4' });
    expect(wrong.body.mastery).toMatchObject({ conceptId: c.id, before: 0, after: 0 });
    expect(wrong.body.misconception).toMatchObject({ conceptId: c.id, occurrences: 1 });
    expect(wrong.body.misconception.wrongBelief).toContain('Option A');
    expect(wrong.body.misconception.correction).toContain('Option C');
    expect(wrong.body.xp.awarded).toBe(1);

    const again = await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 0 });
    expect(again.body.misconception.occurrences).toBe(2);
    expect((await query('SELECT count(*)::int AS n FROM misconceptions WHERE user_id = $1', [user.id])).rows[0].n).toBe(1);

    const right = await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 2, confidence: 3 });
    expect(right.body).toMatchObject({ isCorrect: true, correctIndex: 2, misconception: null, gap: null });
    expect(right.body.mastery.after).toBeGreaterThan(right.body.mastery.before);
    expect(right.body.xp.awarded).toBe(5);

    const attempts = await query('SELECT is_correct, context FROM quiz_attempts WHERE user_id = $1 ORDER BY id', [user.id]);
    expect(attempts.rows.map(a => a.is_correct)).toEqual([false, false, true]);
    const cRow = (await query('SELECT evidence_count FROM concepts WHERE id = $1', [c.id])).rows[0];
    expect(cRow.evidence_count).toBe(3);

    // Answered correctly in the last 24 h → goes behind fresh questions
    const fresh = await question(user.id, { conceptId: c.id });
    const listed = await api.get('/api/quiz/questions?limit=1');
    expect(listed.body.questions.map(x => x.id)).toEqual([fresh.id]);

    expect((await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 7 })).status).toBe(400);
  });

  it('rejects generation without AI and isolates questions', async () => {
    const a = await newUser();
    const b = await newUser();
    const q = await question(a.user.id);
    expect((await a.api.post('/api/quiz/generate').send({ count: 3 })).status).toBe(503);
    expect((await b.api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 1 })).status).toBe(404);
    expect((await b.api.delete(`/api/quiz/questions/${q.id}`)).status).toBe(404);
    expect((await b.api.get('/api/quiz/questions')).body.questions).toEqual([]);
    expect((await a.api.delete(`/api/quiz/questions/${q.id}`)).body).toEqual({ ok: true });
  });
});

describe('mock exams API', () => {
  it('starts and grades a mock exam once', async () => {
    const { api, user } = await newUser();
    const s = await subject(user.id, 'Maths');
    const c = await concept(user.id, 'Algebra', { subjectId: s.id });
    const qs = [];
    for (let i = 0; i < 6; i++) qs.push(await question(user.id, { conceptId: c.id, subjectId: s.id, correct: i % 4, difficulty: (i % 3) + 1 }));
    await question(user.id, { correct: 1 }); // other subject: excluded

    const start = await api.post('/api/mock-exams').send({ subjectId: s.id, count: 5, minutes: 10 });
    expect(start.status).toBe(201);
    const mock = start.body.mockExam;
    expect(mock.timeLimitS).toBe(600);
    expect(mock.questions).toHaveLength(5);
    for (const q of mock.questions) expect(q).not.toHaveProperty('correctIndex');

    const byId = new Map(qs.map(q => [q.id, q]));
    const answers = mock.questions.map((q, i) => ({ questionId: q.id, selectedIndex: i < 3 ? byId.get(q.id).correct_index : (byId.get(q.id).correct_index + 1) % 4 }));
    const sub = await api.post(`/api/mock-exams/${mock.id}/submit`).send({ answers });
    expect(sub.status).toBe(200);
    expect(sub.body).toMatchObject({ score: 3, total: 5, percent: 60 });
    expect(sub.body.results).toHaveLength(5);
    expect(sub.body.results[0]).toHaveProperty('correctIndex');
    expect(sub.body.byConcept).toEqual([{ conceptId: c.id, label: 'Algebra', correct: 3, total: 5 }]);
    expect(sub.body.xp.awarded).toBe(40);
    const att = await query(`SELECT count(*)::int AS n FROM quiz_attempts WHERE user_id = $1 AND context = 'mock'`, [user.id]);
    expect(att.rows[0].n).toBe(5);

    expect((await api.post(`/api/mock-exams/${mock.id}/submit`).send({ answers })).status).toBe(409);
    const list = await api.get('/api/mock-exams');
    expect(list.body.mockExams[0]).toMatchObject({ id: mock.id, score: 3, total: 5, percent: 60 });

    const other = await newUser();
    expect((await other.api.post(`/api/mock-exams/${mock.id}/submit`).send({ answers })).status).toBe(404);
    expect((await other.api.get(`/api/mock-exams/${mock.id}`)).status).toBe(404);
  });

  it('explains when there are no questions', async () => {
    const { api } = await newUser();
    const res = await api.post('/api/mock-exams').send({ count: 5 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('no_questions');
  });
});

describe('AI-only practice endpoints without AI', () => {
  it('return 503 ai_unavailable', async () => {
    const { api } = await newUser();
    const f = await api.post('/api/practice/feynman').send({ topic: 'Momentum', explanation: 'Momentum is mass times velocity and it is conserved.' });
    expect(f.status).toBe(503);
    expect(f.body.error.code).toBe('ai_unavailable');
    const g = await api.post('/api/answers/grade').send({ question: 'Explain momentum', marks: 5, answerText: 'It is m v.' });
    expect(g.status).toBe(503);
    expect((await api.get('/api/answers')).body.submissions).toEqual([]);
  });
});
