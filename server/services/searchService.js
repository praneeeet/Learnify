// Global search across the user's materials, notes, concepts, flashcards and passages. Keyword only (no AI calls),
// so it is cheap enough to run as the user types.
import { query } from '../config/db.js';
import { MATERIAL_SELECT, materialDto } from './ingestService.js';
import { cardOut } from './srsService.js';
import { conceptOut } from './masteryService.js';

const LIMIT = 5;
const likeEscape = s => s.replace(/[\\%_]/g, c => `\\${c}`);
const words = q => [...new Set((q.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || []))].slice(0, 8);

/** ±120 chars around the first query word found in text. */
export function snippetFor(text, q) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const lower = t.toLowerCase();
  let at = -1;
  for (const w of words(q)) {
    const i = lower.indexOf(w);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return t.slice(0, 240);
  const start = Math.max(0, at - 120);
  const end = Math.min(t.length, at + 120);
  return `${start > 0 ? '…' : ''}${t.slice(start, end).trim()}${end < t.length ? '…' : ''}`;
}

const PASSAGE_COLS = `c.id, c.material_id, c.note_id, c.page, c.content, m.name AS material_name, n.title AS note_title
  FROM chunks c LEFT JOIN materials m ON m.id = c.material_id LEFT JOIN notes n ON n.id = c.note_id`;

const passageOut = q => x => ({
  chunkId: Number(x.id),
  materialId: x.material_id,
  noteId: x.note_id,
  label: `${x.material_name || x.note_title || 'Source'}${x.page ? `, p.${x.page}` : ''}`,
  page: x.page,
  snippet: snippetFor(x.content, q),
  link: x.material_id ? `/materials/${x.material_id}?page=${x.page || 1}&chunk=${x.id}` : `/notes?id=${x.note_id}`,
});

/** Full-text search with prefix matching ("deriv:* & chain:*"), then OR, then a substring match for partial words. */
async function passages(userId, q) {
  const ws = words(q);
  if (!ws.length) return [];
  for (const op of [' & ', ' | ']) {
    const r = await query(
      `SELECT ${PASSAGE_COLS}, to_tsquery('english', $2) q
        WHERE c.user_id = $1 AND c.tsv @@ q
        ORDER BY ts_rank_cd(c.tsv, q) DESC, c.id LIMIT $3`, [userId, ws.map(w => `${w}:*`).join(op), LIMIT]).catch(() => ({ rows: [] }));
    if (r.rows.length) return r.rows.map(passageOut(q));
    if (ws.length === 1) break;
  }
  const r = await query(
    `SELECT ${PASSAGE_COLS} WHERE c.user_id = $1 AND c.content ILIKE $2 ESCAPE '\\' ORDER BY c.id LIMIT $3`,
    [userId, `%${likeEscape(q)}%`, LIMIT]);
  return r.rows.map(passageOut(q));
}

export async function searchAll({ userId, q }) {
  const like = `%${likeEscape(q)}%`;
  const [materials, notes, concepts, cards, passageList] = await Promise.all([
    query(`${MATERIAL_SELECT} WHERE m.user_id = $1 AND (m.name ILIKE $2 ESCAPE '\\' OR m.summary ILIKE $2 ESCAPE '\\')
            ORDER BY (m.name ILIKE $2 ESCAPE '\\') DESC, m.created_at DESC LIMIT ${LIMIT}`, [userId, like]),
    query(`SELECT n.id, n.title, n.subject_id, s.name AS subject_name, n.updated_at,
                  (SELECT b.text FROM note_blocks b WHERE b.note_id = n.id AND b.text ILIKE $2 ESCAPE '\\' ORDER BY b.order_index LIMIT 1) AS hit,
                  (SELECT b.text FROM note_blocks b WHERE b.note_id = n.id AND b.text <> '' ORDER BY b.order_index LIMIT 1) AS first
             FROM notes n LEFT JOIN subjects s ON s.id = n.subject_id
            WHERE n.user_id = $1 AND (n.title ILIKE $2 ESCAPE '\\'
               OR EXISTS (SELECT 1 FROM note_blocks b WHERE b.note_id = n.id AND b.text ILIKE $2 ESCAPE '\\'))
            ORDER BY (n.title ILIKE $2 ESCAPE '\\') DESC, n.updated_at DESC LIMIT ${LIMIT}`, [userId, like]),
    query(`SELECT c.*, s.name AS subject_name FROM concepts c LEFT JOIN subjects s ON s.id = c.subject_id
            WHERE c.user_id = $1 AND (c.label ILIKE $2 ESCAPE '\\' OR c.description ILIKE $2 ESCAPE '\\')
            ORDER BY (c.label ILIKE $2 ESCAPE '\\') DESC, c.label LIMIT ${LIMIT}`, [userId, like]),
    query(`SELECT f.*, s.name AS subject_name, c.label AS concept_label FROM flashcards f
             LEFT JOIN subjects s ON s.id = f.subject_id LEFT JOIN concepts c ON c.id = f.concept_id
            WHERE f.user_id = $1 AND (f.front ILIKE $2 ESCAPE '\\' OR f.back ILIKE $2 ESCAPE '\\')
            ORDER BY (f.front ILIKE $2 ESCAPE '\\') DESC, f.id DESC LIMIT ${LIMIT}`, [userId, like]),
    passages(userId, q),
  ]);
  return {
    materials: materials.rows.map(materialDto),
    notes: notes.rows.map(n => ({
      id: n.id, title: n.title, subjectId: n.subject_id ?? null, subjectName: n.subject_name ?? null,
      updatedAt: new Date(n.updated_at).toISOString(),
      preview: snippetFor(n.hit || n.first || '', q).slice(0, 200),
    })),
    concepts: concepts.rows.map(conceptOut),
    flashcards: cards.rows.map(r => cardOut(r)),
    passages: passageList,
  };
}
