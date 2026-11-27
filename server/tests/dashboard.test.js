import { describe, it, expect } from 'vitest';
import { anon, newUser } from './helpers.js';
import { query } from '../config/db.js';
import { addDays, dateRange, mondayOf, parseDate, todayIso } from '../services/taskDto.js';

const today = todayIso();
const monday = mondayOf(today);
const at = (iso, minutes = 0) => new Date(parseDate(iso).getTime() + minutes * 60000);

const subject = async (userId, name) =>
  (await query('INSERT INTO subjects (user_id, name) VALUES ($1, $2) RETURNING id', [userId, name])).rows[0].id;

const concept = async (userId, { label, subjectId = null, mastery = 0, evidence = 0 }) =>
  (await query(
    `INSERT INTO concepts (user_id, subject_id, label, mastery, evidence_count, mastery_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, subjectId, label, mastery, evidence, evidence ? new Date() : null]
  )).rows[0].id;

const session = (userId, { kind = 'focus', start, minutes }) =>
  query('INSERT INTO study_sessions (user_id, kind, started_at, ended_at, minutes) VALUES ($1, $2, $3, $4, $5)',
    [userId, kind, start, new Date(start.getTime() + minutes * 60000), minutes]);

const task = (userId, { title, minutes = 25, status = 'todo', date = null }) =>
  query('INSERT INTO tasks (user_id, title, minutes, status, scheduled_date) VALUES ($1, $2, $3, $4, $5)', [userId, title, minutes, status, date]);

const card = async (userId, dueAt, subjectId = null) =>
  (await query('INSERT INTO flashcards (user_id, subject_id, front, back, due_at) VALUES ($1, $2, $3, $4, $5) RETURNING id', [userId, subjectId, 'Front', 'Back', dueAt])).rows[0].id;

const question = async userId =>
  (await query(`INSERT INTO quiz_questions (user_id, question, options, correct_index) VALUES ($1, 'Q?', '["a","b"]', 0) RETURNING id`, [userId])).rows[0].id;

const attempt = (userId, qid, { correct, confidence = null, when = new Date() }) =>
  query('INSERT INTO quiz_attempts (user_id, question_id, selected_index, is_correct, confidence, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
    [userId, qid, correct ? 0 : 1, correct, confidence, when]);

// ---------------------------------------------------------------------------
describe('GET /dashboard', () => {
  it('returns an empty but complete dashboard for a new user', async () => {
    const { api, user } = await newUser({ name: 'Nadia' });
    const res = await api.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: user.id, name: 'Nadia', dailyHours: 2 });
    expect(res.body.user.password_hash).toBeUndefined();
    expect(res.body.stats).toEqual({
      streakDays: 0, hoursThisWeek: 0, focusMinutesToday: 0, tasksDoneToday: 0, tasksToday: 0, cardsDue: 0, openGaps: 0, readiness: 0,
    });
    expect(res.body).toMatchObject({ today: [], nextExam: null, subjects: [], recentMaterials: [], forecast: null, priorities: [] });
  });

  it('counts hours this week from focus sessions, not tasks', async () => {
    const { api, user } = await newUser();
    await session(user.id, { start: at(today, 1), minutes: 50 });
    await session(user.id, { start: at(monday, 10 * 60), minutes: 40 });
    await session(user.id, { kind: 'break', start: at(today, 2), minutes: 30 });
    await session(user.id, { start: at(addDays(monday, -1), 9 * 60), minutes: 120 }); // last week
    await task(user.id, { title: 'Big done task', minutes: 200, status: 'done', date: today });

    const { stats } = (await api.get('/api/dashboard')).body;
    expect(stats.hoursThisWeek).toBe(1.5);
    expect(stats.focusMinutesToday).toBe(monday === today ? 90 : 50);
  });

  it('aggregates tasks, cards, gaps, readiness, exams, subjects, materials, forecast and priorities', async () => {
    const { api, user } = await newUser();
    const uid = user.id;
    const os = await subject(uid, 'OS');
    const maths = await subject(uid, 'Maths');
    const c1 = await concept(uid, { label: 'Paging', subjectId: os, mastery: 40, evidence: 3 });
    await concept(uid, { label: 'Deadlocks', subjectId: os, mastery: 80, evidence: 2 });
    await concept(uid, { label: 'Semaphores', subjectId: os }); // no evidence: not in readiness
    await query(`INSERT INTO learning_gaps (user_id, concept_id, reason, status) VALUES ($1, $2, 'weak', 'open')`, [uid, c1]);
    const healedConcept = await concept(uid, { label: 'Threads', subjectId: os, mastery: 85, evidence: 4 });
    await query(`INSERT INTO learning_gaps (user_id, concept_id, reason, status) VALUES ($1, $2, 'weak', 'healed')`, [uid, healedConcept]);

    await task(uid, { title: 'Today 1', minutes: 30, date: today });
    await task(uid, { title: 'Today 2', minutes: 20, status: 'done', date: today });
    await task(uid, { title: 'Tomorrow', minutes: 20, date: addDays(today, 1) });
    await card(uid, new Date(Date.now() - 60000), os);
    await card(uid, new Date(Date.now() - 86400000), os);
    await card(uid, new Date(Date.now() + 86400000), os);

    const later = (await query('INSERT INTO exams (user_id, name, exam_date) VALUES ($1, $2, $3) RETURNING id', [uid, 'Later', addDays(today, 30)])).rows[0].id;
    const next = (await query('INSERT INTO exams (user_id, name, exam_date) VALUES ($1, $2, $3) RETURNING id', [uid, 'OS Final', addDays(today, 9)])).rows[0].id;
    await query('INSERT INTO exam_subjects (exam_id, subject_id) VALUES ($1, $2)', [next, os]);
    await query('INSERT INTO exams (user_id, name, exam_date) VALUES ($1, $2, $3)', [uid, 'Past', addDays(today, -3)]);

    for (let i = 1; i <= 5; i++) {
      await query(`INSERT INTO materials (user_id, subject_id, name, type, ingest_status, created_at) VALUES ($1, $2, $3, 'PDF', 'ready', $4)`,
        [uid, os, `Lecture ${i}.pdf`, new Date(Date.now() - (10 - i) * 60000)]);
    }

    const res = await api.get('/api/dashboard');
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b.stats).toMatchObject({ tasksToday: 2, tasksDoneToday: 1, cardsDue: 2, openGaps: 1 });
    // Dashboard readiness is the same exam-weighted score the Gaps page shows
    const gapsRes = await api.get('/api/gaps');
    expect(b.stats.readiness).toBe(gapsRes.body.readiness.overall);
    expect(b.stats.readiness).toBeGreaterThan(0);
    expect(b.today.map(t => t.title)).toEqual(['Today 1', 'Today 2']);
    expect(b.nextExam).toMatchObject({ id: next, name: 'OS Final', daysLeft: 9, subjectIds: [os] });
    expect(later).not.toBe(next);

    expect(b.subjects.map(s => s.name)).toEqual(['Maths', 'OS']);
    const osDto = b.subjects.find(s => s.id === os);
    expect(osDto).toMatchObject({ conceptCount: 4, materialCount: 5, progress: Math.round((40 + 80 + 0 + 85) / 4) });
    expect(b.subjects.find(s => s.id === maths)).toMatchObject({ conceptCount: 0, materialCount: 0, progress: 0 });

    expect(b.recentMaterials).toHaveLength(4);
    expect(b.recentMaterials[0]).toMatchObject({ name: 'Lecture 5.pdf', subjectName: 'OS', ingestStatus: 'ready', hasFile: false, conceptCount: 0 });

    expect(b.forecast).toEqual({ today: expect.any(Number), examDay: expect.any(Number) });
    expect(b.forecast.examDay).toBeLessThanOrEqual(b.forecast.today); // nothing planned yet → forgetting only
    expect(b.priorities.length).toBeGreaterThan(0);
    expect(b.priorities.length).toBeLessThanOrEqual(3);
    expect(b.priorities[0]).toMatchObject({ label: 'Semaphores', reason: expect.any(String) });
    expect(b.priorities.some(p => p.label === 'Threads')).toBe(false); // mastered
  });

  it("never includes another user's data", async () => {
    const a = await newUser();
    const b = await newUser();
    const s = await subject(a.user.id, 'Private');
    await concept(a.user.id, { label: 'Private topic', subjectId: s, mastery: 30, evidence: 2 });
    await task(a.user.id, { title: 'A task', date: today });
    await card(a.user.id, new Date(Date.now() - 60000));
    await session(a.user.id, { start: at(today, 1), minutes: 60 });
    await query('INSERT INTO exams (user_id, name, exam_date) VALUES ($1, $2, $3)', [a.user.id, 'A exam', addDays(today, 5)]);
    await query(`INSERT INTO materials (user_id, name, type) VALUES ($1, 'A notes.pdf', 'PDF')`, [a.user.id]);

    const res = (await b.api.get('/api/dashboard')).body;
    expect(res.user.id).toBe(b.user.id);
    expect(res.stats).toMatchObject({ hoursThisWeek: 0, tasksToday: 0, cardsDue: 0, readiness: 0 });
    expect(res).toMatchObject({ today: [], nextExam: null, subjects: [], recentMaterials: [], priorities: [], forecast: null });

    const an = (await b.api.get('/api/analytics?days=7')).body;
    expect(an.totals).toEqual({ minutes: 0, reviews: 0, attempts: 0, accuracy: null });
    expect(an.dueForecast.every(d => d.count === 0)).toBe(true);
    expect(an.masteryBySubject).toEqual([]);
  });

  it('requires authentication', async () => {
    expect((await anon.get('/api/dashboard')).status).toBe(401);
    expect((await anon.get('/api/analytics')).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
describe('GET /analytics', () => {
  it('zero-fills days and weeks and aggregates activity', async () => {
    const { api, user } = await newUser();
    const uid = user.id;
    const s = await subject(uid, 'Physics');
    await concept(uid, { label: 'Optics', subjectId: s, mastery: 60, evidence: 2 });
    await concept(uid, { label: 'Waves', subjectId: s, mastery: 20, evidence: 2 });
    await concept(uid, { label: 'Loose idea', mastery: 50, evidence: 1 });

    const threeAgo = addDays(today, -3);
    await session(uid, { start: at(today, 1), minutes: 25 });
    await session(uid, { start: at(threeAgo, 12 * 60), minutes: 45 });
    await session(uid, { start: at(threeAgo, 14 * 60), minutes: 15 });
    await session(uid, { kind: 'break', start: at(today, 30), minutes: 5 });
    await session(uid, { start: at(addDays(today, -20), 60), minutes: 99 }); // outside a 7-day window

    const f = await card(uid, new Date(Date.now() - 2 * 86400000), s); // overdue → counts today
    await card(uid, at(addDays(today, 2), 9 * 60), s);
    await card(uid, at(addDays(today, 2), 10 * 60), s);
    await card(uid, at(addDays(today, 30), 0), s); // beyond 14 days
    await query('INSERT INTO review_logs (user_id, flashcard_id, rating, reviewed_at) VALUES ($1, $2, 3, $3), ($1, $2, 1, $3), ($1, $2, 4, $4)',
      [uid, f, at(today, 5), at(threeAgo, 5)]);

    const q = await question(uid);
    await attempt(uid, q, { correct: true, confidence: 3, when: at(today, 3) });
    await attempt(uid, q, { correct: false, confidence: 3, when: at(today, 4) });
    await attempt(uid, q, { correct: true, confidence: 2, when: at(threeAgo, 3) });
    await attempt(uid, q, { correct: false, confidence: 1, when: at(threeAgo, 4) });
    await attempt(uid, q, { correct: true, when: at(threeAgo, 5) });
    await query(`INSERT INTO xp_events (user_id, event, amount, created_at) VALUES ($1, 'quiz_correct', 5, $2), ($1, 'task_done', 10, $3)`,
      [uid, at(today, 6), at(threeAgo, 6)]);

    const res = await api.get('/api/analytics?days=7');
    expect(res.status).toBe(200);
    const b = res.body;
    const window = dateRange(addDays(today, -6), today);
    expect(b.studyMinutesByDay.map(d => d.date)).toEqual(window);
    const minutes = Object.fromEntries(b.studyMinutesByDay.map(d => [d.date, d.minutes]));
    expect(minutes[today]).toBe(25);
    expect(minutes[threeAgo]).toBe(60);
    expect(b.studyMinutesByDay.filter(d => d.date !== today && d.date !== threeAgo).every(d => d.minutes === 0)).toBe(true);

    const reviews = Object.fromEntries(b.reviewsByDay.map(d => [d.date, d.count]));
    expect(b.reviewsByDay).toHaveLength(7);
    expect(reviews[today]).toBe(2);
    expect(reviews[threeAgo]).toBe(1);

    expect(b.dueForecast.map(d => d.date)).toEqual(dateRange(today, addDays(today, 13)));
    expect(b.dueForecast[0].count).toBe(1);
    expect(b.dueForecast[2].count).toBe(2);
    expect(b.dueForecast.reduce((n, d) => n + d.count, 0)).toBe(3);

    const xp = Object.fromEntries(b.xpByDay.map(d => [d.date, d.xp]));
    expect(b.xpByDay).toHaveLength(7);
    expect(xp[today]).toBe(5);
    expect(xp[threeAgo]).toBe(10);

    // Weeks: every Monday from the window start to this week, empty weeks have no accuracy
    const weeks = b.accuracyByWeek.map(w => w.week);
    expect(weeks[0]).toBe(mondayOf(addDays(today, -6)));
    expect(weeks[weeks.length - 1]).toBe(monday);
    expect(b.accuracyByWeek.reduce((n, w) => n + w.attempts, 0)).toBe(5);
    for (const w of b.accuracyByWeek) if (!w.attempts) expect(w.accuracy).toBeNull();

    expect(b.calibration).toEqual({ sureCorrect: 1, sureWrong: 1, unsureCorrect: 1, unsureWrong: 0, guessCorrect: 0, guessWrong: 1 });
    expect(b.totals).toEqual({ minutes: 85, reviews: 3, attempts: 5, accuracy: 60 });

    expect(b.masteryBySubject).toEqual([
      { subjectId: s, subject: 'Physics', mastery: 40, concepts: 2 },
      { subjectId: null, subject: 'No subject', mastery: 50, concepts: 1 },
    ]);

    const month = (await api.get('/api/analytics')).body;
    expect(month.studyMinutesByDay).toHaveLength(30);
    expect(month.totals.minutes).toBe(184);
    expect((await api.get('/api/analytics?days=1000')).status).toBe(400);
    expect((await api.get('/api/analytics?days=abc')).status).toBe(400);
  });
});
