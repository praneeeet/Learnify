// Keeps a note's RAG chunks in sync with its blocks. Edits are debounced so typing doesn't re-embed every keystroke.
import { query } from '../config/db.js';
import { aiEnabled } from './ai/gemini.js';
import { indexChunks, deleteChunks } from './retrievalService.js';
import { chunkPages } from './chunker.js';

const DEBOUNCE_MS = 5000;
const timers = new Map();

/** Note blocks → Markdown-ish text (headings become chunk headings). */
export function blocksToText(blocks) {
  return blocks.map(b => {
    const t = String(b.text || '').trim();
    if (!t) return '';
    switch (b.type) {
      case 'h1': return `# ${t.replace(/\n+/g, ' ')}`;
      case 'h2': return `## ${t.replace(/\n+/g, ' ')}`;
      case 'bullet': return `- ${t}`;
      case 'todo': return `- [${b.done ? 'x' : ' '}] ${t}`;
      case 'quote': return t.split('\n').map(l => `> ${l}`).join('\n');
      case 'code': return '```\n' + t + '\n```';
      default: return t;
    }
  }).filter(Boolean).join('\n\n');
}

export async function loadNoteText(noteId) {
  const r = await query('SELECT type, text, done FROM note_blocks WHERE note_id = $1 ORDER BY order_index, id', [noteId]);
  return blocksToText(r.rows);
}

/** Re-chunk and re-index a note now. */
export async function reindexNote(noteId) {
  const n = await query('SELECT id, user_id, title FROM notes WHERE id = $1', [noteId]);
  const note = n.rows[0];
  if (!note) return { chunks: 0 };
  const text = await loadNoteText(noteId);
  if (!text.trim()) {
    await deleteChunks({ noteId });
    return { chunks: 0 };
  }
  const chunks = chunkPages([{ page: null, heading: note.title, text }]);
  const { ids } = await indexChunks({ userId: note.user_id, noteId, chunks, embed: aiEnabled() });
  return { chunks: ids.length };
}

/** Schedule a debounced re-index (~5 s after the last edit). */
export function scheduleReindex(noteId, delayMs = DEBOUNCE_MS) {
  clearTimeout(timers.get(noteId));
  const t = setTimeout(() => {
    timers.delete(noteId);
    reindexNote(noteId).catch(err => console.warn(`[notes] reindex of note ${noteId} failed:`, err.message));
  }, delayMs);
  t.unref?.();
  timers.set(noteId, t);
}

export function cancelReindex(noteId) {
  clearTimeout(timers.get(noteId));
  timers.delete(noteId);
}
