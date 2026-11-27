import { describe, it, expect } from 'vitest';
import { anon, newUser } from './helpers.js';
import { query } from '../config/db.js';
import { addDays, dateRange, mondayOf, parseDate, todayIso, weekday } from '../services/taskDto.js';
import { escapeText, foldLine } from '../services/icsService.js';
import { projectMastery } from '../services/forecastService.js';

// ---------------------------------------------------------------------------
// Fixtures (direct SQL)
// ---------------------------------------------------------------------------
const today = todayIso();

const settings = (userId, dailyHours, busyWeekdays = []) =>
  query('UPDATE users SET daily_hours = $2, busy_weekdays = $3 WHERE id = $1', [userId, dailyHours, busyWeekdays]);

const subject = async (userId, name) =>
  (await query('INSERT INTO subjects (user_id, name) VALUES ($1, $2) RETURNING id', [userId, name])).rows[0].id;

const concept = async (userId, { label, subjectId = null, mastery = 0, evidence = 0, updatedAt = new Date() }) =>
  (await query(
    `INSERT INTO concepts (user_id, subject_id, label, mastery, evidence_count, mastery_updated_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, subjectId, label, mastery, evidence, evidence ? updatedAt : null]
  )).rows[0].id;

async function exam(userId, { name = 'OS Final', date, subjectIds = [] }) {
  const id = (await query('INSERT INTO exams (user_id, name, exam_date) VALUES ($1, $2, $3) RETURNING id', [userId, name, date])).rows[0].id;
  for (const s of subjectIds) await query('INSERT INTO exam_subjects (exam_id, subject_id) VALUES ($1, $2)', [id, s]);
  return id;
}

const task = async (userId, t) =>
  (await query(
    `INSERT INTO tasks (user_id, title, minutes, status, priority, kind, source, subject_id, concept_id, exam_id, scheduled_date, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
    [userId, t.title, t.minutes ?? 25, t.status ?? 'todo', t.priority ?? 2, t.kind ?? 'custom', t.source ?? 'user',
      t.subjectId ?? null, t.conceptId ?? null, t.examId ?? null, t.date ?? null, t.status === 'done' ? new Date() : null]
  )).rows[0].id;

async function paper(userId, subjectId, questions) {
  const pid = (await query(`INSERT INTO past_papers (user_id, subject_id, title, status) VALUES ($1, $2, 'Past paper', 'ready') RETURNING id`, [userId, subjectId])).rows[0].id;
  for (const [i, q] of questions.entries()) {
    const qid = (await query('INSERT INTO paper_questions (user_id, paper_id, number, text, marks) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [userId, pid, String(i + 1), `Question ${i + 1}`, q.marks])).rows[0].id;
    for (const c of q.concepts) await query('INSERT INTO question_concepts (paper_question_id, concept_id) VALUES ($1, $2)', [qid, c]);
  }
  return pid;
}

async function cards(userId, subjectId, n, dueAt = new Date(Date.now() - 3600_000)) {
  for (let i = 0; i < n; i++) {
    await query('INSERT INTO flashcards (user_id, subject_id, front, back, due_at) VALUES ($1, $2, $3, $4, $5)', [userId, subjectId, `Q${i}`, `A${i}`, dueAt]);
  }
}

const tasksOf = async userId =>
  (await query('SELECT * FROM tasks WHERE user_id = $1 ORDER BY scheduled_date NULLS LAST, id', [userId])).rows;

function minutesByDay(rows) {
  const m = new Map();
  for (const t of rows) if (t.scheduled_date) m.set(t.scheduled_date, (m.get(t.scheduled_date) || 0) + t.minutes);
  return m;
}

// ---------------------------------------------------------------------------
describe('GET /planner', () => {
  it('returns Monday–Sunday with capacity, busy days, planned/done minutes, unscheduled and overdue', async () => {
    const { api, user } = await newUser();
    await settings(user.id, 2.5, [3]); // Wednesdays off
    const monday = mondayOf(today);
    await task(user.id, { title: 'Done block', minutes: 30, status: 'done', date: monday });
    await task(user.id, { title: 'Open block', minutes: 20, date: monday });
    await task(user.id, { title: 'Someday', minutes: 15 });
    await task(user.id, { title: 'Someday done', minutes: 15, status: 'done' });
    await task(user.id, { title: 'Missed', minutes: 25, date: addDays(today, -10) });
    const examId = await exam(user.id, { date: addDays(today, 5) });

    const res = await api.get('/api/planner');
    expect(res.status).toBe(200);
    const { days, unscheduled, overdue, exams } = res.body;
    expect(days.map(d => d.date)).toEqual(dateRange(monday, addDays(monday, 6)));
    for (const d of days) {
      expect(d.isBusy).toBe(weekday(d.date) === 3);
      expect(d.capacityMinutes).toBe(d.isBusy ? 0 : 150);
    }
    expect(days[0].plannedMinutes).toBe(50);
    expect(days[0].doneMinutes).toBe(30);
    expect(days[0].tasks.map(t => t.title)).toEqual(['Open block', 'Done block']);
    expect(days[0].tasks[0]).toMatchObject({ minutes: 20, status: 'todo', source: 'user', scheduledDate: monday, subjectName: null });
    expect(unscheduled.map(t => t.title)).toEqual(['Someday']);
    expect(overdue.map(t => t.title)).toContain('Missed');
    expect(overdue.every(t => t.status !== 'done' && t.scheduledDate < today)).toBe(true);
    expect(exams).toEqual([expect.objectContaining({ id: examId, daysLeft: 5, subjectIds: [] })]);
    expect(res.body.settings).toEqual({ dailyHours: 2.5, busyWeekdays: [3] });
  });

  it('honours from/to and validates the range', async () => {
    const { api } = await newUser();
    const ok = await api.get(`/api/planner?from=${today}&to=${addDays(today, 13)}`);
    expect(ok.status).toBe(200);
    expect(ok.body.days).toHaveLength(14);
    expect((await api.get(`/api/planner?from=${today}`)).body.days).toHaveLength(7);
    expect((await api.get('/api/planner?from=2026-13-01')).status).toBe(400);
    expect((await api.get('/api/planner?from=2026-02-30')).status).toBe(400);
    expect((await api.get(`/api/planner?from=${today}&to=${addDays(today, -1)}`)).status).toBe(400);
    expect((await api.get(`/api/planner?from=${today}&to=${addDays(today, 62)}`)).status).toBe(400);
    expect((await api.get(`/api/planner?from=${today}&to=${addDays(today, 61)}`)).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('POST /planner/generate', () => {
  async function setup() {
    const ctx = await newUser();
    const uid = ctx.user.id;
    const busy = weekday(addDays(today, 1));
    await settings(uid, 1, [busy]); // 60 min/day, tomorrow's weekday is busy
    const os = await subject(uid, 'OS');
    const other = await subject(uid, 'History');
    const tlb = await concept(uid, { label: 'TLB caching', subjectId: os, mastery: 20, evidence: 3 });
    const sched = await concept(uid, { label: 'Process scheduling', subjectId: os, mastery: 70, evidence: 3 });
    const fs = await concept(uid, { label: 'File systems', subjectId: os, mastery: 20, evidence: 3 });
    await concept(uid, { label: 'Treaty of Rome', subjectId: other, mastery: 0 });
    await paper(uid, os, [{ marks: 13, concepts: [tlb] }, { marks: 3, concepts: [sched] }]);
    await cards(uid, os, 12);
    const examDate = addDays(today, 8);
    const examId = await exam(uid, { date: examDate, subjectIds: [os] });
    const userTask = await task(uid, { title: 'My own revision', minutes: 30, date: today });
    const doneTask = await task(uid, { title: 'Earlier planner block', minutes: 20, status: 'done', source: 'planner', date: addDays(today, 3) });
    const stale = await task(uid, { title: 'Stale planner block', minutes: 45, source: 'planner', date: addDays(today, 2) });
    const overduePlanner = await task(uid, { title: 'Missed planner block', minutes: 25, source: 'planner', date: addDays(today, -1) });
    return { ...ctx, uid, os, tlb, sched, fs, examId, examDate, userTask, doneTask, stale, overduePlanner, busyDate: addDays(today, 1) };
  }

  it('fills days within capacity, skips busy and exam days, keeps user/done tasks, and ranks by marks per hour', async () => {
    const s = await setup();
    const res = await s.api.post('/api/planner/generate').send({ examId: s.examId });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ removed: 1, days: 8, examId: s.examId, from: today, to: addDays(s.examDate, -1) });
    expect(res.body.created).toBeGreaterThan(0);
    expect(res.body.xp.awarded).toBe(5);

    const rows = await tasksOf(s.uid);
    const ids = rows.map(r => r.id);
    expect(ids).toContain(s.userTask);
    expect(ids).toContain(s.doneTask);
    expect(ids).toContain(s.overduePlanner); // not in the future, so not replaced
    expect(ids).not.toContain(s.stale);

    // Capacity is never exceeded (including the user's own tasks); nothing on busy days or on/after the exam
    for (const [date, minutes] of minutesByDay(rows.filter(r => r.scheduled_date >= today))) expect(minutes, date).toBeLessThanOrEqual(60);
    const planned = rows.filter(r => r.source === 'planner' && r.status !== 'done' && r.scheduled_date >= today);
    expect(planned).toHaveLength(res.body.created);
    expect(planned.some(r => r.scheduled_date === s.busyDate)).toBe(false);
    expect(planned.every(r => r.scheduled_date < s.examDate)).toBe(true);
    expect(planned.every(r => r.exam_id === s.examId)).toBe(true);

    // Flashcard reviews, grouped per subject, ≈0.5 min per card with a 10 min minimum
    const review = planned.find(r => r.kind === 'review');
    expect(review).toMatchObject({ title: 'Review 12 OS flashcards', minutes: 10, scheduled_date: today, subject_id: s.os, priority: 1 });

    // Marks per hour: weak + heavily examined topic first, specific title, linked to concept and subject
    const study = planned.filter(r => r.kind === 'practice' && r.concept_id);
    const first = c => study.filter(r => r.concept_id === c).sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))[0];
    expect(first(s.tlb)).toMatchObject({ title: 'Study TLB caching (13 marks in past papers)', subject_id: s.os, priority: 1 });
    expect(first(s.tlb).scheduled_date <= first(s.sched).scheduled_date).toBe(true);
    // A topic never asked in past papers has zero weight → lowest priority
    if (first(s.fs)) expect(first(s.fs).priority).toBe(3);
    // Topics outside the exam's subjects are not planned
    expect(planned.some(r => r.title.includes('Treaty of Rome'))).toBe(false);

    // Run-up: mock exam two days before, revision only in the last three days
    const mock = planned.find(r => r.title.startsWith('Mock exam for OS Final'));
    expect(mock?.scheduled_date).toBe(addDays(s.examDate, -2));
    const revision = planned.filter(r => r.kind === 'revision');
    expect(revision.length).toBeGreaterThan(0);
    expect(revision.every(r => r.scheduled_date >= addDays(s.examDate, -3))).toBe(true);
    expect(revision[0].title).toMatch(/^Revise TLB caching/);
  });

  it('is idempotent when run twice', async () => {
    const s = await setup();
    const first = await s.api.post('/api/planner/generate').send({ examId: s.examId });
    const snapshot = async () => (await tasksOf(s.uid)).filter(r => r.source === 'planner' && r.status !== 'done')
      .map(r => `${r.scheduled_date}|${r.title}|${r.minutes}|${r.kind}|${r.priority}`).sort();
    const before = await snapshot();
    const second = await s.api.post('/api/planner/generate').send({ examId: s.examId });
    expect(second.status).toBe(200);
    expect(second.body.removed).toBe(first.body.created);
    expect(second.body.created).toBe(first.body.created);
    expect(second.body.xp.awarded).toBe(0); // same exam, same day
    expect(await snapshot()).toEqual(before);
  });

  it('defaults to the next exam and plans 14 days when there is none', async () => {
    const { api, user } = await newUser();
    const c = await concept(user.id, { label: 'Recursion', mastery: 30, evidence: 2 });
    const res = await api.post('/api/planner/generate').send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ days: 14, examId: null, from: today, to: addDays(today, 13) });
    const rows = await tasksOf(user.id);
    expect(rows.find(r => r.concept_id === c)?.title).toBe('Study Recursion (mastery 30%)');
    expect(rows.every(r => r.kind !== 'revision')).toBe(true);

    const examId = await exam(user.id, { date: addDays(today, 4) });
    const again = await api.post('/api/planner/generate').send({});
    expect(again.body).toMatchObject({ examId, days: 4, to: addDays(today, 3) });
  });

  it('plans root causes before the gap, and unread pages of materials', async () => {
    const { api, user } = await newUser();
    const uid = user.id;
    await settings(uid, 3);
    const root = await concept(uid, { label: 'Paging', mastery: 15, evidence: 4 });
    const vm = await concept(uid, { label: 'Virtual memory', mastery: 30, evidence: 4 });
    await query(`INSERT INTO learning_gaps (user_id, concept_id, root_concept_id, severity, reason) VALUES ($1, $2, $3, 'critical', 'weak')`, [uid, vm, root]);
    const mat = (await query(`INSERT INTO materials (user_id, name, type, page_count, ingest_status) VALUES ($1, 'Lecture 3.pdf', 'PDF', 30, 'ready') RETURNING id`, [uid])).rows[0].id;
    for (let p = 1; p <= 10; p++) await query('INSERT INTO reading_progress (user_id, material_id, page, seconds_spent) VALUES ($1, $2, $3, 60)', [uid, mat, p]);
    await query('INSERT INTO reading_progress (user_id, material_id, page, seconds_spent) VALUES ($1, $2, 11, 5)', [uid, mat]); // skimmed, not read

    const res = await api.post('/api/planner/generate').send({});
    expect(res.status).toBe(200);
    const rows = (await tasksOf(uid)).filter(r => r.source === 'planner');
    const fix = rows.find(r => r.title === 'Fix root cause: Paging');
    const gap = rows.find(r => r.title === 'Close gap: Virtual memory');
    expect(fix).toMatchObject({ kind: 'gap', concept_id: root, priority: 1 });
    expect(gap).toMatchObject({ kind: 'gap', concept_id: vm });
    expect(fix.minutes).toBeGreaterThanOrEqual(25);
    expect(fix.minutes).toBeLessThanOrEqual(40);
    expect(fix.id).toBeLessThan(gap.id); // root first
    expect(rows.some(r => r.concept_id === vm && r.kind === 'practice')).toBe(false); // the gap item covers it
    const reading = rows.filter(r => r.kind === 'reading');
    expect(reading.map(r => r.title)).toEqual(['Read Lecture 3.pdf, pages 11–25', 'Read Lecture 3.pdf, pages 26–30']);
    expect(reading[0]).toMatchObject({ material_id: mat, minutes: 45 });
  });

  it('splits reading into blocks that fit small days, with page ranges matching the minutes', async () => {
    const { api, user } = await newUser();
    await settings(user.id, 0.5); // 30 min/day
    await query(`INSERT INTO materials (user_id, name, type, page_count, ingest_status) VALUES ($1, 'Book.pdf', 'PDF', 30, 'ready')`, [user.id]);
    await query(`INSERT INTO materials (user_id, name, type, ingest_status) VALUES ($1, 'Broken.pdf', 'PDF', 'failed')`, [user.id]);
    await api.post('/api/planner/generate').send({});
    const reading = (await tasksOf(user.id)).filter(r => r.kind === 'reading');
    expect(reading.map(r => [r.scheduled_date, r.title, r.minutes])).toEqual([
      [today, 'Read Book.pdf, pages 1–10', 30],
      [addDays(today, 1), 'Read Book.pdf, pages 11–20', 30],
      [addDays(today, 2), 'Read Book.pdf, pages 21–30', 30],
    ]);
  });

  it('rejects other users\' exams and invalid bodies', async () => {
    const a = await newUser();
    const b = await newUser();
    const examId = await exam(a.user.id, { date: addDays(today, 10) });
    expect((await b.api.post('/api/planner/generate').send({ examId })).status).toBe(404);
    expect((await b.api.post('/api/planner/generate').send({ from: 'tomorrow' })).status).toBe(400);
    const past = await exam(a.user.id, { date: addDays(today, -1) });
    expect((await a.api.post('/api/planner/generate').send({ examId: past })).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe('POST /planner/rebalance', () => {
  it('moves overdue undone tasks into free capacity, priority first', async () => {
    const { api, user } = await newUser();
    const other = await newUser();
    await settings(user.id, 1);
    await task(user.id, { title: 'Already today', minutes: 30, date: today });
    const high = await task(user.id, { title: 'Overdue high', minutes: 40, priority: 1, date: addDays(today, -1) });
    const low = await task(user.id, { title: 'Overdue low', minutes: 30, priority: 3, date: addDays(today, -2) });
    const done = await task(user.id, { title: 'Done long ago', minutes: 30, status: 'done', date: addDays(today, -3) });
    const foreign = await task(other.user.id, { title: 'Not mine', minutes: 10, date: addDays(today, -1) });

    const res = await api.post('/api/planner/rebalance');
    expect(res.status).toBe(200);
    expect(res.body.moved).toBe(2);
    const by = Object.fromEntries((await tasksOf(user.id)).map(r => [r.id, r.scheduled_date]));
    expect(by[high]).toBe(addDays(today, 1)); // 40 min doesn't fit in today's 30 free minutes
    expect(by[low]).toBe(today);
    expect(by[done]).toBe(addDays(today, -3));
    const f = (await query('SELECT scheduled_date FROM tasks WHERE id = $1', [foreign])).rows[0];
    expect(f.scheduled_date).toBe(addDays(today, -1));
    expect((await api.get('/api/planner')).body.overdue).toEqual([]);
    expect((await api.post('/api/planner/rebalance')).body.moved).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe('GET /planner/priorities', () => {
  it('ranks topics by marks per hour with weights from past papers', async () => {
    const { api, user } = await newUser();
    const uid = user.id;
    const s = await subject(uid, 'Networks');
    const a = await concept(uid, { label: 'Routing', subjectId: s, mastery: 30, evidence: 2 });
    const b = await concept(uid, { label: 'Subnetting', subjectId: s, mastery: 30, evidence: 2 });
    const c = await concept(uid, { label: 'DNS', subjectId: s, mastery: 90, evidence: 5 });
    // Question 2 maps to two concepts, so its 6 marks are split 3/3
    await paper(uid, s, [{ marks: 10, concepts: [a] }, { marks: 6, concepts: [a, b] }, { marks: 4, concepts: [c] }]);
    const examId = await exam(uid, { name: 'Networks', date: addDays(today, 20), subjectIds: [s] });

    const res = await api.get('/api/planner/priorities');
    expect(res.status).toBe(200);
    expect(res.body.examId).toBe(examId);
    const t = res.body.topics;
    expect(t.map(x => x.label)).toEqual(['Routing', 'Subnetting', 'DNS']);
    expect(t[0]).toMatchObject({ conceptId: a, subjectName: 'Networks', mastery: 30, examWeight: 0.65, minutes: 50 });
    expect(t[1].examWeight).toBe(0.15);
    expect(t[2].examWeight).toBe(0.2);
    // marks per hour = weight × 100 × (1 − mastery/100) / hours
    expect(t[0].marksPerHour).toBeCloseTo((0.65 * 100 * 0.7) / (50 / 60), 1);
    expect(t[0].expectedGain).toBeCloseTo(70 * (1 - Math.exp(-50 / 60)), 1);
    expect(t[0].reason).toMatch(/16 marks across 1 past paper/);
    expect(t[2].reason).toMatch(/already strong/);
    expect((await api.get('/api/planner/priorities?examId=abc')).status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe('GET /planner/ics', () => {
  it('exports a valid iCalendar file with escaping and folding', async () => {
    const { api, user, token } = await newUser();
    const examId = await exam(user.id, { name: 'Maths; Paper 1', date: addDays(today, 3) });
    const long = 'Study the relationship between eigenvalues, eigenvectors and diagonalisation in depth today';
    const t1 = await task(user.id, { title: long, minutes: 45, date: today, examId });
    const t2 = await task(user.id, { title: 'Read ch. 2; notes, part 1\nthen quiz', minutes: 20, date: addDays(today, 1) });
    await task(user.id, { title: 'Unscheduled thing', minutes: 20 });

    const res = await api.get('/api/planner/ics');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/calendar/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="studyos-plan\.ics"/);
    const text = res.text;
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/); // only CRLF line breaks
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);

    const unfolded = text.replace(/\r\n /g, '');
    expect(unfolded).toContain(`UID:task-${t1}@studyos`);
    expect(unfolded).toContain(`UID:task-${t2}@studyos`);
    expect(unfolded).toContain(`UID:exam-${examId}@studyos`);
    expect(unfolded).toContain(`SUMMARY:${long.replace(/,/g, '\\,')}`);
    expect(unfolded).toContain('SUMMARY:Read ch. 2\\; notes\\, part 1\\nthen quiz');
    expect(unfolded).toContain('SUMMARY:Exam: Maths\\; Paper 1');
    expect(unfolded).toContain(`DTSTART;VALUE=DATE:${addDays(today, 3).replace(/-/g, '')}`);
    expect(unfolded).toContain(`DTEND;VALUE=DATE:${addDays(today, 4).replace(/-/g, '')}`);
    expect(unfolded).not.toContain('Unscheduled thing');
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);

    // ?token= works for plain <a href> downloads
    const viaToken = await anon.get(`/api/planner/ics?token=${token}`);
    expect(viaToken.status).toBe(200);
    expect(viaToken.text).toContain(`UID:task-${t1}@studyos`);
  });

  it('folds multi-byte text without splitting characters', () => {
    const line = `SUMMARY:${'Überprüfung – Wärmelehre '.repeat(6)}`;
    const folded = foldLine(line);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (const [i, p] of parts.entries()) {
      expect(Buffer.byteLength(p, 'utf8')).toBeLessThanOrEqual(75);
      if (i > 0) expect(p.startsWith(' ')).toBe(true);
    }
    expect(parts.map((p, i) => (i ? p.slice(1) : p)).join('')).toBe(line);
    expect(escapeText('a\\b;c,d\r\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });
});

// ---------------------------------------------------------------------------
describe('GET /forecast', () => {
  it('returns an empty forecast without an exam', async () => {
    const { api } = await newUser();
    const res = await api.get('/api/forecast');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ examId: null, examName: null, examDate: null, daysLeft: null, actions: [], byConcept: [] });
  });

  it('returns exam details with zero scores when the exam has no concepts', async () => {
    const { api, user } = await newUser();
    const examId = await exam(user.id, { name: 'Empty', date: addDays(today, 6) });
    const res = await api.get('/api/forecast');
    expect(res.body).toEqual({
      examId, examName: 'Empty', examDate: addDays(today, 6), daysLeft: 6,
      today: 0, examDay: 0, examDayNoStudy: 0, actions: [], byConcept: [],
    });
  });

  it('projects decay without study and gains from planned tasks', async () => {
    const { api, user } = await newUser();
    const uid = user.id;
    const s = await subject(uid, 'Algorithms');
    const a = await concept(uid, { label: 'Dynamic programming', subjectId: s, mastery: 40, evidence: 3 });
    await concept(uid, { label: 'Graphs', subjectId: s, mastery: 60, evidence: 3 });
    const examId = await exam(uid, { name: 'Algo', date: addDays(today, 10), subjectIds: [s] });

    const before = (await api.get(`/api/forecast?examId=${examId}`)).body;
    expect(before).toMatchObject({ examId, examName: 'Algo', daysLeft: 10 });
    expect(before.byConcept).toHaveLength(2);
    expect(before.byConcept.every(c => c.weight === 0.5)).toBe(true);
    expect(before.today).toBeCloseTo(50, 0);
    expect(before.examDay).toBe(before.examDayNoStudy);
    expect(before.examDayNoStudy).toBeLessThan(before.today); // forgetting
    expect(before.actions.length).toBeGreaterThan(0);
    expect(before.actions.length).toBeLessThanOrEqual(3);
    for (const x of before.actions) expect(x.label).toMatch(/^Study .+ for \d+ min \(\+\d+(\.\d)?%\)$/);
    expect(before.actions[0].conceptId).toBe(a); // weaker concept gains more per minute

    await task(uid, { title: 'DP practice', minutes: 40, conceptId: a, date: addDays(today, 2) });
    const after = (await api.get('/api/forecast')).body; // next exam by default
    expect(after.examId).toBe(examId);
    expect(after.examDay).toBeGreaterThan(after.examDayNoStudy);
    expect(after.examDayNoStudy).toBe(before.examDayNoStudy);
    const dp = after.byConcept.find(c => c.conceptId === a);
    expect(dp.onExamDay).toBeGreaterThan(before.byConcept.find(c => c.conceptId === a).onExamDay);

    // A generated plan should never lower the projection
    await api.post('/api/planner/generate').send({ examId });
    const planned = (await api.get('/api/forecast')).body;
    expect(planned.examDay).toBeGreaterThanOrEqual(planned.examDayNoStudy);
  });

  it('projectMastery decays between sessions and adds study gains', () => {
    const start = parseDate(today);
    const exam = parseDate(addDays(today, 30));
    expect(projectMastery(60, start, [], exam)).toBeCloseTo(30, 1); // one 30-day half-life
    const studied = projectMastery(60, start, [{ date: addDays(today, 15), minutes: 60 }], exam);
    expect(studied).toBeGreaterThan(30);
    expect(projectMastery(0, null, [], exam)).toBe(0);
  });

  it('keeps exams private', async () => {
    const a = await newUser();
    const b = await newUser();
    const examId = await exam(a.user.id, { date: addDays(today, 5) });
    expect((await b.api.get(`/api/forecast?examId=${examId}`)).status).toBe(404);
    expect((await b.api.get(`/api/planner/priorities?examId=${examId}`)).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
describe('planner isolation', () => {
  it("never shows or changes another user's tasks", async () => {
    const a = await newUser();
    const b = await newUser();
    const s = await subject(a.user.id, 'Secret');
    await concept(a.user.id, { label: 'Secret topic', subjectId: s, mastery: 10, evidence: 2 });
    await cards(a.user.id, s, 5);
    await task(a.user.id, { title: 'A today', minutes: 20, date: today });
    await task(a.user.id, { title: 'A unscheduled', minutes: 20 });
    await task(a.user.id, { title: 'A overdue', minutes: 20, date: addDays(today, -1) });
    await a.api.post('/api/planner/generate').send({});
    const aCount = (await tasksOf(a.user.id)).length;

    const gen = await b.api.post('/api/planner/generate').send({});
    expect(gen.body.created).toBe(0);
    expect(gen.body.removed).toBe(0);
    const view = (await b.api.get(`/api/planner?from=${today}&to=${addDays(today, 13)}`)).body;
    expect(view.days.flatMap(d => d.tasks)).toEqual([]);
    expect(view.unscheduled).toEqual([]);
    expect(view.overdue).toEqual([]);
    expect((await b.api.post('/api/planner/rebalance')).body.moved).toBe(0);
    expect((await b.api.get('/api/planner/priorities')).body.topics).toEqual([]);
    expect((await b.api.get('/api/planner/ics')).text).not.toContain('BEGIN:VEVENT');
    expect((await tasksOf(a.user.id)).length).toBe(aCount);
  });

  it('requires authentication', async () => {
    expect((await anon.get('/api/planner')).status).toBe(401);
    expect((await anon.get('/api/planner/ics')).status).toBe(401);
  });
});
