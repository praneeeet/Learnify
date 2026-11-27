import { describe, it, expect } from 'vitest';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';
import { walk, detect, localIso } from '../services/gapService.js';

const concept = async (userId, label, { mastery = 0, evidence = 0, subjectId = null, daysAgo = 0 } = {}) =>
  (await query(
    `INSERT INTO concepts (user_id, subject_id, label, mastery, evidence_count, mastery_updated_at)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [userId, subjectId, label, mastery, evidence, evidence ? new Date(Date.now() - daysAgo * 86400000) : null])).rows[0];
const prereq = (userId, p, c) =>
  query('INSERT INTO concept_prerequisites (user_id, prereq_id, concept_id) VALUES ($1,$2,$3)', [userId, p, c]);
const question = async (userId, conceptId, correct = 1) =>
  (await query(
    `INSERT INTO quiz_questions (user_id, concept_id, question, options, correct_index, explanation, origin)
     VALUES ($1,$2,'Pick the right one',$3::jsonb,$4,'Explained.','seed') RETURNING *`,
    [userId, conceptId, JSON.stringify(['w', 'x', 'y', 'z']), correct])).rows[0];

describe('gap detection (unit)', () => {
  const node = (label, m, ev) => ({ row: { label }, m, ev });
  it('flags weak concepts and weak-dependent prerequisites', () => {
    const byId = new Map([[1, node('Weak', 25, 3)], [2, node('Base', 0, 0)], [3, node('Dep1', 20, 1)], [4, node('Dep2', 30, 1)],
      [5, node('Strong', 90, 5)], [6, node('Lonely', 10, 1)]]);
    const dependentsOf = new Map([[2, [3, 4]], [5, [3, 4]]]);
    const found = detect({ byId, dependentsOf });
    expect([...found.keys()].sort()).toEqual([1, 2]);
    expect(found.get(1).severity).toBe('critical');
    expect(found.get(2).reason).toMatch(/Prerequisite of 2 weak topics \(Dep1, Dep2\) and not tested yet/);
  });

  it('walks prerequisites weakest first and descends on failure', () => {
    const byId = new Map([[1, node('G', 30, 3)], [2, node('P1', 20, 1)], [3, node('P2', 50, 1)], [4, node('R', 10, 1)]]);
    const prereqsOf = new Map([[1, [3, 2]], [2, [4]]]);
    expect(walk({ byId, prereqsOf }, 1, []).pendingId).toBe(2);
    expect(walk({ byId, prereqsOf }, 1, [{ conceptId: 2, correct: true }]).pendingId).toBe(3);
    expect(walk({ byId, prereqsOf }, 1, [{ conceptId: 2, correct: false }]).pendingId).toBe(4);
    const done = walk({ byId, prereqsOf }, 1, [{ conceptId: 2, correct: false }, { conceptId: 4, correct: true }]);
    expect(done).toMatchObject({ done: true, rootId: 2 });
    expect(done.path.map(p => p.result)).toEqual(['fail', 'fail', 'pass']);
    expect(walk({ byId, prereqsOf }, 1, [{ conceptId: 2, correct: true }, { conceptId: 3, correct: true }]).rootId).toBe(1);
  });
});

describe('gaps API', () => {
  it('scans seeded evidence, keeps healed gaps healed and reopens them when mastery drops', async () => {
    const { api, user } = await newUser();
    const weak = await concept(user.id, 'Integration by parts', { mastery: 25, evidence: 3 });
    const base = await concept(user.id, 'Derivatives');
    const d1 = await concept(user.id, 'Chain rule', { mastery: 20, evidence: 1 });
    const d2 = await concept(user.id, 'Implicit differentiation', { mastery: 35, evidence: 1 });
    await concept(user.id, 'Limits', { mastery: 92, evidence: 6 });
    await prereq(user.id, base.id, d1.id);
    await prereq(user.id, base.id, d2.id);

    const res = await api.post('/api/gaps/scan');
    expect(res.status).toBe(200);
    const byConcept = new Map(res.body.gaps.map(g => [g.conceptId, g]));
    expect([...byConcept.keys()].sort((a, b) => a - b)).toEqual([weak.id, base.id].sort((a, b) => a - b));
    expect(byConcept.get(weak.id)).toMatchObject({ concept: 'Integration by parts', severity: 'critical', status: 'open', mastery: 25, rootConcept: null });
    expect(byConcept.get(base.id).reason).toContain('Prerequisite of 2 weak topics');

    // Healed and mastery 45 (still < 60): stays healed
    const gid = byConcept.get(weak.id).id;
    await query(`UPDATE learning_gaps SET status = 'healed', healed_at = NOW() WHERE id = $1`, [gid]);
    await query('UPDATE concepts SET mastery = 45, mastery_updated_at = NOW() WHERE id = $1', [weak.id]);
    let again = await api.post('/api/gaps/scan');
    expect(again.body.gaps.find(g => g.id === gid).status).toBe('healed');
    await query('UPDATE concepts SET mastery = 30, mastery_updated_at = NOW() WHERE id = $1', [weak.id]);
    again = await api.post('/api/gaps/scan');
    expect(again.body.gaps.find(g => g.id === gid)).toMatchObject({ status: 'open', correctStreak: 0 });
  });

  it('heals after 3 correct heal answers on 2 different days', async () => {
    const { api, user } = await newUser();
    const c = await concept(user.id, 'Vectors', { mastery: 30, evidence: 3 });
    const qs = [await question(user.id, c.id, 1), await question(user.id, c.id, 2), await question(user.id, c.id, 3), await question(user.id, c.id, 0)];
    const gap = (await api.get('/api/gaps')).body.gaps.find(g => g.conceptId === c.id);
    expect(gap).toMatchObject({ status: 'open', correctStreak: 0, healDays: 0 });

    const hq = await api.get(`/api/gaps/${gap.id}/heal-question`);
    expect(hq.status).toBe(200);
    expect(hq.body.question.conceptId).toBe(c.id);
    expect(hq.body.question).not.toHaveProperty('correctIndex');

    // A wrong heal answer resets the streak
    let r = await api.post('/api/quiz/attempts').send({ questionId: qs[0].id, selectedIndex: 1, context: 'heal' });
    expect(r.body.gap).toMatchObject({ id: gap.id, status: 'healing', correctStreak: 1 });
    r = await api.post('/api/quiz/attempts').send({ questionId: qs[0].id, selectedIndex: 0, context: 'heal' });
    expect(r.body.gap.correctStreak).toBe(0);

    r = await api.post('/api/quiz/attempts').send({ questionId: qs[0].id, selectedIndex: 1, context: 'heal' });
    r = await api.post('/api/quiz/attempts').send({ questionId: qs[1].id, selectedIndex: 2, context: 'heal' });
    expect(r.body.gap).toMatchObject({ status: 'healing', correctStreak: 2, healDays: 1 });

    // Practice answers do not count towards healing
    r = await api.post('/api/quiz/attempts').send({ questionId: qs[2].id, selectedIndex: 3, context: 'practice' });
    expect(r.body.gap.correctStreak).toBe(2);

    // Simulate that the first correct answers were yesterday
    await query(`UPDATE learning_gaps SET heal_sessions = ARRAY[CURRENT_DATE - 1] WHERE id = $1`, [gap.id]);
    r = await api.post('/api/quiz/attempts').send({ questionId: qs[3].id, selectedIndex: 0, context: 'heal' });
    expect(r.body.gap).toMatchObject({ status: 'healed', correctStreak: 3, healDays: 2 });
    expect(r.body.xp.awarded).toBe(35); // quiz_correct 5 + gap_healed 30
    const row = (await query('SELECT status, healed_at FROM learning_gaps WHERE id = $1', [gap.id])).rows[0];
    expect(row.status).toBe('healed');
    expect(row.healed_at).not.toBeNull();
  });

  it('reports readiness, misconceptions and retention risks', async () => {
    const { api, user } = await newUser();
    const s = (await query(`INSERT INTO subjects (user_id, name) VALUES ($1, 'Chemistry') RETURNING id`, [user.id])).rows[0];
    const a = await concept(user.id, 'Moles', { mastery: 80, evidence: 4, subjectId: s.id });
    const b = await concept(user.id, 'Stoichiometry', { mastery: 30, evidence: 3, subjectId: s.id, daysAgo: 30 });
    await concept(user.id, 'Equilibrium', { subjectId: s.id });
    await prereq(user.id, b.id, a.id);
    const q = await question(user.id, b.id, 2);
    await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 2, confidence: 3 });
    await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 0, confidence: 3 });
    await api.post('/api/quiz/attempts').send({ questionId: q.id, selectedIndex: 2, confidence: 1 });
    await query(
      `INSERT INTO flashcards (user_id, concept_id, front, back, repetitions, interval_days, due_at, last_reviewed_at)
       VALUES ($1,$2,'mol','6.022e23',2,3, NOW() - INTERVAL '9 days', NOW() - INTERVAL '12 days')`, [user.id, b.id]);

    const res = await api.get('/api/gaps');
    expect(res.status).toBe(200);
    const { readiness, gaps, misconceptions, retentionRisks } = res.body;
    expect(readiness.quizAccuracy).toBe(67);
    expect(readiness.coverage).toBe(67);
    expect(readiness.blockedTopics).toBe(1); // Moles needs Stoichiometry, which is an open gap
    expect(readiness.calibration).toEqual({ sureCorrect: 1, sureWrong: 1, unsureCorrect: 1, unsureWrong: 0 });
    expect(readiness.overall).toBeGreaterThan(0);
    expect(readiness.overall).toBeLessThan(50);
    expect(gaps.map(g => g.conceptId)).toContain(b.id);
    expect(misconceptions).toHaveLength(1);
    expect(misconceptions[0]).toMatchObject({ conceptId: b.id, concept: 'Stoichiometry', occurrences: 1 });
    expect(retentionRisks).toEqual([expect.objectContaining({ conceptId: b.id, concept: 'Stoichiometry', dueCards: 1, overdueDays: 9, risk: 'high' })]);

    const other = await newUser();
    expect((await other.api.patch(`/api/misconceptions/${misconceptions[0].id}`).send({ resolved: true })).status).toBe(404);
    expect((await api.patch(`/api/misconceptions/${misconceptions[0].id}`).send({ resolved: true })).body).toEqual({ ok: true });
    expect((await api.get('/api/gaps')).body.misconceptions).toEqual([]);
    const otherView = (await other.api.get('/api/gaps')).body;
    expect(otherView.gaps).toEqual([]);
    expect(otherView.readiness).toMatchObject({ overall: 0, quizAccuracy: null, coverage: 0 });
  });

  it('traces the root cause with existing questions and plans remediation', async () => {
    const { api, user } = await newUser();
    const g = await concept(user.id, 'Fourier series', { mastery: 30, evidence: 3 });
    const p1 = await concept(user.id, 'Integration', { mastery: 20, evidence: 1 });
    const p2 = await concept(user.id, 'Trigonometry', { mastery: 50, evidence: 1 });
    const r = await concept(user.id, 'Limits', { mastery: 10, evidence: 1 });
    await prereq(user.id, p1.id, g.id);
    await prereq(user.id, p2.id, g.id);
    await prereq(user.id, r.id, p1.id);
    for (const c of [p1, p2, r]) await question(user.id, c.id);
    const gap = (await api.post('/api/gaps/scan')).body.gaps.find(x => x.conceptId === g.id);
    expect(gap.prerequisites.map(p => p.id)).toEqual([p1.id, p2.id]);

    let t = await api.post(`/api/gaps/${gap.id}/trace`).send({});
    expect(t.status).toBe(200);
    expect(t.body).toMatchObject({ done: false, root: null, task: null });
    expect(t.body.question.conceptId).toBe(p1.id);
    expect(t.body.path.map(s => [s.conceptId, s.result])).toEqual([[g.id, 'fail'], [p1.id, 'pending']]);

    t = await api.post(`/api/gaps/${gap.id}/trace`).send({ tested: [{ conceptId: p1.id, correct: false }] });
    expect(t.body.question.conceptId).toBe(r.id);

    const tested = [{ conceptId: p1.id, correct: false }, { conceptId: r.id, correct: true }];
    t = await api.post(`/api/gaps/${gap.id}/trace`).send({ tested });
    expect(t.body).toMatchObject({ done: true, question: null, root: { conceptId: p1.id, label: 'Integration' } });
    expect(t.body.task).toMatchObject({ title: 'Fix root cause: Integration', kind: 'gap', source: 'gap', conceptId: p1.id, scheduledDate: localIso(), status: 'todo' });
    expect(t.body.xp.awarded).toBe(10);
    expect((await query('SELECT root_concept_id FROM learning_gaps WHERE id = $1', [gap.id])).rows[0].root_concept_id).toBe(p1.id);
    const again = await api.post(`/api/gaps/${gap.id}/trace`).send({ tested });
    expect(again.body.task.id).toBe(t.body.task.id);

    const listed = (await api.get('/api/gaps')).body.gaps.find(x => x.id === gap.id);
    expect(listed.rootConcept).toMatchObject({ id: p1.id, label: 'Integration' });

    await query('INSERT INTO flashcards (user_id, concept_id, front, back) VALUES ($1,$2,$3,$4)', [user.id, p1.id, 'd/dx of the integral of f', 'f']);
    const plan = await api.post(`/api/gaps/${gap.id}/plan`);
    expect(plan.status).toBe(200);
    expect(plan.body.tasks).toHaveLength(3);
    expect(plan.body.tasks.map(x => x.kind)).toEqual(['reading', 'review', 'practice']);
    for (const task of plan.body.tasks) expect(task).toMatchObject({ conceptId: p1.id, source: 'gap' });
    const dates = plan.body.tasks.map(x => x.scheduledDate);
    expect([...dates].sort()).toEqual(dates);
    expect(new Set(dates).size).toBe(3);

    const other = await newUser();
    expect((await other.api.post(`/api/gaps/${gap.id}/trace`).send({})).status).toBe(404);
    expect((await other.api.post(`/api/gaps/${gap.id}/plan`)).status).toBe(404);
    expect((await other.api.get(`/api/gaps/${gap.id}/heal-question`)).status).toBe(404);
  });

  it('explains when a trace step has no question and AI is off', async () => {
    const { api, user } = await newUser();
    const g = await concept(user.id, 'Eigenvalues', { mastery: 20, evidence: 4 });
    const p = await concept(user.id, 'Determinants', { mastery: 40, evidence: 1 });
    await prereq(user.id, p.id, g.id);
    const gap = (await api.post('/api/gaps/scan')).body.gaps.find(x => x.conceptId === g.id);
    const t = await api.post(`/api/gaps/${gap.id}/trace`).send({});
    expect(t.status).toBe(409);
    expect(t.body.error.code).toBe('no_question');
    expect(t.body.error.message).toContain('Determinants');
    const h = await api.get(`/api/gaps/${gap.id}/heal-question`);
    expect(h.status).toBe(409);
  });
});
