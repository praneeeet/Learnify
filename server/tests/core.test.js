import { describe, it, expect, beforeAll } from 'vitest';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';

let today;
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const minutesAgo = m => new Date(Date.now() - m * 60000).toISOString();

beforeAll(async () => {
  today = (await query('SELECT CURRENT_DATE::text AS d')).rows[0].d;
});

describe('subjects', () => {
  it('creates with defaults, lists with progress and counts, updates and deletes', async () => {
    const { api, user } = await newUser();
    const res = await api.post('/api/subjects').send({ name: '  Linear Algebra ' });
    expect(res.status).toBe(201);
    expect(res.body.subject).toEqual({
      id: expect.any(Number), name: 'Linear Algebra', category: 'General', color: '#3555F5', progress: 0, conceptCount: 0, materialCount: 0,
    });
    const id = res.body.subject.id;

    await query(`INSERT INTO concepts (user_id, subject_id, label, mastery, evidence_count) VALUES ($1, $2, 'Eigenvalues', 40, 3), ($1, $2, 'Determinants', 81, 5)`, [user.id, id]);
    await query(`INSERT INTO materials (user_id, subject_id, name, type) VALUES ($1, $2, 'Lecture 1.pdf', 'PDF')`, [user.id, id]);
    const list = await api.get('/api/subjects');
    expect(list.body.subjects).toEqual([expect.objectContaining({ id, progress: 61, conceptCount: 2, materialCount: 1 })]);

    const upd = await api.patch(`/api/subjects/${id}`).send({ name: 'Linear Algebra II', category: 'Mathematics', color: '#10B981' });
    expect(upd.status).toBe(200);
    expect(upd.body.subject).toMatchObject({ id, name: 'Linear Algebra II', category: 'Mathematics', color: '#10B981', progress: 61 });

    expect((await api.post('/api/subjects').send({ name: '' })).status).toBe(400);
    expect((await api.post('/api/subjects').send({ name: 'Art', color: 'red' })).status).toBe(400);
    expect((await api.patch('/api/subjects/abc').send({ name: 'x' })).status).toBe(400);

    expect((await api.delete(`/api/subjects/${id}`)).body).toEqual({ ok: true });
    expect((await api.patch(`/api/subjects/${id}`).send({ name: 'gone' })).status).toBe(404);
    expect((await api.delete(`/api/subjects/${id}`)).status).toBe(404);
  });
});

describe('exams', () => {
  it('creates with subjects, sorts by date, computes daysLeft, updates and deletes', async () => {
    const { api } = await newUser();
    const s1 = (await api.post('/api/subjects').send({ name: 'Chemistry' })).body.subject.id;
    const s2 = (await api.post('/api/subjects').send({ name: 'Biology' })).body.subject.id;

    const later = await api.post('/api/exams').send({ name: 'Finals', examDate: addDays(today, 30), subjectIds: [s2, s1, s1], notes: 'Room 4' });
    expect(later.status).toBe(201);
    expect(later.body.exam).toEqual({
      id: expect.any(Number), name: 'Finals', examDate: addDays(today, 30), daysLeft: 30, notes: 'Room 4', subjectIds: [s1, s2].sort((a, b) => a - b),
    });
    const sooner = await api.post('/api/exams').send({ name: 'Midterm', examDate: addDays(today, 5) });
    expect(sooner.body.exam).toMatchObject({ daysLeft: 5, subjectIds: [], notes: null });

    const list = (await api.get('/api/exams')).body.exams;
    expect(list.map(e => e.name)).toEqual(['Midterm', 'Finals']);

    const id = later.body.exam.id;
    const upd = await api.patch(`/api/exams/${id}`).send({ subjectIds: [s1], examDate: addDays(today, 20), notes: '' });
    expect(upd.body.exam).toMatchObject({ subjectIds: [s1], daysLeft: 20, notes: null, name: 'Finals' });

    expect((await api.post('/api/exams').send({ name: 'Bad', examDate: '2026-02-30' })).status).toBe(400);
    expect((await api.post('/api/exams').send({ name: 'Bad', examDate: '31/01/2026' })).status).toBe(400);
    expect((await api.post('/api/exams').send({ name: 'Bad', examDate: addDays(today, 3), subjectIds: [999999999] })).status).toBe(404);

    expect((await api.delete(`/api/exams/${id}`)).body).toEqual({ ok: true });
    expect((await api.get('/api/exams')).body.exams).toHaveLength(1);
    expect((await api.patch(`/api/exams/${id}`).send({ name: 'x' })).status).toBe(404);
  });
});

describe('tasks', () => {
  it('creates with defaults and joins subject / concept names', async () => {
    const { api, user } = await newUser();
    const subjectId = (await api.post('/api/subjects').send({ name: 'History' })).body.subject.id;
    const conceptId = (await query(`INSERT INTO concepts (user_id, subject_id, label) VALUES ($1, $2, 'French Revolution') RETURNING id`, [user.id, subjectId])).rows[0].id;

    const plain = await api.post('/api/tasks').send({ title: 'Read chapter 3' });
    expect(plain.status).toBe(201);
    expect(plain.body.task).toMatchObject({
      title: 'Read chapter 3', minutes: 25, status: 'todo', priority: 2, kind: 'custom', source: 'user',
      subjectId: null, subjectName: null, conceptId: null, conceptLabel: null, examId: null, materialId: null,
      dueDate: null, scheduledDate: today, completedAt: null,
    });
    expect(typeof plain.body.task.createdAt).toBe('string');

    const linked = await api.post('/api/tasks').send({
      title: 'Essay outline', minutes: 50, priority: 1, kind: 'practice', subjectId, conceptId, dueDate: addDays(today, 2), scheduledDate: addDays(today, 1),
    });
    expect(linked.body.task).toMatchObject({ subjectName: 'History', conceptLabel: 'French Revolution', dueDate: addDays(today, 2), scheduledDate: addDays(today, 1), priority: 1 });

    const unscheduled = await api.post('/api/tasks').send({ title: 'Someday', scheduledDate: null });
    expect(unscheduled.body.task.scheduledDate).toBeNull();

    for (const bad of [{ title: '' }, { title: 'x', priority: 5 }, { title: 'x', status: 'finished' }, { title: 'x', minutes: 0 }, { title: 'x', scheduledDate: 'tomorrow' }]) {
      expect((await api.post('/api/tasks').send(bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await api.post('/api/tasks').send({ title: 'x', subjectId: 999999999 })).status).toBe(404);
  });

  it('filters by status, date, range, subject and unscheduled', async () => {
    const { api } = await newUser();
    const subjectId = (await api.post('/api/subjects').send({ name: 'Economics' })).body.subject.id;
    const mk = body => api.post('/api/tasks').send(body).then(r => r.body.task.id);
    const a = await mk({ title: 'A today', subjectId });
    const b = await mk({ title: 'B tomorrow', scheduledDate: addDays(today, 1) });
    const c = await mk({ title: 'C next week', scheduledDate: addDays(today, 7), status: 'done' });
    const d = await mk({ title: 'D unscheduled', scheduledDate: null });
    const ids = async qs => (await api.get(`/api/tasks${qs}`)).body.tasks.map(t => t.id);

    expect(await ids('')).toEqual([a, b, c, d]);
    expect(await ids(`?date=${today}`)).toEqual([a]);
    expect(await ids(`?from=${today}&to=${addDays(today, 1)}`)).toEqual([a, b]);
    expect(await ids('?status=done')).toEqual([c]);
    expect(await ids(`?subjectId=${subjectId}`)).toEqual([a]);
    expect(await ids('?unscheduled=1')).toEqual([d]);
    expect((await api.get('/api/tasks?status=nope')).status).toBe(400);
    expect((await api.get('/api/tasks?date=2026-13-01')).status).toBe(400);
  });

  it('awards task_done XP once when a task is done, undone and done again', async () => {
    const { api, user } = await newUser();
    const id = (await api.post('/api/tasks').send({ title: 'Problem set' })).body.task.id;

    const done = await api.patch(`/api/tasks/${id}`).send({ status: 'done' });
    expect(done.status).toBe(200);
    expect(done.body.task.status).toBe('done');
    expect(done.body.task.completedAt).toEqual(expect.any(String));
    expect(done.body.xp).toMatchObject({ awarded: 10, total: 10 });

    const undone = await api.patch(`/api/tasks/${id}`).send({ status: 'todo' });
    expect(undone.body.task.completedAt).toBeNull();
    expect(undone.body).not.toHaveProperty('xp');

    const again = await api.patch(`/api/tasks/${id}`).send({ status: 'done' });
    expect(again.body.task.completedAt).toEqual(expect.any(String));
    expect(again.body.xp).toMatchObject({ awarded: 0, total: 10 });

    const same = await api.patch(`/api/tasks/${id}`).send({ status: 'done', title: 'Problem set 1' });
    expect(same.body).not.toHaveProperty('xp');
    expect(same.body.task.title).toBe('Problem set 1');

    const events = await query(`SELECT count(*)::int AS n FROM xp_events WHERE user_id = $1 AND event = 'task_done' AND ref_id = $2`, [user.id, String(id)]);
    expect(events.rows[0].n).toBe(1);
    expect((await query('SELECT xp FROM users WHERE id = $1', [user.id])).rows[0].xp).toBe(10);

    const moved = await api.patch(`/api/tasks/${id}`).send({ status: 'in_progress', scheduledDate: null, minutes: 40 });
    expect(moved.body.task).toMatchObject({ status: 'in_progress', completedAt: null, scheduledDate: null, minutes: 40 });

    expect((await api.delete(`/api/tasks/${id}`)).body).toEqual({ ok: true });
    expect((await api.patch(`/api/tasks/${id}`).send({ status: 'done' })).status).toBe(404);
    expect((await api.delete(`/api/tasks/${id}`)).status).toBe(404);
  });
});

describe('sessions', () => {
  it('computes minutes server-side, awards focus XP and validates duration', async () => {
    const { api } = await newUser();
    const subjectId = (await api.post('/api/subjects').send({ name: 'Statistics' })).body.subject.id;
    const taskId = (await api.post('/api/tasks').send({ title: 'Regression', subjectId })).body.task.id;

    const focus = await api.post('/api/sessions').send({ kind: 'focus', startedAt: minutesAgo(25), endedAt: minutesAgo(0), taskId });
    expect(focus.status).toBe(201);
    expect(focus.body.session).toMatchObject({ kind: 'focus', minutes: 25, taskId, taskTitle: 'Regression', subjectId, subjectName: 'Statistics' });
    expect(focus.body.xp).toMatchObject({ awarded: 20 });

    const short = await api.post('/api/sessions').send({ kind: 'focus', startedAt: minutesAgo(8), endedAt: minutesAgo(0) });
    expect(short.status).toBe(201);
    expect(short.body).not.toHaveProperty('xp');

    const brk = await api.post('/api/sessions').send({ kind: 'break', startedAt: minutesAgo(5), endedAt: minutesAgo(0) });
    expect(brk.body.session.minutes).toBe(5);
    expect(brk.body).not.toHaveProperty('xp');

    const now = new Date().toISOString();
    expect((await api.post('/api/sessions').send({ kind: 'focus', startedAt: new Date(Date.now() - 20000).toISOString(), endedAt: now })).status).toBe(400);
    expect((await api.post('/api/sessions').send({ kind: 'focus', startedAt: minutesAgo(300), endedAt: now })).status).toBe(400);
    expect((await api.post('/api/sessions').send({ kind: 'focus', startedAt: now, endedAt: minutesAgo(30) })).status).toBe(400);
    expect((await api.post('/api/sessions').send({ kind: 'focus', startedAt: now, endedAt: new Date(Date.now() + 3600000).toISOString() })).status).toBe(400);
    expect((await api.post('/api/sessions').send({ kind: 'nap', startedAt: minutesAgo(30), endedAt: now })).status).toBe(400);
    expect((await api.post('/api/sessions').send({ startedAt: 'yesterday', endedAt: now })).status).toBe(400);
    expect((await api.post('/api/sessions').send({ startedAt: minutesAgo(30), endedAt: now, taskId: 999999999 })).status).toBe(404);

    const list = await api.get(`/api/sessions?from=${today}&to=${today}`);
    expect(list.body.sessions).toHaveLength(3);
    expect((await api.get(`/api/sessions?from=${addDays(today, 1)}`)).body.sessions).toHaveLength(0);
    expect((await api.get('/api/sessions')).body.sessions).toHaveLength(3);
  });
});

describe('notifications', () => {
  it('generates today\'s reminders idempotently and marks them read', async () => {
    const { api, user } = await newUser();
    await query(`INSERT INTO flashcards (user_id, front, back, due_at) VALUES ($1, 'Q', 'A', NOW() - interval '1 hour'), ($1, 'Q2', 'A2', NOW() + interval '2 days')`, [user.id]);
    await api.post('/api/tasks').send({ title: 'Today task', minutes: 90 });
    await api.post('/api/exams').send({ name: 'Calculus exam', examDate: addDays(today, 3) });
    await api.post('/api/exams').send({ name: 'Far exam', examDate: addDays(today, 30) });
    await query(`INSERT INTO materials (user_id, name, type, ingest_status, ingest_error) VALUES ($1, 'scan.pdf', 'PDF', 'failed', 'No text found')`, [user.id]);

    const first = await api.get('/api/notifications');
    expect(first.status).toBe(200);
    const kinds = first.body.notifications.map(x => x.kind).sort();
    expect(kinds).toEqual(['cards_due', 'exam_soon', 'material_failed', 'plan_today']);
    expect(first.body.unread).toBe(4);
    const byKind = Object.fromEntries(first.body.notifications.map(x => [x.kind, x]));
    expect(byKind.cards_due).toMatchObject({ title: '1 flashcard due for review', link: '/practice?tab=flashcards', readAt: null });
    expect(byKind.plan_today.body).toContain('1 h 30 min');
    expect(byKind.exam_soon.title).toBe('Calculus exam is in 3 days');
    expect(byKind.material_failed.body).toBe('No text found');

    const second = await api.get('/api/notifications');
    expect(second.body.notifications).toHaveLength(4);
    const keys = await query('SELECT dedupe_key FROM notifications WHERE user_id = $1 ORDER BY dedupe_key', [user.id]);
    expect(keys.rows.map(r => r.dedupe_key)).toEqual(expect.arrayContaining([`due-cards:${today}`, `todays-plan:${today}`]));

    expect((await api.post(`/api/notifications/${byKind.cards_due.id}/read`)).body).toEqual({ ok: true });
    const afterOne = await api.get('/api/notifications');
    expect(afterOne.body.unread).toBe(3);
    expect(afterOne.body.notifications.find(x => x.id === byKind.cards_due.id).readAt).toEqual(expect.any(String));
    expect(afterOne.body.notifications).toHaveLength(4);

    expect((await api.post('/api/notifications/read-all')).body).toEqual({ ok: true });
    expect((await api.get('/api/notifications')).body.unread).toBe(0);
    expect((await api.post('/api/notifications/999999999/read')).status).toBe(404);
  });

  it('creates nothing for an account with nothing to remind about', async () => {
    const { api } = await newUser();
    const res = await api.get('/api/notifications');
    expect(res.body).toEqual({ notifications: [], unread: 0 });
  });
});

describe('isolation', () => {
  it('user B cannot see or change user A\'s subjects, exams, tasks or notifications', async () => {
    const A = await newUser();
    const B = await newUser();
    const subjectId = (await A.api.post('/api/subjects').send({ name: 'A subject' })).body.subject.id;
    const examId = (await A.api.post('/api/exams').send({ name: 'A exam', examDate: addDays(today, 2), subjectIds: [subjectId] })).body.exam.id;
    const taskId = (await A.api.post('/api/tasks').send({ title: 'A task', subjectId })).body.task.id;
    const notificationId = (await A.api.get('/api/notifications')).body.notifications[0].id;

    expect((await B.api.patch(`/api/tasks/${taskId}`).send({ status: 'done' })).status).toBe(404);
    expect((await B.api.delete(`/api/tasks/${taskId}`)).status).toBe(404);
    expect((await B.api.patch(`/api/subjects/${subjectId}`).send({ name: 'mine' })).status).toBe(404);
    expect((await B.api.delete(`/api/subjects/${subjectId}`)).status).toBe(404);
    expect((await B.api.patch(`/api/exams/${examId}`).send({ name: 'mine' })).status).toBe(404);
    expect((await B.api.delete(`/api/exams/${examId}`)).status).toBe(404);
    expect((await B.api.post(`/api/notifications/${notificationId}/read`)).status).toBe(404);

    // Referencing A's rows from B's requests behaves like a missing row
    expect((await B.api.post('/api/tasks').send({ title: 'x', subjectId })).status).toBe(404);
    expect((await B.api.post('/api/tasks').send({ title: 'x', examId })).status).toBe(404);
    expect((await B.api.post('/api/exams').send({ name: 'x', examDate: addDays(today, 2), subjectIds: [subjectId] })).status).toBe(404);
    expect((await B.api.post('/api/sessions').send({ startedAt: minutesAgo(20), endedAt: minutesAgo(0), taskId })).status).toBe(404);
    const own = (await B.api.post('/api/tasks').send({ title: 'B task' })).body.task.id;
    expect((await B.api.patch(`/api/tasks/${own}`).send({ subjectId })).status).toBe(404);

    expect((await B.api.get('/api/tasks')).body.tasks.map(t => t.id)).toEqual([own]);
    expect((await B.api.get('/api/subjects')).body.subjects).toEqual([]);
    expect((await B.api.get('/api/exams')).body.exams).toEqual([]);
    expect((await B.api.get('/api/notifications')).body.notifications.every(n => n.id !== notificationId)).toBe(true);

    // A's rows are untouched
    const aTask = (await A.api.get('/api/tasks')).body.tasks[0];
    expect(aTask).toMatchObject({ id: taskId, status: 'todo', subjectName: 'A subject' });
    expect((await A.api.get('/api/exams')).body.exams[0]).toMatchObject({ id: examId, name: 'A exam', subjectIds: [subjectId] });
  });
});
