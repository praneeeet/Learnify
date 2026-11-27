// RAG core: store chunks with embeddings, and hybrid (vector + keyword) retrieval with RRF.
// Works with pgvector (chunks.embedding_v) or without it (REAL[] + cosine in Node).
import { query, hasVector } from '../config/db.js';
import { aiEnabled, embedTexts, embedQuery } from './ai/gemini.js';

const toVectorLiteral = v => `[${v.join(',')}]`;

/**
 * Replace all chunks of a material or note.
 * @param {{userId:number, materialId?:number, noteId?:number,
 *          chunks:{chunkIndex:number,page?:number,heading?:string,content:string,tokenEst?:number}[],
 *          embed?:boolean, onProgress?:(done:number,total:number)=>void}} p
 * @returns {Promise<{ids:number[], embedded:boolean}>}
 */
export async function indexChunks({ userId, materialId = null, noteId = null, chunks, embed = true, onProgress }) {
  if (!materialId && !noteId) throw new Error('indexChunks needs materialId or noteId');
  let vectors = null;
  if (embed && aiEnabled() && chunks.length) {
    try {
      vectors = [];
      for (let i = 0; i < chunks.length; i += 100) {
        const batch = chunks.slice(i, i + 100).map(c => (c.heading ? `${c.heading}\n` : '') + c.content);
        vectors.push(...await embedTexts(batch, { userId }));
        onProgress?.(Math.min(i + 100, chunks.length), chunks.length);
      }
    } catch (err) {
      console.warn('[rag] embedding failed, storing chunks without vectors:', err.message);
      vectors = null;
    }
  }
  const vec = await hasVector();
  await deleteChunks({ materialId, noteId });
  const ids = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const e = vectors?.[i] || null;
    const cols = ['user_id', 'material_id', 'note_id', 'chunk_index', 'page', 'heading', 'content', 'token_est', 'embedding'];
    const vals = [userId, materialId, noteId, c.chunkIndex ?? i, c.page ?? null, c.heading ?? null, c.content, c.tokenEst ?? Math.ceil(c.content.length / 4), e];
    if (vec && e) { cols.push('embedding_v'); vals.push(toVectorLiteral(e)); }
    const placeholders = vals.map((_, j) => (cols[j] === 'embedding_v' ? `$${j + 1}::vector` : `$${j + 1}`));
    const r = await query(`INSERT INTO chunks (${cols.join(',')}) VALUES (${placeholders.join(',')}) RETURNING id`, vals);
    ids.push(r.rows[0].id);
  }
  return { ids, embedded: Boolean(vectors) };
}

export async function deleteChunks({ materialId = null, noteId = null }) {
  if (materialId) await query('DELETE FROM chunks WHERE material_id = $1', [materialId]);
  if (noteId) await query('DELETE FROM chunks WHERE note_id = $1', [noteId]);
}

/** Build the WHERE clause shared by keyword and vector search. */
function scopeSql({ userId, materialId, noteId, conceptId, subjectId }, params) {
  params.push(userId);
  const where = [`c.user_id = $${params.length}`];
  if (materialId) { params.push(materialId); where.push(`c.material_id = $${params.length}`); }
  if (noteId) { params.push(noteId); where.push(`c.note_id = $${params.length}`); }
  if (conceptId) { params.push(conceptId); where.push(`EXISTS (SELECT 1 FROM chunk_concepts cc WHERE cc.chunk_id = c.id AND cc.concept_id = $${params.length})`); }
  if (subjectId) {
    params.push(subjectId);
    where.push(`(EXISTS (SELECT 1 FROM materials m2 WHERE m2.id = c.material_id AND m2.subject_id = $${params.length})
               OR EXISTS (SELECT 1 FROM notes n2 WHERE n2.id = c.note_id AND n2.subject_id = $${params.length}))`);
  }
  return where.join(' AND ');
}

async function keywordSearch(scope, text, limit) {
  const params = [];
  const where = scopeSql(scope, params);
  params.push(text);
  const qi = params.length;
  params.push(limit);
  const r = await query(
    `SELECT c.id, ts_rank_cd(c.tsv, q) AS rank
       FROM chunks c, websearch_to_tsquery('english', $${qi}) q
      WHERE ${where} AND c.tsv @@ q
      ORDER BY rank DESC LIMIT $${params.length}`, params);
  if (r.rowCount) return r.rows.map(x => x.id);
  // Fall back to OR-ing the words (websearch_to_tsquery ANDs them)
  const words = (text.toLowerCase().match(/[a-z0-9]{3,}/g) || []).slice(0, 12);
  if (!words.length) return [];
  const p2 = [];
  const w2 = scopeSql(scope, p2);
  p2.push(words.join(' | '));
  const qi2 = p2.length;
  p2.push(limit);
  const r2 = await query(
    `SELECT c.id, ts_rank_cd(c.tsv, q) AS rank
       FROM chunks c, to_tsquery('english', $${qi2}) q
      WHERE ${w2} AND c.tsv @@ q
      ORDER BY rank DESC LIMIT $${p2.length}`, p2).catch(() => ({ rows: [] }));
  return r2.rows.map(x => x.id);
}

async function vectorSearch(scope, qvec, limit) {
  const params = [];
  const where = scopeSql(scope, params);
  if (await hasVector()) {
    params.push(toVectorLiteral(qvec));
    const vi = params.length;
    params.push(limit);
    const r = await query(
      `SELECT c.id FROM chunks c WHERE ${where} AND c.embedding_v IS NOT NULL
        ORDER BY c.embedding_v <=> $${vi}::vector LIMIT $${params.length}`, params);
    return r.rows.map(x => x.id);
  }
  // No pgvector: score in Node (vectors are unit-normalised, so dot product = cosine)
  const r = await query(`SELECT c.id, c.embedding FROM chunks c WHERE ${where} AND c.embedding IS NOT NULL LIMIT 20000`, params);
  const scored = r.rows.map(row => {
    let dot = 0;
    const e = row.embedding;
    for (let i = 0; i < e.length; i++) dot += e[i] * qvec[i];
    return { id: row.id, dot };
  });
  scored.sort((a, b) => b.dot - a.dot);
  return scored.slice(0, limit).map(x => x.id);
}

/**
 * Hybrid retrieval. Returns the top-k chunks for a question within the user's data.
 * @param {{userId:number, query:string, materialId?:number, noteId?:number, conceptId?:number, subjectId?:number, k?:number}} p
 * @returns {Promise<{id:number, content:string, page:number|null, heading:string|null, materialId:number|null,
 *   materialName:string|null, noteId:number|null, noteTitle:string|null, score:number}[]>}
 */
export async function retrieve({ userId, query: text, materialId, noteId, conceptId, subjectId, k = 8 }) {
  if (!text || !text.trim()) return [];
  const scope = { userId, materialId, noteId, conceptId, subjectId };
  const [kw, vec] = await Promise.all([
    keywordSearch(scope, text, 30),
    (async () => {
      if (!aiEnabled()) return [];
      try { return await vectorSearch(scope, await embedQuery(text, { userId }), 30); } catch (err) {
        console.warn('[rag] vector search skipped:', err.message);
        return [];
      }
    })(),
  ]);
  const scores = new Map();
  vec.forEach((id, i) => scores.set(id, (scores.get(id) || 0) + 1 / (60 + i + 1)));
  kw.forEach((id, i) => scores.set(id, (scores.get(id) || 0) + 1 / (60 + i + 1)));
  const top = [...scores.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);
  if (!top.length) return [];
  const r = await query(
    `SELECT c.id, c.content, c.page, c.heading, c.material_id, c.note_id, m.name AS material_name, n.title AS note_title
       FROM chunks c LEFT JOIN materials m ON m.id = c.material_id LEFT JOIN notes n ON n.id = c.note_id
      WHERE c.id = ANY($1::bigint[])`, [top.map(t => t[0])]);
  const byId = new Map(r.rows.map(x => [Number(x.id), x]));
  return top.map(([id, score]) => {
    const x = byId.get(Number(id));
    return x && {
      id: Number(x.id), content: x.content, page: x.page, heading: x.heading,
      materialId: x.material_id, materialName: x.material_name, noteId: x.note_id, noteTitle: x.note_title, score,
    };
  }).filter(Boolean);
}

/** Source label used in prompts and citations, e.g. "Lecture 7.pdf, p.12". */
export const sourceLabel = h => `${h.materialName || h.noteTitle || 'Source'}${h.page ? `, p.${h.page}` : ''}`;

/** Prompt context with [S1]..[Sn] labels. */
export function formatContext(hits, maxChars = 2400) {
  return hits.map((h, i) =>
    `[S${i + 1}] ${sourceLabel(h)}${h.heading ? ` — ${h.heading}` : ''}\n${h.content.slice(0, maxChars)}`
  ).join('\n\n---\n\n');
}

/**
 * Citations for the [S#] tags actually used in `text`.
 * @returns {{tag:string,label:string,chunkId:number,materialId:number|null,noteId:number|null,page:number|null,snippet:string,link:string}[]}
 */
export function citationsFrom(text, hits) {
  const used = [...new Set([...(text || '').matchAll(/\[S(\d+)\]/g)].map(m => Number(m[1]) - 1))]
    .filter(i => hits[i]).sort((a, b) => a - b);
  return used.map(i => toCitation(hits[i], i));
}

export function toCitation(h, i) {
  return {
    tag: `S${i + 1}`,
    label: sourceLabel(h),
    chunkId: h.id,
    materialId: h.materialId,
    noteId: h.noteId,
    page: h.page,
    snippet: h.content.slice(0, 240),
    link: h.materialId ? `/materials/${h.materialId}?page=${h.page || 1}&chunk=${h.id}` : `/notes?id=${h.noteId}`,
  };
}
