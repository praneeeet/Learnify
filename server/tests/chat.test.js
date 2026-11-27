import { describe, it, expect, beforeAll } from 'vitest';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';
import { processMaterial } from '../services/ingestService.js';

describe('chat (AI disabled)', () => {
  let a;
  let b;
  beforeAll(async () => {
    a = await newUser();
    b = await newUser();
  });

  it('POST /chat and /chat/stream return 503 ai_unavailable, never a canned answer', async () => {
    const res = await a.api.post('/api/chat').send({ message: 'What is entropy?' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ai_unavailable');
    const s = await a.api.post('/api/chat/stream').send({ message: 'What is entropy?', mode: 'socratic' });
    expect(s.status).toBe(503);
    expect(s.headers['content-type']).toMatch(/json/);
    const stored = await query('SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1', [a.user.id]);
    expect(stored.rows[0].n).toBe(0);
  });

  it('validates the body', async () => {
    expect((await a.api.post('/api/chat').send({ message: '' })).status).toBe(400);
    expect((await a.api.post('/api/chat').send({ message: 'hi', mode: 'oracle' })).status).toBe(400);
  });

  it('history is scoped by user, material and mode; clear deletes only that scope', async () => {
    const m = await query(`INSERT INTO materials (user_id, name, type) VALUES ($1, 'Doc', 'TXT') RETURNING id`, [a.user.id]);
    const mid = m.rows[0].id;
    const sources = [{ tag: 'S1', label: 'Doc, p.1', chunkId: 1, materialId: mid, noteId: null, page: 1, snippet: 'x', link: `/materials/${mid}?page=1&chunk=1` }];
    await query(
      `INSERT INTO chat_messages (user_id, material_id, mode, role, content, sources, created_at) VALUES
        ($1, NULL, 'tutor', 'user', 'general q', '[]', NOW() - INTERVAL '3 minutes'),
        ($1, NULL, 'tutor', 'assistant', 'general a', '[]', NOW() - INTERVAL '2 minutes'),
        ($1, $2, 'socratic', 'user', 'doc q', '[]', NOW() - INTERVAL '1 minute'),
        ($1, $2, 'socratic', 'assistant', 'doc a [S1]', $3::jsonb, NOW())`, [a.user.id, mid, JSON.stringify(sources)]);
    const general = await a.api.get('/api/chat/history');
    expect(general.body.messages.map(x => x.content)).toEqual(['general q', 'general a']);
    const doc = await a.api.get(`/api/chat/history?materialId=${mid}&mode=socratic`);
    expect(doc.body.messages).toHaveLength(2);
    expect(doc.body.messages[1]).toMatchObject({ role: 'assistant', mode: 'socratic', materialId: mid, sources });
    expect((await a.api.get(`/api/chat/history?materialId=${mid}&mode=tutor`)).body.messages).toEqual([]);
    expect((await b.api.get('/api/chat/history')).body.messages).toEqual([]);
    expect((await b.api.get(`/api/chat/history?materialId=${mid}`)).body.messages).toEqual([]);

    await b.api.delete(`/api/chat/history?materialId=${mid}`);
    expect((await a.api.get(`/api/chat/history?materialId=${mid}`)).body.messages).toHaveLength(2);
    expect((await a.api.delete(`/api/chat/history?materialId=${mid}`)).body).toEqual({ ok: true });
    expect((await a.api.get(`/api/chat/history?materialId=${mid}`)).body.messages).toEqual([]);
    expect((await a.api.get('/api/chat/history')).body.messages).toHaveLength(2);
  });
});

describe('resources (AI disabled)', () => {
  let a;
  let b;
  let conceptId;
  beforeAll(async () => {
    a = await newUser();
    b = await newUser();
    const s = await query(`INSERT INTO subjects (user_id, name) VALUES ($1, 'Physics') RETURNING id`, [a.user.id]);
    conceptId = (await query(`INSERT INTO concepts (user_id, subject_id, label) VALUES ($1, $2, 'Doppler Effect') RETURNING id`, [a.user.id, s.rows[0].id])).rows[0].id;
    const text = `# Waves\n\nThe Doppler effect is the change in frequency of a wave for an observer moving relative to its source. ${'Sound waves compress ahead of a moving source. '.repeat(10)}`;
    const up = await a.api.post('/api/materials/upload').attach('file', Buffer.from(text), 'waves.txt');
    await processMaterial(up.body.material.id);
  });

  it('returns own passages first plus search links, and webAvailable: false', async () => {
    const res = await a.api.get(`/api/resources?conceptId=${conceptId}`);
    expect(res.status).toBe(200);
    expect(res.body.concept).toMatchObject({ id: conceptId, label: 'Doppler Effect', subjectName: 'Physics' });
    expect(res.body.fromMaterials.length).toBeGreaterThan(0);
    expect(res.body.fromMaterials[0]).toMatchObject({ tag: 'S1', label: expect.stringContaining('waves.txt') });
    expect(res.body.webAvailable).toBe(false);
    expect(res.body.web).toEqual([]);
    expect(res.body.searchLinks).toEqual([
      { label: 'YouTube: Doppler Effect', url: 'https://www.youtube.com/results?search_query=Doppler%20Effect%20Physics' },
      { label: 'Wikipedia: Doppler Effect', url: 'https://en.wikipedia.org/w/index.php?search=Doppler%20Effect' },
      { label: 'Google: Doppler Effect', url: 'https://www.google.com/search?q=Doppler%20Effect%20Physics' },
    ]);
    expect((await b.api.get(`/api/resources?conceptId=${conceptId}`)).status).toBe(404);
    expect((await a.api.get('/api/resources')).status).toBe(400);
  });

  it('POST /resources/add creates a queued LINK material and a reading task for the concept', async () => {
    const res = await a.api.post('/api/resources/add').send({ url: 'https://en.wikipedia.org/wiki/Doppler_effect', title: 'Doppler effect (Wikipedia)', conceptId });
    expect(res.status).toBe(201);
    expect(res.body.material).toMatchObject({ type: 'LINK', ingestStatus: 'pending', sourceUrl: 'https://en.wikipedia.org/wiki/Doppler_effect', name: 'Doppler effect (Wikipedia)' });
    expect(res.body.task).toMatchObject({ title: 'Read: Doppler effect (Wikipedia)', source: 'resource', kind: 'reading', conceptId, conceptLabel: 'Doppler Effect', materialId: res.body.material.id, status: 'todo' });
    const yt = await a.api.post('/api/resources/add').send({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(yt.body.material.type).toBe('VIDEO');
    expect(yt.body.task.title).toBe('Read: youtube.com');
    expect((await b.api.post('/api/resources/add').send({ url: 'https://example.com', conceptId })).status).toBe(404);
    expect((await a.api.post('/api/resources/add').send({ url: 'javascript:alert(1)' })).status).toBe(400);
  });
});
