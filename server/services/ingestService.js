// Background ingestion: a DB-backed queue over materials.ingest_status.
// pending → processing → ready | failed. One material at a time; the worker never throws.
import { query } from '../config/db.js';
import { config } from '../config/env.js';
import { resolveStoredPath } from '../middleware/upload.js';
import { indexChunks } from './retrievalService.js';
import { awardXp } from './xpService.js';
import { aiEnabled } from './ai/gemini.js';
import { extractFile, extractWebPage, extractYouTube, capPages, isYouTubeUrl, ExtractError } from './extractors.js';
import { chunkPages } from './chunker.js';
import { generateCurriculum, fallbackSummary } from './curriculumService.js';

const POLL_MS = 3000;
const STALE_MINUTES = 10;

// ---------------------------------------------------------------------------
// Material DTO (shared by controllers and search)
// ---------------------------------------------------------------------------
export const MATERIAL_SELECT = `SELECT m.*, s.name AS subject_name,
    (SELECT count(DISTINCT cc.concept_id)::int FROM chunks c JOIN chunk_concepts cc ON cc.chunk_id = c.id
      WHERE c.material_id = m.id) AS concept_count
  FROM materials m LEFT JOIN subjects s ON s.id = m.subject_id`;

export function materialDto(r) {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    kind: r.kind,
    subjectId: r.subject_id ?? null,
    subjectName: r.subject_name ?? null,
    sourceUrl: r.source_url ?? null,
    pageCount: r.page_count ?? null,
    summary: r.summary ?? null,
    ingestStatus: r.ingest_status,
    ingestProgress: r.ingest_progress,
    ingestError: r.ingest_error ?? null,
    chunkCount: r.chunk_count,
    conceptCount: r.concept_count ?? 0,
    hasFile: Boolean(r.file_path),
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
  };
}

export async function loadMaterial(userId, id) {
  const r = await query(`${MATERIAL_SELECT} WHERE m.id = $1 AND m.user_id = $2`, [id, userId]);
  return r.rows[0] || null;
}

// ---------------------------------------------------------------------------
// Processing
// ---------------------------------------------------------------------------
const setProgress = (id, pct) =>
  query(`UPDATE materials SET ingest_progress = GREATEST(ingest_progress, $2) WHERE id = $1`, [id, Math.round(pct)]).catch(() => {});

/** Readable failure message for the material card. */
function failureMessage(err) {
  if (err instanceof ExtractError || err?.userFacing) return err.message;
  if (err?.code === 'ai_unavailable') return 'This material needs AI to be processed, but AI is not configured.';
  if (err?.code === 'ai_quota') return err.message;
  if (err?.status === 429) return 'The AI service is busy right now. Use "Re-process" to try again in a minute.';
  if (err?.status >= 500 && err?.code?.startsWith?.('ai_')) return `${err.message} Use "Re-process" to try again.`;
  return `Processing failed: ${err?.message || 'unknown error'}`;
}

async function extract(m) {
  if (m.type === 'VIDEO' || (m.type === 'LINK' && isYouTubeUrl(m.source_url))) return extractYouTube(m.source_url, { userId: m.user_id });
  if (m.type === 'LINK') return extractWebPage(m.source_url, { userId: m.user_id });
  const abs = resolveStoredPath(m.file_path);
  if (!abs) throw new ExtractError('The uploaded file is missing on the server. Upload it again.');
  return extractFile(abs, { type: m.type, name: m.name, userId: m.user_id });
}

/** On re-ingest, drop generated study items nobody has used yet (they would otherwise be duplicated). */
async function clearUnusedItems(m) {
  await query(
    `DELETE FROM flashcards WHERE user_id = $1 AND material_id = $2 AND repetitions = 0 AND last_reviewed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM review_logs rl WHERE rl.flashcard_id = flashcards.id)`, [m.user_id, m.id]);
  await query(
    `DELETE FROM quiz_questions q WHERE q.user_id = $1 AND q.material_id = $2 AND q.origin = 'material'
        AND NOT EXISTS (SELECT 1 FROM quiz_attempts a WHERE a.question_id = q.id)`, [m.user_id, m.id]);
}

/**
 * Process one material end to end. Never throws; returns the final status.
 * @returns {Promise<{status:'ready'|'failed'|'missing', error?:string}>}
 */
export async function processMaterial(id) {
  const r = await query('SELECT * FROM materials WHERE id = $1', [id]);
  const m = r.rows[0];
  if (!m) return { status: 'missing' };
  try {
    await query(
      `UPDATE materials SET ingest_status = 'processing', ingest_progress = 5, ingest_error = NULL, ingest_started_at = NOW()
        WHERE id = $1`, [id]);

    // 1) Extract
    const extracted = await extract(m);
    const pages = capPages((extracted.pages || []).filter(p => p && typeof p.text === 'string'));
    if (!pages.some(p => p.text.trim())) throw new ExtractError('No readable text was found in this material.');
    const pageCount = extracted.pageCount || pages.length;
    // Links get their real title unless the user named them
    const newName = extracted.title && m.source_url && m.name === m.source_url ? extracted.title.slice(0, 255) : m.name;
    await query('UPDATE materials SET page_count = $2, name = $3 WHERE id = $1', [id, pageCount, newName]);
    m.name = newName;
    await setProgress(id, 30);

    // 2) Chunk + index (embeddings when AI is available; keyword search works either way)
    const chunks = chunkPages(pages);
    if (!chunks.length) throw new ExtractError('No readable text was found in this material.');
    await setProgress(id, 40);
    const { ids } = await indexChunks({
      userId: m.user_id, materialId: id, chunks, embed: aiEnabled(),
      onProgress: (done, total) => setProgress(id, 40 + (20 * done) / total),
    });
    await query('UPDATE materials SET chunk_count = $2 WHERE id = $1', [id, ids.length]);
    await setProgress(id, 60);
    const stored = chunks.map((c, i) => ({ ...c, id: ids[i] }));

    // 3) Study structure
    let summary = fallbackSummary(stored.map(c => c.content).join('\n\n'));
    let warning = null;
    if (m.kind === 'past_paper') {
      try {
        const mod = await import('./pastPaperService.js');
        const out = await mod.processPastPaper(id);
        if (out?.status === 'failed') warning = `Past paper analysis failed: ${out.error || 'unknown error'}`;
      } catch (err) {
        console.warn(`[ingest] past paper processing failed for material ${id}:`, err.message);
        warning = `Past paper analysis failed: ${err.message}`;
      }
    } else {
      await clearUnusedItems(m);
      try {
        const cur = await generateCurriculum({ material: m, chunks: stored, onProgress: pct => setProgress(id, pct) });
        summary = cur.summary || summary;
      } catch (err) {
        // Non-essential: the material stays searchable and readable without generated items
        console.warn(`[ingest] study item generation failed for material ${id}:`, err.message);
        warning = `Study items could not be generated (${err.message}). Use "Re-process" to try again.`;
      }
    }

    await query(
      `UPDATE materials SET ingest_status = 'ready', ingest_progress = 100, ingest_error = $2, summary = $3, ingested_at = NOW()
        WHERE id = $1`, [id, warning, summary]);
    await awardXp(m.user_id, 'material_ready', id).catch(err => console.warn('[ingest] xp failed:', err.message));
    return { status: 'ready' };
  } catch (err) {
    const message = failureMessage(err);
    if (!(err instanceof ExtractError) && !config.isTest) console.warn(`[ingest] material ${id} failed:`, err?.message);
    await query(`UPDATE materials SET ingest_status = 'failed', ingest_error = $2 WHERE id = $1`, [id, message.slice(0, 1000)]).catch(() => {});
    return { status: 'failed', error: message };
  }
}

// ---------------------------------------------------------------------------
// Worker
// ---------------------------------------------------------------------------
async function claimNext() {
  const r = await query(
    `UPDATE materials SET ingest_status = 'processing', ingest_started_at = NOW()
      WHERE id = (SELECT id FROM materials WHERE ingest_status = 'pending' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id`);
  return r.rows[0]?.id || null;
}

let timer = null;
let running = false;

/** Start polling for pending materials (idempotent). Returns a stop function. */
export function startIngestWorker({ intervalMs = POLL_MS } = {}) {
  if (timer) return () => stopIngestWorker();
  query(
    `UPDATE materials SET ingest_status = 'pending'
      WHERE ingest_status = 'processing' AND (ingest_started_at IS NULL OR ingest_started_at < NOW() - make_interval(mins => $1))`,
    [STALE_MINUTES])
    .then(r => { if (r.rowCount) console.log(`[ingest] re-queued ${r.rowCount} stale material(s)`); })
    .catch(err => console.warn('[ingest] could not re-queue stale materials:', err.message));

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let id = await claimNext(); id; id = await claimNext()) {
        const res = await processMaterial(id);
        if (!config.isTest) console.log(`[ingest] material ${id}: ${res.status}${res.error ? ` (${res.error})` : ''}`);
      }
    } catch (err) {
      console.warn('[ingest] worker error:', err.message);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, intervalMs);
  timer.unref?.();
  setTimeout(tick, 500).unref?.();
  console.log('[ingest] worker started');
  return () => stopIngestWorker();
}

export function stopIngestWorker() {
  if (timer) clearInterval(timer);
  timer = null;
}
