import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';
import { resolveStoredPath } from '../middleware/upload.js';
import { indexChunks } from '../services/retrievalService.js';
import { extractQuestionsRegex, readMarks, joinChunks, processPastPaper } from '../services/pastPaperService.js';

const PAPER = `UNIVERSITY OF EXAMPLE
Final examination 2024 - Thermodynamics
Answer ALL questions.

1. (a) State the first law of thermodynamics. [4]
   (b) A gas expands isothermally. Derive the work done. [9]

2. Explain entropy and the second law, giving two examples. (12 marks)

3) Describe the Carnot cycle and its efficiency.
   The cycle has these steps:
   1. isothermal expansion
   2. adiabatic expansion
   (16 marks)
`;

describe('past paper parsing (unit)', () => {
  it('splits numbered questions and reads marks', () => {
    const qs = extractQuestionsRegex(PAPER);
    expect(qs.map(q => q.number)).toEqual(['1', '2', '3']);
    expect(qs.map(q => q.marks)).toEqual([13, 12, 16]);
    expect(qs[0].text).toMatch(/^\(a\) State the first law/);
    expect(qs[2].text).toContain('2. adiabatic expansion');
  });

  it('understands Q-style numbering', () => {
    const qs = extractQuestionsRegex(`Section A\nQ1 Define a vector space. [5 marks]\nQ2. Prove that eigenvectors are independent. (10)\nQuestion 3: Diagonalise the matrix. 15 marks`);
    expect(qs.map(q => [q.number, q.marks])).toEqual([['1', 5], ['2', 10], ['3', 15]]);
  });

  it('does not double count a stated total', () => {
    expect(readMarks('(a) part one [5] (b) part two [8] Total (13 marks)')).toBe(13);
    expect(readMarks('no marks here')).toBe(0);
  });

  it('removes chunk overlap when rebuilding text', () => {
    const base = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
    const chunks = [{ content: base.slice(0, 300), page: 1 }, { content: base.slice(200), page: 1 }, { content: 'Next page text', page: 2 }];
    expect(joinChunks(chunks)).toBe(`${base}\n\nNext page text`);
  });
});

describe('past papers API', () => {
  it('processes pasted text with the regex fallback and computes topic weights', async () => {
    const { api, user } = await newUser();
    const s = (await query(`INSERT INTO subjects (user_id, name) VALUES ($1,'Physics') RETURNING id`, [user.id])).rows[0];
    const res = await api.post('/api/past-papers').send({ title: 'Thermo 2024', year: 2024, subjectId: s.id, text: PAPER });
    expect(res.status).toBe(201);
    expect(res.body.paper).toMatchObject({ title: 'Thermo 2024', year: 2024, subjectId: s.id, subjectName: 'Physics', status: 'ready', error: null, questionCount: 3, totalMarks: 41, materialId: null });

    const detail = await api.get(`/api/past-papers/${res.body.paper.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.questions.map(q => [q.number, q.marks, q.concepts])).toEqual([['1', 13, []], ['2', 12, []], ['3', 16, []]]);

    // Map questions to concepts (as the AI path would) and check marks shares
    const mk = async label => (await query('INSERT INTO concepts (user_id, subject_id, label) VALUES ($1,$2,$3) RETURNING id', [user.id, s.id, label])).rows[0].id;
    const laws = await mk('Laws of thermodynamics');
    const cycles = await mk('Heat engines');
    const [q1, q2, q3] = detail.body.questions.map(q => q.id);
    for (const [q, c] of [[q1, laws], [q2, laws], [q2, cycles], [q3, cycles]]) {
      await query('INSERT INTO question_concepts (paper_question_id, concept_id) VALUES ($1,$2)', [q, c]);
    }
    const tw = await api.get(`/api/past-papers/topic-weights?subjectId=${s.id}`);
    expect(tw.status).toBe(200);
    expect(tw.body.paperCount).toBe(1);
    expect(tw.body.topics).toEqual([
      { conceptId: cycles, label: 'Heat engines', subjectName: 'Physics', appearances: 2, papers: 1, totalMarks: 22, share: 0.537, mastery: 0 },
      { conceptId: laws, label: 'Laws of thermodynamics', subjectName: 'Physics', appearances: 2, papers: 1, totalMarks: 19, share: 0.463, mastery: 0 },
    ]);
    const mapped = await api.get(`/api/past-papers/${res.body.paper.id}`);
    expect(mapped.body.questions[1].concepts.map(c => c.label)).toEqual(['Heat engines', 'Laws of thermodynamics']);

    const other = (await query(`INSERT INTO subjects (user_id, name) VALUES ($1,'History') RETURNING id`, [user.id])).rows[0];
    expect((await api.get(`/api/past-papers/topic-weights?subjectId=${other.id}`)).body).toEqual({ topics: [], paperCount: 0 });
  });

  it('marks a paper without numbered questions as failed', async () => {
    const { api } = await newUser();
    const res = await api.post('/api/past-papers').send({ title: 'Essay prompts', text: 'Discuss the causes of the war in your own words at length.' });
    expect(res.status).toBe(201);
    expect(res.body.paper.status).toBe('failed');
    expect(res.body.paper.error).toMatch(/No numbered questions/);
    expect((await api.post('/api/past-papers').send({ title: 'x' })).status).toBe(400);
    expect((await api.post('/api/past-papers').send({ text: PAPER })).status).toBe(400);
  });

  it('stores an uploaded paper as a material and processes it after ingestion', async () => {
    const { api, user } = await newUser();
    const res = await api.post('/api/past-papers')
      .field('title', 'Uploaded thermo')
      .field('year', '2023')
      .attach('file', Buffer.from(PAPER, 'utf8'), 'thermo-2023.txt');
    expect(res.status).toBe(201);
    const paper = res.body.paper;
    expect(paper).toMatchObject({ title: 'Uploaded thermo', year: 2023, status: 'pending', questionCount: 0 });
    const m = (await query('SELECT * FROM materials WHERE id = $1', [paper.materialId])).rows[0];
    expect(m).toMatchObject({ user_id: user.id, kind: 'past_paper', ingest_status: 'pending', type: 'TXT', name: 'thermo-2023.txt' });
    const abs = resolveStoredPath(m.file_path);
    expect(fs.existsSync(abs)).toBe(true);

    // What the ingestion worker does: store chunks, then hand over to processPastPaper
    await indexChunks({ userId: user.id, materialId: m.id, embed: false, chunks: [
      { chunkIndex: 0, page: 1, content: PAPER.slice(0, 260) },
      { chunkIndex: 1, page: 1, content: PAPER.slice(180) },
    ] });
    const out = await processPastPaper(m.id);
    expect(out).toMatchObject({ status: 'ready', questionCount: 3, usedAI: false });
    const detail = await api.get(`/api/past-papers/${paper.id}`);
    expect(detail.body.paper).toMatchObject({ status: 'ready', totalMarks: 41 });
    expect(detail.body.questions.map(q => q.number)).toEqual(['1', '2', '3']);

    // Deleting the paper removes its material and file
    expect((await api.delete(`/api/past-papers/${paper.id}`)).body).toEqual({ ok: true });
    expect((await query('SELECT 1 FROM materials WHERE id = $1', [m.id])).rowCount).toBe(0);
    expect(fs.existsSync(abs)).toBe(false);
  });

  it('creates the paper row for past-paper materials uploaded elsewhere', async () => {
    const { api, user } = await newUser();
    const m = (await query(
      `INSERT INTO materials (user_id, name, type, kind, ingest_status) VALUES ($1,'Exam 2022.pdf','PDF','past_paper','processing') RETURNING id`,
      [user.id])).rows[0];
    await indexChunks({ userId: user.id, materialId: m.id, embed: false, chunks: [{ chunkIndex: 0, page: 1, content: PAPER }] });
    const out = await processPastPaper(m.id);
    expect(out.status).toBe('ready');
    const list = await api.get('/api/past-papers');
    expect(list.body.papers).toEqual([expect.objectContaining({ title: 'Exam 2022', materialId: m.id, status: 'ready', questionCount: 3 })]);
  });

  it("isolates users' papers", async () => {
    const a = await newUser();
    const b = await newUser();
    const p = (await a.api.post('/api/past-papers').send({ title: 'Private', text: PAPER })).body.paper;
    expect((await b.api.get(`/api/past-papers/${p.id}`)).status).toBe(404);
    expect((await b.api.delete(`/api/past-papers/${p.id}`)).status).toBe(404);
    expect((await b.api.get('/api/past-papers')).body.papers).toEqual([]);
    expect((await b.api.get('/api/past-papers/topic-weights')).body).toEqual({ topics: [], paperCount: 0 });
    expect((await a.api.get('/api/past-papers')).body.papers).toHaveLength(1);
  });
});
