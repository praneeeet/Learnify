import { describe, it, expect, beforeAll } from 'vitest';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';

describe('notes', () => {
  let a;
  let b;
  let noteId;
  let subjectId;

  beforeAll(async () => {
    a = await newUser();
    b = await newUser();
    subjectId = (await query(`INSERT INTO subjects (user_id, name) VALUES ($1, 'Chemistry') RETURNING id`, [a.user.id])).rows[0].id;
  });

  it('creates a note and awards note_created XP', async () => {
    const res = await a.api.post('/api/notes').send({ title: 'Acids and bases', subjectId });
    expect(res.status).toBe(201);
    expect(res.body.note).toMatchObject({ title: 'Acids and bases', subjectId, subjectName: 'Chemistry', blocks: [] });
    expect(res.body.xp).toMatchObject({ awarded: 5 });
    noteId = res.body.note.id;
    expect((await a.api.post('/api/notes').send({ title: '' })).status).toBe(400);
    expect((await b.api.post('/api/notes').send({ title: 'x', subjectId })).status).toBe(404);
  });

  it('adds, inserts, updates and deletes blocks', async () => {
    const h = await a.api.post(`/api/notes/${noteId}/blocks`).send({ type: 'h1', text: 'pH scale' });
    expect(h.status).toBe(201);
    expect(h.body.block).toMatchObject({ type: 'h1', text: 'pH scale', done: false, orderIndex: 0 });
    const t = await a.api.post(`/api/notes/${noteId}/blocks`).send({ type: 'todo', text: 'Learn pKa' });
    expect(t.body.block.orderIndex).toBe(1);
    const mid = await a.api.post(`/api/notes/${noteId}/blocks`).send({ type: 'text', text: 'pH = -log[H+]', afterBlockId: h.body.block.id });
    expect(mid.body.block.orderIndex).toBe(1);
    let note = (await a.api.get(`/api/notes/${noteId}`)).body.note;
    expect(note.blocks.map(x => x.text)).toEqual(['pH scale', 'pH = -log[H+]', 'Learn pKa']);

    const done = await a.api.patch(`/api/notes/${noteId}/blocks/${t.body.block.id}`).send({ done: true, text: 'Learn pKa values' });
    expect(done.body.block).toMatchObject({ done: true, text: 'Learn pKa values', type: 'todo' });
    expect((await a.api.patch(`/api/notes/${noteId}/blocks/${t.body.block.id}`).send({ type: 'banner' })).status).toBe(400);

    expect((await a.api.delete(`/api/notes/${noteId}/blocks/${mid.body.block.id}`)).body).toEqual({ ok: true });
    note = (await a.api.get(`/api/notes/${noteId}`)).body.note;
    expect(note.blocks.map(x => x.text)).toEqual(['pH scale', 'Learn pKa values']);
    expect((await a.api.delete(`/api/notes/${noteId}/blocks/${mid.body.block.id}`)).status).toBe(404);
  });

  it('reorders blocks and rejects incomplete orders', async () => {
    const note = (await a.api.get(`/api/notes/${noteId}`)).body.note;
    const ids = note.blocks.map(x => x.id);
    const res = await a.api.put(`/api/notes/${noteId}/blocks/order`).send({ blockIds: [...ids].reverse() });
    expect(res.body).toEqual({ ok: true });
    const after = (await a.api.get(`/api/notes/${noteId}`)).body.note;
    expect(after.blocks.map(x => x.id)).toEqual([...ids].reverse());
    expect(after.blocks.map(x => x.orderIndex)).toEqual([0, 1]);
    expect((await a.api.put(`/api/notes/${noteId}/blocks/order`).send({ blockIds: [ids[0]] })).status).toBe(400);
    expect((await a.api.put(`/api/notes/${noteId}/blocks/order`).send({ blockIds: [ids[0], ids[0]] })).status).toBe(400);
  });

  it('lists with preview, filters by subject and text, and renames', async () => {
    const other = await a.api.post('/api/notes').send({ title: 'Organic' });
    await a.api.post(`/api/notes/${other.body.note.id}/blocks`).send({ type: 'text', text: 'Benzene rings are aromatic.' });
    const list = await a.api.get('/api/notes');
    expect(list.body.notes.length).toBe(2);
    const organic = list.body.notes.find(n => n.id === other.body.note.id);
    expect(organic.preview).toBe('Benzene rings are aromatic.');
    expect((await a.api.get(`/api/notes?subjectId=${subjectId}`)).body.notes.map(n => n.id)).toEqual([noteId]);
    expect((await a.api.get('/api/notes?q=benzene')).body.notes.map(n => n.id)).toEqual([other.body.note.id]);
    const renamed = await a.api.patch(`/api/notes/${other.body.note.id}`).send({ title: 'Organic chemistry', subjectId });
    expect(renamed.body.note).toMatchObject({ title: 'Organic chemistry', subjectId });
    expect((await a.api.delete(`/api/notes/${other.body.note.id}`)).body).toEqual({ ok: true });
    expect((await a.api.get(`/api/notes/${other.body.note.id}`)).status).toBe(404);
  });

  it('AI actions return 503 when AI is not configured', async () => {
    const s = await a.api.post(`/api/notes/${noteId}/summarize`);
    expect(s.status).toBe(503);
    expect(s.body.error.code).toBe('ai_unavailable');
    expect((await a.api.post(`/api/notes/${noteId}/flashcards`)).status).toBe(503);
  });

  it('isolation: another user cannot see or change the note or its blocks', async () => {
    const blockId = (await a.api.get(`/api/notes/${noteId}`)).body.note.blocks[0].id;
    for (const [method, url, body] of [
      ['get', `/api/notes/${noteId}`], ['patch', `/api/notes/${noteId}`, { title: 'hacked' }], ['delete', `/api/notes/${noteId}`],
      ['post', `/api/notes/${noteId}/blocks`, { type: 'text', text: 'x' }],
      ['patch', `/api/notes/${noteId}/blocks/${blockId}`, { text: 'x' }], ['delete', `/api/notes/${noteId}/blocks/${blockId}`],
      ['put', `/api/notes/${noteId}/blocks/order`, { blockIds: [blockId] }],
    ]) {
      const res = await b.api[method](url).send(body);
      expect(res.status, `${method} ${url}`).toBe(404);
    }
    // A block id from note A used under B's own note is not found either
    const own = await b.api.post('/api/notes').send({ title: 'Mine' });
    expect((await b.api.patch(`/api/notes/${own.body.note.id}/blocks/${blockId}`).send({ text: 'x' })).status).toBe(404);
    expect((await b.api.get('/api/notes')).body.notes.map(n => n.id)).toEqual([own.body.note.id]);
    const still = (await a.api.get(`/api/notes/${noteId}`)).body.note;
    expect(still.title).toBe('Acids and bases');
    expect(still.blocks).toHaveLength(2);
  });
});
