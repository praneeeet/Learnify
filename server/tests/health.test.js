import { describe, it, expect } from 'vitest';
import { anon, newUser } from './helpers.js';

describe('platform', () => {
  it('health reports db status', async () => {
    const res = await anon.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.db).toBe('connected');
  });

  it('rejects unauthenticated API calls', async () => {
    const res = await anon.get('/api/tasks');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('unauthorized');
  });

  it('accepts a valid token', async () => {
    const { api } = await newUser();
    const res = await api.get('/api/does-not-exist');
    expect(res.status).toBe(404);
  });
});
