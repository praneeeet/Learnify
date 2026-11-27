import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { app, anon, newUser } from './helpers.js';
import { query } from '../config/db.js';
import { UPLOADS_ROOT } from '../middleware/upload.js';

let n = 0;
const uniqueEmail = () => `Reg_${Date.now()}_${process.pid}_${++n}@Test.Local`;
const as = token => {
  const wrap = method => url => request(app)[method](url).set('Authorization', `Bearer ${token}`);
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), delete: wrap('delete') };
};
const createdIds = [];
afterAll(async () => {
  if (createdIds.length) await query('DELETE FROM users WHERE id = ANY($1::int[])', [createdIds]);
});

async function register(body = {}) {
  const res = await anon.post('/api/auth/register').send({ name: 'Ada Lovelace', email: uniqueEmail(), password: 'secret123', ...body });
  if (res.body.user?.id) createdIds.push(res.body.user.id);
  return res;
}

describe('auth: register & login', () => {
  it('registers, returns a token and the public user shape', async () => {
    const email = uniqueEmail();
    const res = await register({ email: `  ${email} ` });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    const u = res.body.user;
    expect(u).toMatchObject({
      email: email.toLowerCase(), name: 'Ada Lovelace', avatarText: 'AL', xp: 0, level: 1, levelXp: 0, levelSpan: 100,
      streakDays: 0, longestStreak: 0, dailyHours: 2, focusMinutes: 25, breakMinutes: 5, busyWeekdays: [], theme: 'system', onboarded: false,
    });
    expect(typeof u.createdAt).toBe('string');
    expect(u).not.toHaveProperty('passwordHash');
    expect(u).not.toHaveProperty('password_hash');

    const me = await as(res.body.token).get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(u.id);
  });

  it('rejects a duplicate email regardless of case', async () => {
    const email = uniqueEmail();
    expect((await register({ email })).status).toBe(201);
    const dup = await register({ email: email.toUpperCase() });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('email_taken');
  });

  it.each([
    ['too short', { password: 'abc123' }, 'password'],
    ['no digit', { password: 'onlyletters' }, 'password'],
    ['no letter', { password: '1234567890' }, 'password'],
    ['bad email', { email: 'not-an-email' }, 'email'],
    ['missing name', { name: '' }, 'name'],
  ])('validates input: %s', async (_label, body, field) => {
    const res = await register(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('validation_error');
    expect(res.body.error.details.some(d => d.path === field)).toBe(true);
  });

  it('logs in with a case-insensitive email; bad credentials get one 401 message', async () => {
    const email = uniqueEmail();
    await register({ email, password: 'correct42horse' });
    const ok = await anon.post('/api/auth/login').send({ email: ` ${email.toUpperCase()} `, password: 'correct42horse' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe(email.toLowerCase());
    expect(typeof ok.body.token).toBe('string');

    const wrong = await anon.post('/api/auth/login').send({ email, password: 'wrong42horse' });
    const unknown = await anon.post('/api/auth/login').send({ email: uniqueEmail(), password: 'correct42horse' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(wrong.body.error.code).toBe('invalid_credentials');

    const empty = await anon.post('/api/auth/login').send({ email: '' });
    expect(empty.status).toBe(400);
  });
});

describe('me', () => {
  it('updates settings and validates ranges', async () => {
    const { api } = await newUser();
    const res = await api.patch('/api/me').send({
      name: 'Grace Hopper', dailyHours: 3.5, focusMinutes: 50, breakMinutes: 10, busyWeekdays: [6, 0, 6], theme: 'dark', onboarded: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      name: 'Grace Hopper', avatarText: 'GH', dailyHours: 3.5, focusMinutes: 50, breakMinutes: 10, busyWeekdays: [0, 6], theme: 'dark', onboarded: true,
    });
    expect((await api.get('/api/me')).body.user.dailyHours).toBe(3.5);

    for (const bad of [{ dailyHours: 20 }, { dailyHours: 0.2 }, { focusMinutes: 100 }, { breakMinutes: 0 }, { busyWeekdays: [7] }, { theme: 'blue' }]) {
      const r = await api.patch('/api/me').send(bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
  });

  it('changes the password only with the current one', async () => {
    const { api, email, password } = await newUser();
    const wrong = await api.post('/api/me/password').send({ currentPassword: 'nope12345', newPassword: 'brandnew99' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('wrong_password');
    const weak = await api.post('/api/me/password').send({ currentPassword: password, newPassword: 'short' });
    expect(weak.status).toBe(400);
    const ok = await api.post('/api/me/password').send({ currentPassword: password, newPassword: 'brandnew99' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true });
    expect((await anon.post('/api/auth/login').send({ email, password: 'brandnew99' })).status).toBe(200);
    expect((await anon.post('/api/auth/login').send({ email, password })).status).toBe(401);
  });

  it('reports XP, level and recent events', async () => {
    const { api } = await newUser();
    const t = await api.post('/api/tasks').send({ title: 'Read chapter 1' });
    await api.patch(`/api/tasks/${t.body.task.id}`).send({ status: 'done' });
    const res = await api.get('/api/me/xp');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ xp: 10, level: 1, levelXp: 10, levelSpan: 100, streakDays: 1, longestStreak: 1 });
    expect(res.body.recent[0]).toMatchObject({ event: 'task_done', amount: 10 });
    expect(typeof res.body.recent[0].createdAt).toBe('string');
  });

  it('exports all of the user\'s rows as a JSON attachment without the password hash', async () => {
    const { api, user } = await newUser();
    const s = await api.post('/api/subjects').send({ name: 'Physics' });
    await api.post('/api/exams').send({ name: 'Physics final', examDate: '2030-06-01', subjectIds: [s.body.subject.id] });
    await api.post('/api/tasks').send({ title: 'Kinematics problems', subjectId: s.body.subject.id });
    const note = await query('INSERT INTO notes (user_id, title) VALUES ($1, $2) RETURNING id', [user.id, 'Mechanics']);
    await query(`INSERT INTO note_blocks (note_id, type, text, order_index) VALUES ($1, 'text', 'F = ma', 0)`, [note.rows[0].id]);

    const res = await api.get('/api/me/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="studyos-export-\d{4}-\d{2}-\d{2}\.json"$/);
    const text = res.text;
    expect(text).not.toContain(user.password_hash);
    expect(text).not.toMatch(/passwordHash|password_hash/);
    const data = JSON.parse(text);
    expect(data.user.id).toBe(user.id);
    expect(data.tables.subjects.map(x => x.name)).toEqual(['Physics']);
    expect(data.tables.tasks[0]).toMatchObject({ title: 'Kinematics problems', userId: user.id });
    expect(data.tables.examSubjects).toEqual([expect.objectContaining({ subjectId: s.body.subject.id })]);
    expect(data.tables.noteBlocks[0].text).toBe('F = ma');
    expect(data.tables).toHaveProperty('xpEvents');
    expect(data.tables).not.toHaveProperty('users');
  });

  it('deletes the account (password required), cascading rows and removing uploads', async () => {
    const { api, user, password } = await newUser();
    await api.post('/api/subjects').send({ name: 'To be deleted' });
    const dir = path.join(UPLOADS_ROOT, String(user.id));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'lecture.txt'), 'hello');

    expect((await api.delete('/api/me').send({})).status).toBe(400);
    const wrong = await api.delete('/api/me').send({ password: 'wrong-pass1' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('wrong_password');

    const ok = await api.delete('/api/me').send({ password });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ ok: true });
    expect((await query('SELECT 1 FROM users WHERE id = $1', [user.id])).rowCount).toBe(0);
    expect((await query('SELECT 1 FROM subjects WHERE user_id = $1', [user.id])).rowCount).toBe(0);
    expect(fs.existsSync(dir)).toBe(false);
    expect((await api.get('/api/me')).status).toBe(401);
  });
});

describe('demo account', () => {
  it('creates an isolated account filled with consistent sample data', async () => {
    const res = await anon.post('/api/auth/demo');
    expect(res.status).toBe(201);
    const { token, user } = res.body;
    createdIds.push(user.id);
    expect(user.email).toMatch(/^demo\+[a-f0-9]+@studyos\.local$/);
    expect(user.onboarded).toBe(true);
    expect(user.xp).toBeGreaterThan(0);
    expect(user.streakDays).toBeGreaterThan(0);
    const api = as(token);
    const uid = user.id;

    // XP and streak come from the seeded history
    const xpSum = await query('SELECT COALESCE(sum(amount), 0)::int AS s FROM xp_events WHERE user_id = $1', [uid]);
    expect(xpSum.rows[0].s).toBe(user.xp);

    const subjects = (await api.get('/api/subjects')).body.subjects;
    expect(subjects).toHaveLength(3);
    expect(subjects.every(s => s.conceptCount > 0)).toBe(true);
    expect(subjects.some(s => s.progress > 0 && s.materialCount === 1)).toBe(true);

    const exams = (await api.get('/api/exams')).body.exams;
    expect(exams[0].daysLeft).toBe(21);
    expect(exams[0].subjectIds).toHaveLength(2);

    const today = (await query('SELECT CURRENT_DATE::text AS d')).rows[0].d;
    const todayTasks = (await api.get(`/api/tasks?date=${today}`)).body.tasks;
    expect(todayTasks.length).toBeGreaterThan(0);
    expect(todayTasks.reduce((s, t) => s + t.minutes, 0)).toBeLessThanOrEqual(user.dailyHours * 60);
    expect((await api.get('/api/tasks?status=done')).body.tasks.every(t => t.completedAt)).toBe(true);
    expect((await api.get(`/api/tasks?from=${today}`)).body.tasks.length).toBeGreaterThan(todayTasks.length);
    expect((await api.get('/api/tasks?unscheduled=1')).body.tasks).toHaveLength(1);
    expect((await api.get('/api/sessions')).body.sessions.length).toBeGreaterThan(5);

    // Concepts: prerequisites, varied mastery, evidence = attempts + reviews
    const concepts = await query(
      `SELECT c.id, c.mastery, c.evidence_count, c.mastery_updated_at,
              (SELECT count(*) FROM quiz_attempts a JOIN quiz_questions q ON q.id = a.question_id WHERE q.concept_id = c.id)::int
            + (SELECT count(*) FROM review_logs r JOIN flashcards f ON f.id = r.flashcard_id WHERE f.concept_id = c.id)::int AS signals
         FROM concepts c WHERE c.user_id = $1`, [uid]);
    expect(concepts.rowCount).toBeGreaterThanOrEqual(10);
    for (const c of concepts.rows) {
      expect(c.evidence_count).toBe(c.signals);
      expect(c.mastery_updated_at === null).toBe(c.evidence_count === 0);
    }
    const masteries = concepts.rows.map(c => c.mastery);
    expect(Math.min(...masteries)).toBe(0);
    expect(masteries.some(m => m > 0 && m < 50)).toBe(true);
    expect(masteries.some(m => m >= 80)).toBe(true);
    expect((await query('SELECT count(*)::int AS n FROM concept_prerequisites WHERE user_id = $1', [uid])).rows[0].n).toBeGreaterThan(5);

    // Material with chunks (no embeddings) linked to concepts; cards/questions point at chunks
    const mat = await query(`SELECT id, ingest_status, chunk_count, type, file_path FROM materials WHERE user_id = $1`, [uid]);
    expect(mat.rows[0]).toMatchObject({ ingest_status: 'ready', chunk_count: 6, type: 'TXT', file_path: null });
    const chunks = await query(
      `SELECT count(*)::int AS n, count(embedding)::int AS emb,
              (SELECT count(*) FROM chunk_concepts cc JOIN chunks x ON x.id = cc.chunk_id WHERE x.material_id = $1)::int AS links
         FROM chunks WHERE material_id = $1`, [mat.rows[0].id]);
    expect(chunks.rows[0]).toEqual({ n: 6, emb: 0, links: 6 });

    const cards = await query(
      `SELECT count(*) FILTER (WHERE due_at <= NOW())::int AS due, count(*) FILTER (WHERE due_at > NOW())::int AS later,
              count(chunk_id)::int AS with_chunk FROM flashcards WHERE user_id = $1`, [uid]);
    expect(cards.rows[0].due).toBeGreaterThan(0);
    expect(cards.rows[0].later).toBeGreaterThan(0);
    expect(cards.rows[0].with_chunk).toBeGreaterThan(0);

    const q = await query(
      `SELECT count(DISTINCT correct_index)::int AS positions, count(*)::int AS n,
              (SELECT count(*) FROM quiz_attempts WHERE user_id = $1 AND confidence IS NOT NULL)::int AS attempts
         FROM quiz_questions WHERE user_id = $1`, [uid]);
    expect(q.rows[0].positions).toBe(4);
    expect(q.rows[0].attempts).toBeGreaterThan(20);
    const wrongMarked = await query(
      `SELECT count(*)::int AS n FROM quiz_attempts a JOIN quiz_questions q ON q.id = a.question_id
        WHERE a.user_id = $1 AND a.is_correct <> (a.selected_index = q.correct_index)`, [uid]);
    expect(wrongMarked.rows[0].n).toBe(0);

    const paper = await query(
      `SELECT count(DISTINCT pq.id)::int AS qs, min(pq.marks)::int AS min_marks, count(qc.concept_id)::int AS links
         FROM past_papers p JOIN paper_questions pq ON pq.paper_id = p.id LEFT JOIN question_concepts qc ON qc.paper_question_id = pq.id
        WHERE p.user_id = $1`, [uid]);
    expect(paper.rows[0].qs).toBeGreaterThan(5);
    expect(paper.rows[0].min_marks).toBeGreaterThan(0);
    expect(paper.rows[0].links).toBeGreaterThanOrEqual(paper.rows[0].qs);

    const blocks = await query(
      `SELECT count(DISTINCT b.type)::int AS types FROM notes n JOIN note_blocks b ON b.note_id = n.id WHERE n.user_id = $1`, [uid]);
    expect(blocks.rows[0].types).toBeGreaterThanOrEqual(5);

    const notes = (await api.get('/api/notifications')).body;
    expect(notes.notifications.map(x => x.kind)).toEqual(expect.arrayContaining(['cards_due', 'plan_today']));

    // A second demo account is a separate user with its own copy
    const other = await anon.post('/api/auth/demo');
    expect(other.status).toBe(201);
    createdIds.push(other.body.user.id);
    expect(other.body.user.id).not.toBe(uid);
    const otherSubjects = (await as(other.body.token).get('/api/subjects')).body.subjects;
    expect(otherSubjects.map(s => s.id).some(id => subjects.some(s => s.id === id))).toBe(false);
  });
});
