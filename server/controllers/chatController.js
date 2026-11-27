import { z } from 'zod';
import { query } from '../config/db.js';
import { asyncHandler } from '../middleware/errors.js';
import { aiEnabled, AIUnavailableError } from '../services/ai/gemini.js';
import { checkScope, prepareTurn, runTurn, turnCitations, messageDto } from '../services/tutorService.js';

const optionalId = z.preprocess(v => (v === '' || v === undefined ? undefined : v), z.coerce.number().int().positive().optional());
const MODES = ['tutor', 'socratic'];
const SCOPES = ['materials', 'hybrid', 'outside'];

export const schemas = {
  historyQuery: z.object({ materialId: optionalId, subjectId: optionalId, mode: z.enum(MODES).optional(), scope: z.enum(SCOPES).optional() }),
  clearQuery: z.object({ materialId: optionalId, subjectId: optionalId, scope: z.enum(SCOPES).optional() }),
  message: z.object({
    message: z.string().trim().min(1).max(4000),
    materialId: z.number().int().positive().nullable().optional(),
    conceptId: z.number().int().positive().nullable().optional(),
    subjectId: z.number().int().positive().nullable().optional(),
    mode: z.enum(MODES).default('tutor'),
    scope: z.enum(SCOPES).default('materials'),
  }),
};

function scopeWhere({ scope, subjectId }, params) {
  let sql = '';
  if (scope === 'outside') sql += ` AND scope = 'outside'`;
  else if (scope) sql += ` AND scope <> 'outside'`;
  if (subjectId) { params.push(subjectId); sql += ` AND subject_id = $${params.length}`; }
  return sql;
}

export const history = asyncHandler(async (req, res) => {
  const { materialId, subjectId, mode, scope } = req.valid.query;
  const params = [req.userId, materialId ?? null];
  let sql = `SELECT * FROM chat_messages WHERE user_id = $1 AND material_id IS NOT DISTINCT FROM $2`;
  if (mode) { params.push(mode); sql += ` AND mode = $${params.length}`; }
  sql += scopeWhere({ scope, subjectId }, params);
  const r = await query(`SELECT * FROM (${sql} ORDER BY created_at DESC, id DESC LIMIT 200) x ORDER BY created_at, id`, params);
  res.json({ messages: r.rows.map(messageDto) });
});

export const clear = asyncHandler(async (req, res) => {
  const { materialId, subjectId, scope } = req.valid.query;
  const params = [req.userId, materialId ?? null];
  const extra = scopeWhere({ scope, subjectId }, params);
  await query(`DELETE FROM chat_messages WHERE user_id = $1 AND material_id IS NOT DISTINCT FROM $2${extra}`, params);
  res.json({ ok: true });
});

export const send = asyncHandler(async (req, res) => {
  if (!aiEnabled()) throw new AIUnavailableError();
  const { message, materialId, conceptId, subjectId, mode, scope } = req.body;
  const effectiveMaterialId = scope === 'outside' ? null : (materialId ?? null);
  const turn = await prepareTurn({
    userId: req.userId, message, materialId: effectiveMaterialId,
    conceptId: conceptId ?? null, subjectId: subjectId ?? null, mode, scope,
  });
  const result = await runTurn(turn);
  res.json(result);
});

/** Server-sent events: citations → delta* → done (or error). */
export const stream = asyncHandler(async (req, res) => {
  if (!aiEnabled()) throw new AIUnavailableError();
  const { message, materialId, conceptId, subjectId, mode, scope } = req.body;
  const effectiveMaterialId = scope === 'outside' ? null : (materialId ?? null);
  // Ownership errors are reported as normal JSON before the stream starts
  await checkScope(req.userId, { materialId: effectiveMaterialId, conceptId, subjectId });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();
  const ac = new AbortController();
  let closed = false;
  res.on('close', () => { if (!res.writableEnded) { closed = true; ac.abort(); } });
  const send = (event, data) => { if (!closed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const ping = setInterval(() => { if (!closed) res.write(': ping\n\n'); }, 15000);

  try {
    const turn = await prepareTurn({
      userId: req.userId, message, materialId: effectiveMaterialId,
      conceptId: conceptId ?? null, subjectId: subjectId ?? null, mode, scope,
    });
    if (closed) return;
    send('citations', turnCitations(turn));
    const result = await runTurn(turn, { onDelta: text => send('delta', { text }), signal: ac.signal });
    if (result) send('done', { message: result.message, citations: result.citations });
  } catch (err) {
    if (!closed) send('error', { message: err.status && err.status < 500 ? err.message : (err.message || 'The tutor failed to answer.'), code: err.code || 'server_error' });
  } finally {
    clearInterval(ping);
    if (!closed) res.end();
  }
});
