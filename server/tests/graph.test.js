import { describe, it, expect } from 'vitest';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';
import { layout } from '../services/graphLayout.js';

describe('graphLayout (unit)', () => {
  it('lays out prerequisite layers left to right inside the canvas', () => {
    const nodes = [{ id: 1, label: 'A' }, { id: 2, label: 'B' }, { id: 3, label: 'C' }, { id: 4, label: 'D' }];
    const edges = [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 1, to: 4 }];
    const pos = layout(nodes, edges);
    expect(pos.get(1).x).toBeLessThan(pos.get(2).x);
    expect(pos.get(2).x).toBeLessThan(pos.get(3).x);
    expect(pos.get(2).x).toBe(pos.get(4).x);
    expect(pos.get(2).y).not.toBe(pos.get(4).y);
    for (const p of pos.values()) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(960);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(560);
    }
    expect([...layout(nodes, edges).entries()]).toEqual([...pos.entries()]);
  });

  it('uses a grid when there are no edges and survives cycles', () => {
    const nodes = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, label: `N${i}` }));
    const grid = layout(nodes, []);
    expect(new Set([...grid.values()].map(p => `${p.x},${p.y}`)).size).toBe(7);
    const cyc = layout(nodes.slice(0, 3), [{ from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 1 }]);
    expect(cyc.size).toBe(3);
  });
});

describe('concepts API', () => {
  it('creates concepts, links prerequisites, rejects cycles and lays out the graph', async () => {
    const { api, user } = await newUser();
    const s = (await query(`INSERT INTO subjects (user_id, name) VALUES ($1,'Calculus') RETURNING id`, [user.id])).rows[0];
    const mk = async label => {
      const r = await api.post('/api/concepts').send({ label, subjectId: s.id, description: `About ${label}` });
      expect(r.status).toBe(201);
      return r.body.concept;
    };
    const a = await mk('Functions');
    const b = await mk('Limits');
    const c = await mk('Derivatives');
    expect(a).toMatchObject({ label: 'Functions', subjectId: s.id, subjectName: 'Calculus', mastery: 0, status: 'new', evidenceCount: 0, x: null, y: null });
    expect((await api.post('/api/concepts').send({ label: 'limits' })).status).toBe(409);

    const e1 = await api.post(`/api/concepts/${b.id}/prerequisites`).send({ prereqId: a.id });
    expect(e1.status).toBe(201);
    expect(e1.body.edge).toMatchObject({ from: a.id, to: b.id });
    expect((await api.post(`/api/concepts/${c.id}/prerequisites`).send({ prereqId: b.id })).status).toBe(201);

    const cycle = await api.post(`/api/concepts/${a.id}/prerequisites`).send({ prereqId: c.id });
    expect(cycle.status).toBe(409);
    expect(cycle.body.error.code).toBe('cycle');
    expect((await api.post(`/api/concepts/${a.id}/prerequisites`).send({ prereqId: a.id })).status).toBe(409);
    expect((await api.post(`/api/concepts/${b.id}/prerequisites`).send({ prereqId: a.id })).status).toBe(409);

    const g = await api.get(`/api/concepts/graph?subjectId=${s.id}`);
    expect(g.status).toBe(200);
    expect(g.body.nodes).toHaveLength(3);
    expect(g.body.edges).toHaveLength(2);
    const pos = new Map(g.body.nodes.map(n => [n.id, n]));
    for (const n of g.body.nodes) {
      expect(typeof n.x).toBe('number');
      expect(typeof n.y).toBe('number');
      expect(n.stats).toMatchObject({ attempts: 0, cards: 0, dueCards: 0 });
    }
    expect(pos.get(a.id).x).toBeLessThan(pos.get(b.id).x);
    expect(pos.get(b.id).x).toBeLessThan(pos.get(c.id).x);
    const g2 = await api.get(`/api/concepts/graph?subjectId=${s.id}`);
    expect(g2.body.nodes.map(n => [n.x, n.y])).toEqual(g.body.nodes.map(n => [n.x, n.y]));

    // Stored positions win over the computed layout
    const moved = await api.patch(`/api/concepts/${a.id}`).send({ x: 5, y: 7 });
    expect(moved.body.concept).toMatchObject({ x: 5, y: 7 });
    const g3 = await api.get('/api/concepts/graph');
    expect(g3.body.nodes.find(n => n.id === a.id)).toMatchObject({ x: 5, y: 7 });

    await query('INSERT INTO flashcards (user_id, concept_id, front, back) VALUES ($1,$2,$3,$4)', [user.id, b.id, 'lim', 'value approached']);
    const detail = await api.get(`/api/concepts/${b.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.concept.label).toBe('Limits');
    expect(detail.body.prerequisites).toEqual([expect.objectContaining({ id: a.id, label: 'Functions', edgeId: e1.body.edge.id })]);
    expect(detail.body.dependents.map(d => d.id)).toEqual([c.id]);
    expect(detail.body.stats).toMatchObject({ attempts: 0, accuracy: null, cards: 1, dueCards: 1 });
    expect(detail.body.passages).toEqual([]);
    expect(detail.body.misconceptions).toEqual([]);

    expect((await api.delete(`/api/concepts/prerequisites/${e1.body.edge.id}`)).body).toEqual({ ok: true });
    expect((await api.get(`/api/concepts/${b.id}`)).body.prerequisites).toEqual([]);
    expect((await api.patch(`/api/concepts/${c.id}`).send({ label: 'Functions' })).status).toBe(409);
    expect((await api.patch(`/api/concepts/${c.id}`).send({ label: 'Differentiation', description: null })).body.concept)
      .toMatchObject({ label: 'Differentiation', description: null });
    expect((await api.delete(`/api/concepts/${c.id}`)).body).toEqual({ ok: true });
    expect((await api.get('/api/concepts')).body.concepts.map(x => x.label)).toEqual(['Functions', 'Limits']);
  });

  it("isolates users' concepts", async () => {
    const a = await newUser();
    const b = await newUser();
    const ca = (await a.api.post('/api/concepts').send({ label: 'Secret' })).body.concept;
    const cb = (await b.api.post('/api/concepts').send({ label: 'Mine' })).body.concept;
    expect((await b.api.get(`/api/concepts/${ca.id}`)).status).toBe(404);
    expect((await b.api.patch(`/api/concepts/${ca.id}`).send({ label: 'x' })).status).toBe(404);
    expect((await b.api.delete(`/api/concepts/${ca.id}`)).status).toBe(404);
    expect((await b.api.post(`/api/concepts/${cb.id}/prerequisites`).send({ prereqId: ca.id })).status).toBe(404);
    expect((await b.api.post(`/api/concepts/${ca.id}/prerequisites`).send({ prereqId: cb.id })).status).toBe(404);
    const e = (await a.api.post('/api/concepts').send({ label: 'Secret 2' })).body.concept;
    const edge = (await a.api.post(`/api/concepts/${e.id}/prerequisites`).send({ prereqId: ca.id })).body.edge;
    expect((await b.api.delete(`/api/concepts/prerequisites/${edge.id}`)).status).toBe(404);
    const g = await b.api.get('/api/concepts/graph');
    expect(g.body.nodes.map(n => n.id)).toEqual([cb.id]);
    expect(g.body.edges).toEqual([]);
  });
});
