import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'fs';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';
import { resolveStoredPath } from '../middleware/upload.js';
import { processMaterial } from '../services/ingestService.js';

const para = (topic, n, from = 0) => Array.from({ length: n }, (_, i) =>
  `${topic} statement ${from + i} describes a property of ${topic.toLowerCase()} systems in detail.`).join(' ');

// ~9,000 chars → several synthetic pages
const LONG_TEXT = [
  'Introduction to Vectors', para('Vector', 25), para('Vector', 25, 25),
  'Matrices and Determinants', para('Matrix', 25), para('Matrix', 25, 25),
  'Eigenvalues', para('Eigenvalue', 25), para('Eigenvalue', 25, 25),
].join('\n\n');

const MD_TEXT = `# Graph Theory\n\nA graph is a set of vertices joined by edges. ${para('Graph', 6)}\n\n## Trees\n\nA tree is a connected acyclic graph. ${para('Tree', 6)}`;

async function uploadAndProcess(api, buf, name, fields = {}) {
  let req = api.post('/api/materials/upload');
  for (const [k, v] of Object.entries(fields)) req = req.field(k, String(v));
  const up = await req.attach('file', Buffer.from(buf), name);
  expect(up.status).toBe(201);
  const result = await processMaterial(up.body.material.id);
  return { up, result, id: up.body.material.id };
}

describe('materials: upload, ingest, read', () => {
  let a;
  let b;
  let subjectId;
  let txt;
  let md;

  beforeAll(async () => {
    a = await newUser();
    b = await newUser();
    subjectId = (await query(`INSERT INTO subjects (user_id, name) VALUES ($1, 'Linear Algebra') RETURNING id`, [a.user.id])).rows[0].id;
    txt = await uploadAndProcess(a.api, LONG_TEXT, 'vectors.txt', { subjectId });
    md = await uploadAndProcess(a.api, MD_TEXT, 'graphs.md');
  });

  it('upload creates a pending material with detected type and subject', () => {
    const m = txt.up.body.material;
    expect(m).toMatchObject({ name: 'vectors.txt', type: 'TXT', kind: 'material', subjectId, subjectName: 'Linear Algebra', ingestStatus: 'pending', hasFile: true });
    expect(md.up.body.material.type).toBe('MD');
  });

  it('processMaterial (AI disabled) stores chunks, pages and a fallback summary, and awards XP', async () => {
    expect(txt.result.status).toBe('ready');
    const res = await a.api.get(`/api/materials/${txt.id}`);
    expect(res.status).toBe(200);
    const m = res.body.material;
    expect(m.ingestStatus).toBe('ready');
    expect(m.ingestProgress).toBe(100);
    expect(m.chunkCount).toBeGreaterThan(2);
    expect(m.pageCount).toBeGreaterThan(1);
    expect(m.summary.startsWith('Introduction to Vectors')).toBe(true);
    expect(m.summary.length).toBeLessThanOrEqual(310);
    expect(res.body.concepts).toEqual([]);
    const xp = await query(`SELECT count(*)::int AS n FROM xp_events WHERE user_id = $1 AND event = 'material_ready'`, [a.user.id]);
    expect(xp.rows[0].n).toBe(2);
    // No AI → no generated study items
    const cards = await query('SELECT count(*)::int AS n FROM flashcards WHERE material_id = $1', [txt.id]);
    expect(cards.rows[0].n).toBe(0);
  });

  it('content endpoint rebuilds the pages from chunks without duplicated overlap', async () => {
    const res = await a.api.get(`/api/materials/${txt.id}/content`);
    expect(res.status).toBe(200);
    const { pages } = res.body;
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0].page).toBe(1);
    const all = pages.map(p => p.text).join(' ').replace(/\s+/g, ' ');
    for (const s of ['Vector statement 49 ', 'Matrix statement 0 ', 'Eigenvalue statement 49 ']) {
      expect(all.split(s).length - 1).toBe(1);
    }
    const mdc = await a.api.get(`/api/materials/${md.id}/content`);
    expect(mdc.body.pages[0].heading).toBe('Graph Theory');
    expect(mdc.body.pages[0].text).toContain('## Trees');
  });

  it('serves the original file inline with its mime type', async () => {
    const res = await a.api.get(`/api/materials/${md.id}/file`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/markdown/);
    expect(res.headers['content-disposition']).toMatch(/^inline/);
    expect(res.text).toBe(MD_TEXT);
    // ?token= works for <a href> / PDF.js
    const { anon } = await import('./helpers.js');
    const t = await anon.get(`/api/materials/${md.id}/file?token=${a.token}`);
    expect(t.status).toBe(200);
  });

  it('lists with filters, renames and moves between subjects', async () => {
    const all = await a.api.get('/api/materials');
    expect(all.body.materials.map(m => m.id)).toEqual(expect.arrayContaining([txt.id, md.id]));
    const bySubject = await a.api.get(`/api/materials?subjectId=${subjectId}`);
    expect(bySubject.body.materials.map(m => m.id)).toEqual([txt.id]);
    const byQ = await a.api.get('/api/materials?q=graphs');
    expect(byQ.body.materials.map(m => m.id)).toEqual([md.id]);
    const patched = await a.api.patch(`/api/materials/${md.id}`).send({ name: 'Graph theory notes', subjectId });
    expect(patched.status).toBe(200);
    expect(patched.body.material).toMatchObject({ name: 'Graph theory notes', subjectId });
    const cleared = await a.api.patch(`/api/materials/${md.id}`).send({ subjectId: null });
    expect(cleared.body.material.subjectId).toBeNull();
  });

  it('rejects unsupported files and bad input', async () => {
    const bad = await a.api.post('/api/materials/upload').attach('file', Buffer.from('MZ'), 'virus.exe');
    expect(bad.status).toBe(400);
    const none = await a.api.post('/api/materials/upload');
    expect(none.status).toBe(400);
    const link = await a.api.post('/api/materials/link').send({ url: 'ftp://example.com/x' });
    expect(link.status).toBe(400);
  });

  it('links: YouTube becomes VIDEO; ingestion fails clearly without AI; private addresses are refused', async () => {
    const yt = await a.api.post('/api/materials/link').send({ url: 'https://youtu.be/dQw4w9WgXcQ' });
    expect(yt.status).toBe(201);
    expect(yt.body.material).toMatchObject({ type: 'VIDEO', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', ingestStatus: 'pending', hasFile: false });
    const r = await processMaterial(yt.body.material.id);
    expect(r.status).toBe('failed');
    const m = (await a.api.get(`/api/materials/${yt.body.material.id}`)).body.material;
    expect(m.ingestStatus).toBe('failed');
    expect(m.ingestError).toMatch(/needs AI/i);
    expect((await a.api.get(`/api/materials/${yt.body.material.id}/file`)).status).toBe(404);

    const local = await a.api.post('/api/materials/link').send({ url: 'http://127.0.0.1:8080/admin', title: 'Sneaky' });
    expect(local.body.material.type).toBe('LINK');
    expect((await processMaterial(local.body.material.id)).status).toBe('failed');
    const lm = (await a.api.get(`/api/materials/${local.body.material.id}`)).body.material;
    expect(lm.ingestError).toMatch(/private or local/i);

    const re = await a.api.post(`/api/materials/${local.body.material.id}/reingest`);
    expect(re.status).toBe(200);
    expect(re.body.material).toMatchObject({ ingestStatus: 'pending', ingestProgress: 0, ingestError: null });
  });

  it('past papers are handed to processPastPaper instead of curriculum generation', async () => {
    const paper = await uploadAndProcess(a.api, 'Q1 (10 marks) Define a vector space.\n\nQ2 (5 marks) Compute a determinant.', 'exam-2024.txt', { kind: 'past_paper' });
    expect(paper.up.body.material.kind).toBe('past_paper');
    expect(paper.result.status).toBe('ready');
    const pp = await query('SELECT id FROM past_papers WHERE material_id = $1 AND user_id = $2', [paper.id, a.user.id]);
    expect(pp.rowCount).toBe(1);
    expect((await query('SELECT count(*)::int AS n FROM chunks WHERE material_id = $1', [paper.id])).rows[0].n).toBeGreaterThan(0);
  });

  it('highlights: create, list, delete', async () => {
    const h = await a.api.post(`/api/materials/${txt.id}/highlights`).send({ page: 2, text: 'Matrix statement 3', note: 'exam!', color: 'green' });
    expect(h.status).toBe(201);
    expect(h.body.highlight).toMatchObject({ page: 2, text: 'Matrix statement 3', note: 'exam!', color: 'green' });
    const def = await a.api.post(`/api/materials/${txt.id}/highlights`).send({ text: 'no page' });
    expect(def.body.highlight.color).toBe('yellow');
    const list = await a.api.get(`/api/materials/${txt.id}/highlights`);
    expect(list.body.highlights).toHaveLength(2);
    expect((await b.api.delete(`/api/reader/highlights/${h.body.highlight.id}`)).status).toBe(404);
    expect((await a.api.delete(`/api/reader/highlights/${h.body.highlight.id}`)).status).toBe(200);
    expect((await a.api.get(`/api/materials/${txt.id}/highlights`)).body.highlights).toHaveLength(1);
    expect((await a.api.post(`/api/materials/${txt.id}/highlights`).send({ text: '' })).status).toBe(400);
  });

  it('reading progress accumulates, awards XP after 5 min a day, and detects skipped concept pages', async () => {
    const c = await query(`INSERT INTO concepts (user_id, label) VALUES ($1, 'Vector Spaces') RETURNING id`, [a.user.id]);
    const chunk = await query('SELECT id FROM chunks WHERE material_id = $1 AND page = 1 ORDER BY chunk_index LIMIT 1', [txt.id]);
    await query('INSERT INTO chunk_concepts (chunk_id, concept_id) VALUES ($1, $2)', [chunk.rows[0].id, c.rows[0].id]);

    expect((await a.api.post(`/api/materials/${txt.id}/reading`).send({ page: 1, seconds: 5 })).body).toEqual({ ok: true });
    await a.api.post(`/api/materials/${txt.id}/reading`).send({ page: 1, seconds: 5 });
    const r1 = await a.api.post(`/api/materials/${txt.id}/reading`).send({ page: 2, seconds: 290 });
    expect(r1.body.xp).toMatchObject({ awarded: 5 });
    const r2 = await a.api.post(`/api/materials/${txt.id}/reading`).send({ page: 2, seconds: 60 });
    expect(r2.body.xp).toBeUndefined(); // once per material per day
    expect((await a.api.post(`/api/materials/${txt.id}/reading`).send({ page: 2, seconds: 601 })).status).toBe(400);

    const res = await a.api.get(`/api/materials/${txt.id}/reading`);
    expect(res.body.pages).toEqual([{ page: 1, seconds: 10 }, { page: 2, seconds: 350 }]);
    expect(res.body.totalSeconds).toBe(360);
    expect(res.body.skipped).toEqual([{ page: 1, heading: null, concepts: ['Vector Spaces'] }]);
  });

  it('reader: flashcard without AI, explain and checkpoint need AI, clip appends quotes to a clips note', async () => {
    const card = await a.api.post('/api/reader/flashcard').send({ text: 'Eigenvalue statement 4 describes a property of eigenvalue systems in detail.', materialId: txt.id, page: 3 });
    expect(card.status).toBe(201);
    expect(card.body.card.front).toBe('Explain: Eigenvalue statement 4 describes a property of eigenvalue systems in detail.');
    expect(card.body.card).toMatchObject({ materialId: txt.id, sourcePage: 3, subjectId, isDue: true });
    expect(card.body.card.preview).toBeTruthy();
    const stored = await query('SELECT chunk_id FROM flashcards WHERE id = $1', [card.body.card.id]);
    expect(stored.rows[0].chunk_id).toBeTruthy();

    const ex = await a.api.post('/api/reader/explain').send({ text: 'What is a vector?', materialId: txt.id });
    expect(ex.status).toBe(503);
    expect(ex.body.error.code).toBe('ai_unavailable');
    const cp = await a.api.post(`/api/materials/${txt.id}/checkpoint`).send({ page: 1 });
    expect(cp.status).toBe(503);

    const c1 = await a.api.post('/api/reader/clip').send({ text: 'A tree is a connected acyclic graph.', materialId: md.id, page: 1 });
    expect(c1.status).toBe(200);
    expect(c1.body.block).toMatchObject({ type: 'quote', orderIndex: 0 });
    expect(c1.body.block.text).toContain('— Graph theory notes, p.1');
    const c2 = await a.api.post('/api/reader/clip').send({ text: 'Second clip', materialId: md.id });
    expect(c2.body.noteId).toBe(c1.body.noteId);
    const note = await a.api.get(`/api/notes/${c1.body.noteId}`);
    expect(note.body.note.title).toBe('Clips — Graph theory notes');
    expect(note.body.note.blocks).toHaveLength(2);
    expect((await b.api.post('/api/reader/clip').send({ text: 'x', noteId: c1.body.noteId })).status).toBe(404);
    expect((await b.api.post('/api/reader/clip').send({ text: 'x', materialId: md.id })).status).toBe(404);
  });

  it('isolation: other users get 404 for everything about a material', async () => {
    const id = txt.id;
    for (const [method, url, body] of [
      ['get', `/api/materials/${id}`], ['patch', `/api/materials/${id}`, { name: 'x' }], ['delete', `/api/materials/${id}`],
      ['post', `/api/materials/${id}/reingest`], ['get', `/api/materials/${id}/file`], ['get', `/api/materials/${id}/content`],
      ['get', `/api/materials/${id}/highlights`], ['post', `/api/materials/${id}/highlights`, { text: 'x' }],
      ['post', `/api/materials/${id}/reading`, { page: 1, seconds: 5 }], ['get', `/api/materials/${id}/reading`],
      ['post', `/api/materials/${id}/checkpoint`, { page: 1 }], ['post', '/api/reader/flashcard', { text: 'x', materialId: id }],
    ]) {
      const res = await b.api[method](url).send(body);
      expect(res.status, `${method} ${url}`).toBe(404);
    }
    expect((await b.api.get('/api/materials')).body.materials).toEqual([]);
    const up = await b.api.post('/api/materials/upload').field('subjectId', String(subjectId)).attach('file', Buffer.from('hello world'), 'x.txt');
    expect(up.status).toBe(404);
    expect((await b.api.post('/api/materials/link').send({ url: 'https://example.com', subjectId })).status).toBe(404);
  });

  it('delete removes the row, its chunks and the stored file', async () => {
    const row = (await query('SELECT file_path FROM materials WHERE id = $1', [md.id])).rows[0];
    const abs = resolveStoredPath(row.file_path);
    expect(fs.existsSync(abs)).toBe(true);
    expect((await a.api.delete(`/api/materials/${md.id}`)).body).toEqual({ ok: true });
    expect((await a.api.get(`/api/materials/${md.id}`)).status).toBe(404);
    expect((await query('SELECT count(*)::int AS n FROM chunks WHERE material_id = $1', [md.id])).rows[0].n).toBe(0);
    await new Promise(r => setTimeout(r, 50));
    expect(fs.existsSync(abs)).toBe(false);
  });
});
