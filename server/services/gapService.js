// Learning gaps: detection from evidence, healing, readiness, retention risks, root-cause tracing and remediation plans.
import { query } from '../config/db.js';
import { HttpError } from '../middleware/errors.js';
import { awardXp } from './xpService.js';
import { retrieve } from './retrievalService.js';
import { displayMastery, loadConcepts, assertOwned } from './masteryService.js';
import { questionForConcept, questionOut } from './quizService.js';
import { topicWeights } from './pastPaperService.js';

const SEVERITY = ['medium', 'high', 'critical'];
const STATUS_ORDER = { open: 0, healing: 1, healed: 2 };
const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2 };
export const HEAL_CORRECT = 3;
export const HEAL_DAYS = 2;
const REOPEN_BELOW = 40;

// ---------------------------------------------------------------------------------------------------------------
// Tasks (gap remediation writes rows into the shared tasks table)
// ---------------------------------------------------------------------------------------------------------------

const pad = n => String(n).padStart(2, '0');
/** Server-local calendar date as YYYY-MM-DD (same convention as the planner). */
export const localIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const TASK_SQL = `SELECT t.*, s.name AS subject_name, c.label AS concept_label FROM tasks t
  LEFT JOIN subjects s ON s.id = t.subject_id LEFT JOIN concepts c ON c.id = t.concept_id`;

export function taskOut(row) {
  return {
    id: row.id, title: row.title, minutes: row.minutes, status: row.status, priority: row.priority, kind: row.kind,
    source: row.source, subjectId: row.subject_id, subjectName: row.subject_name ?? null, conceptId: row.concept_id,
    conceptLabel: row.concept_label ?? null, examId: row.exam_id, materialId: row.material_id, dueDate: row.due_date,
    scheduledDate: row.scheduled_date, completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

/** Create a task unless an unfinished one with the same title already exists for the concept. */
async function ensureTask(userId, t) {
  const dup = await query(
    `${TASK_SQL} WHERE t.user_id = $1 AND t.source = $2 AND t.title = $3 AND t.status <> 'done'
       AND t.concept_id IS NOT DISTINCT FROM $4 LIMIT 1`, [userId, t.source, t.title, t.conceptId ?? null]);
  if (dup.rowCount) return taskOut(dup.rows[0]);
  const r = await query(
    `INSERT INTO tasks (user_id, subject_id, concept_id, material_id, title, minutes, priority, kind, source, scheduled_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [userId, t.subjectId ?? null, t.conceptId ?? null, t.materialId ?? null, t.title.slice(0, 255), t.minutes ?? 25,
      t.priority ?? 2, t.kind, t.source, t.date ?? localIso()]);
  return taskOut((await query(`${TASK_SQL} WHERE t.id = $1`, [r.rows[0].id])).rows[0]);
}

// ---------------------------------------------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------------------------------------------

async function graph(userId) {
  const concepts = await loadConcepts(userId);
  const byId = new Map(concepts.map(c => [c.id, { row: c, m: displayMastery(c), ev: c.evidence_count }]));
  const edges = (await query('SELECT id, prereq_id, concept_id FROM concept_prerequisites WHERE user_id = $1', [userId])).rows;
  const prereqsOf = new Map();
  const dependentsOf = new Map();
  for (const e of edges) {
    if (!byId.has(e.prereq_id) || !byId.has(e.concept_id)) continue;
    if (!prereqsOf.has(e.concept_id)) prereqsOf.set(e.concept_id, []);
    prereqsOf.get(e.concept_id).push(e.prereq_id);
    if (!dependentsOf.has(e.prereq_id)) dependentsOf.set(e.prereq_id, []);
    dependentsOf.get(e.prereq_id).push(e.concept_id);
  }
  return { byId, prereqsOf, dependentsOf };
}

/**
 * Detection rules: a concept is a gap when it has ≥ 2 pieces of evidence and mastery < 60, or when it is a
 * prerequisite of ≥ 2 weak concepts (tested, mastery < 60) while not mastered itself. Severity grows with low
 * mastery and with the number of concepts that depend on it.
 */
export function detect({ byId, dependentsOf }) {
  const found = new Map();
  for (const [id, c] of byId) {
    const deps = (dependentsOf.get(id) || []).map(d => byId.get(d));
    const weakDeps = deps.filter(d => d.ev >= 1 && d.m < 60);
    const byEvidence = c.ev >= 2 && c.m < 60;
    const asPrereq = weakDeps.length >= 2 && !(c.ev >= 1 && c.m >= 80);
    if (!byEvidence && !asPrereq) continue;
    let rank = byEvidence ? (c.m < 30 ? 2 : c.m < 45 ? 1 : 0) : 0;
    if (weakDeps.length >= 2) rank += 1;
    if (deps.length >= 4) rank += 1;
    const reasons = [];
    if (byEvidence) reasons.push(`Mastery ${Math.round(c.m)}% after ${c.ev} answers and reviews`);
    if (weakDeps.length >= 2) {
      const names = weakDeps.slice(0, 3).map(d => d.row.label).join(', ');
      reasons.push(`Prerequisite of ${weakDeps.length} weak topics (${names}${weakDeps.length > 3 ? ', …' : ''})${c.ev === 0 ? ' and not tested yet' : ''}`);
    }
    found.set(id, { severity: SEVERITY[Math.min(2, rank)], reason: reasons.join('. '), mastery: c.m });
  }
  return found;
}

/** Re-detect gaps from evidence and upsert them. Healed gaps stay healed unless mastery fell below 40 again. */
export async function scan(userId) {
  const g = await graph(userId);
  const found = detect(g);
  const existing = new Map((await query('SELECT * FROM learning_gaps WHERE user_id = $1', [userId])).rows.map(r => [r.concept_id, r]));
  for (const [conceptId, d] of found) {
    const ex = existing.get(conceptId);
    if (!ex) {
      await query(
        `INSERT INTO learning_gaps (user_id, concept_id, severity, reason) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, concept_id) DO NOTHING`, [userId, conceptId, d.severity, d.reason]);
    } else if (ex.status === 'healed') {
      if (d.mastery < REOPEN_BELOW) {
        await query(
          `UPDATE learning_gaps SET status = 'open', severity = $2, reason = $3, correct_streak = 0, heal_sessions = '{}',
                  healed_at = NULL, detected_at = NOW() WHERE id = $1`, [ex.id, d.severity, d.reason]);
      }
    } else if (ex.severity !== d.severity || ex.reason !== d.reason) {
      await query('UPDATE learning_gaps SET severity = $2, reason = $3 WHERE id = $1', [ex.id, d.severity, d.reason]);
    }
  }
  return listGaps(userId, g);
}

export async function listGaps(userId, g = null) {
  g = g || await graph(userId);
  const r = await query('SELECT * FROM learning_gaps WHERE user_id = $1', [userId]);
  const gaps = r.rows.map(row => gapOut(row, g)).filter(Boolean);
  gaps.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
    || SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.mastery - b.mastery || a.id - b.id);
  return gaps;
}

const ref = (byId, id) => {
  const c = byId.get(id);
  return c ? { id, label: c.row.label, mastery: Math.round(c.m) } : null;
};

function gapOut(row, { byId, prereqsOf }) {
  const c = byId.get(row.concept_id);
  if (!c) return null;
  return {
    id: row.id,
    conceptId: row.concept_id,
    concept: c.row.label,
    subjectId: c.row.subject_id,
    subject: c.row.subject_name ?? null,
    severity: row.severity,
    reason: row.reason,
    status: row.status,
    mastery: Math.round(c.m),
    correctStreak: row.correct_streak,
    healDays: new Set(row.heal_sessions || []).size,
    rootConcept: row.root_concept_id ? ref(byId, row.root_concept_id) : null,
    prerequisites: (prereqsOf.get(row.concept_id) || []).map(id => ref(byId, id)).filter(Boolean)
      .sort((a, b) => a.mastery - b.mastery),
    detectedAt: new Date(row.detected_at).toISOString(),
    healedAt: row.healed_at ? new Date(row.healed_at).toISOString() : null,
  };
}

export async function getGap(userId, gapId) {
  const row = await assertOwned('learning_gaps', gapId, userId);
  const g = await graph(userId);
  return { row, gap: gapOut(row, g), g };
}

// ---------------------------------------------------------------------------------------------------------------
// Healing (called from quiz attempts with context 'heal')
// ---------------------------------------------------------------------------------------------------------------

const gapBrief = row => ({ id: row.id, status: row.status, correctStreak: row.correct_streak, healDays: new Set(row.heal_sessions || []).size });

/**
 * Update the gap of a concept after a quiz answer. Only 'heal' answers change it: correct ones extend the streak and
 * record today; a wrong one resets streak and days. Healed after 3 correct in a row spread over ≥ 2 days.
 * @returns {Promise<{gap:object|null, xp:object|null}>}
 */
export async function applyAnswer(userId, conceptId, isCorrect, context, db = { query }) {
  if (!conceptId) return { gap: null, xp: null };
  const r = await db.query('SELECT * FROM learning_gaps WHERE user_id = $1 AND concept_id = $2 FOR UPDATE', [userId, conceptId]);
  const g = r.rows[0];
  if (!g) return { gap: null, xp: null };
  if (context !== 'heal' || g.status === 'healed') return { gap: gapBrief(g), xp: null };
  if (!isCorrect) {
    const u = await db.query(`UPDATE learning_gaps SET correct_streak = 0, heal_sessions = '{}' WHERE id = $1 RETURNING *`, [g.id]);
    return { gap: gapBrief(u.rows[0]), xp: null };
  }
  let u = (await db.query(
    `UPDATE learning_gaps SET correct_streak = correct_streak + 1, status = 'healing',
            heal_sessions = CASE WHEN CURRENT_DATE = ANY(heal_sessions) THEN heal_sessions ELSE array_append(heal_sessions, CURRENT_DATE) END
      WHERE id = $1 RETURNING *`, [g.id])).rows[0];
  let xp = null;
  if (u.correct_streak >= HEAL_CORRECT && new Set(u.heal_sessions).size >= HEAL_DAYS) {
    u = (await db.query(`UPDATE learning_gaps SET status = 'healed', healed_at = NOW() WHERE id = $1 RETURNING *`, [g.id])).rows[0];
    xp = await awardXp(userId, 'gap_healed', g.id, db);
  }
  return { gap: gapBrief(u), xp };
}

// ---------------------------------------------------------------------------------------------------------------
// Readiness, misconceptions and retention risks for GET /gaps
// ---------------------------------------------------------------------------------------------------------------

export async function readiness(userId, gaps) {
  const exam = (await query(
    `SELECT e.id, COALESCE(array_agg(es.subject_id) FILTER (WHERE es.subject_id IS NOT NULL), '{}') AS subject_ids
       FROM exams e LEFT JOIN exam_subjects es ON es.exam_id = e.id
      WHERE e.user_id = $1 AND e.exam_date >= CURRENT_DATE GROUP BY e.id ORDER BY min(e.exam_date) LIMIT 1`, [userId])).rows[0];
  const { byId, prereqsOf } = await graph(userId);
  let relevant = [...byId.entries()];
  if (exam?.subject_ids?.length) relevant = relevant.filter(([, c]) => exam.subject_ids.includes(c.row.subject_id));

  const weights = new Map();
  if (relevant.length) {
    const tw = await topicWeights(userId, { examId: exam?.id });
    for (const t of tw.topics) weights.set(t.conceptId, t.share);
  }
  const openGapConcepts = new Set(gaps.filter(g => g.status !== 'healed').map(g => g.conceptId));
  const n = relevant.length;
  let sumW = 0;
  let sum = 0;
  let blocked = 0;
  let covered = 0;
  for (const [id, c] of relevant) {
    const isBlocked = (prereqsOf.get(id) || []).some(p => openGapConcepts.has(p));
    if (isBlocked) blocked++;
    if (c.ev > 0) covered++;
    // Past-paper marks share raises a topic's weight; topics never examined still count with weight 1.
    const w = 1 + (weights.get(id) || 0) * n;
    sumW += w;
    sum += w * c.m * (isBlocked ? 0.5 : 1);
  }

  const acc = (await query(
    `SELECT count(*)::int AS n, count(*) FILTER (WHERE is_correct)::int AS correct FROM quiz_attempts
      WHERE user_id = $1 AND created_at > NOW() - INTERVAL '30 days'`, [userId])).rows[0];
  const cal = (await query(
    `SELECT count(*) FILTER (WHERE confidence = 3 AND is_correct)::int AS sure_correct,
            count(*) FILTER (WHERE confidence = 3 AND NOT is_correct)::int AS sure_wrong,
            count(*) FILTER (WHERE confidence IN (1,2) AND is_correct)::int AS unsure_correct,
            count(*) FILTER (WHERE confidence IN (1,2) AND NOT is_correct)::int AS unsure_wrong
       FROM quiz_attempts WHERE user_id = $1 AND created_at > NOW() - INTERVAL '90 days'`, [userId])).rows[0];
  return {
    overall: n ? Math.round(sum / sumW) : 0,
    blockedTopics: blocked,
    quizAccuracy: acc.n ? Math.round((100 * acc.correct) / acc.n) : null,
    coverage: n ? Math.round((100 * covered) / n) : 0,
    calibration: { sureCorrect: cal.sure_correct, sureWrong: cal.sure_wrong, unsureCorrect: cal.unsure_correct, unsureWrong: cal.unsure_wrong },
    examId: exam?.id ?? null,
    conceptCount: n,
  };
}

/** Concepts whose reviewed flashcards are due while their mastery is decaying. */
export async function retentionRisks(userId) {
  const r = await query(
    `SELECT c.id, c.label, c.mastery, c.mastery_updated_at, c.evidence_count, s.name AS subject_name,
            count(*)::int AS due_cards,
            max(EXTRACT(EPOCH FROM (NOW() - f.due_at)) / 86400.0) AS overdue_days
       FROM flashcards f JOIN concepts c ON c.id = f.concept_id LEFT JOIN subjects s ON s.id = c.subject_id
      WHERE f.user_id = $1 AND f.last_reviewed_at IS NOT NULL AND f.due_at <= NOW()
      GROUP BY c.id, s.name`, [userId]);
  const rank = { high: 0, medium: 1, low: 2 };
  return r.rows.map(row => {
    const now = displayMastery(row);
    const decay = Number(row.mastery) - now;
    const overdue = Math.floor(Number(row.overdue_days) || 0);
    const risk = overdue >= 7 || (now < 40 && row.due_cards >= 3) ? 'high'
      : overdue >= 2 || decay >= 10 || row.due_cards >= 5 ? 'medium' : 'low';
    return { conceptId: row.id, concept: row.label, subject: row.subject_name ?? null, dueCards: row.due_cards,
      overdueDays: overdue, mastery: Math.round(now), decay: Math.round(decay), risk };
  }).sort((a, b) => rank[a.risk] - rank[b.risk] || b.overdueDays - a.overdueDays || b.dueCards - a.dueCards).slice(0, 12);
}

// ---------------------------------------------------------------------------------------------------------------
// Root-cause tracing (stateless: the client sends back what has been tested so far)
// ---------------------------------------------------------------------------------------------------------------

const MAX_DEPTH = 8;

/**
 * Walk prerequisites weakest-first. Untested prerequisite → ask about it. Failed → descend into it.
 * All passed (or none) → the current concept is the root cause.
 */
export function walk({ byId, prereqsOf }, startId, tested) {
  const results = new Map();
  for (const t of tested || []) results.set(Number(t.conceptId), Boolean(t.correct));
  const step = (id, result) => ({ conceptId: id, label: byId.get(id).row.label, mastery: Math.round(byId.get(id).m), result });
  const path = [step(startId, 'fail')];
  const visited = new Set([startId]);
  let current = startId;
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const prereqs = (prereqsOf.get(current) || []).filter(p => !visited.has(p))
      .sort((a, b) => byId.get(a).m - byId.get(b).m || a - b);
    let next = null;
    for (const p of prereqs) {
      visited.add(p);
      if (!results.has(p)) {
        path.push(step(p, 'pending'));
        return { done: false, path, pendingId: p, rootId: null };
      }
      const ok = results.get(p);
      path.push(step(p, ok ? 'pass' : 'fail'));
      if (!ok) { next = p; break; }
    }
    if (!next) break;
    current = next;
  }
  return { done: true, path, pendingId: null, rootId: current };
}

export async function trace(userId, gapId, tested = []) {
  const { row, g } = await getGap(userId, gapId);
  if (!g.byId.has(row.concept_id)) throw new HttpError(404, 'Gap not found');
  const w = walk(g, row.concept_id, tested);
  if (!w.done) {
    const label = g.byId.get(w.pendingId).row.label;
    const q = await questionForConcept(userId, w.pendingId, { origin: 'diagnostic' });
    if (!q) {
      throw new HttpError(409,
        `There is no question about "${label}" yet and AI generation is not available. Add a quiz question for it (or enable AI) to continue the trace.`,
        { code: 'no_question' });
    }
    return { done: false, path: w.path, question: questionOut(q), root: null, task: null };
  }
  const root = g.byId.get(w.rootId).row;
  await query('UPDATE learning_gaps SET root_concept_id = $2 WHERE id = $1 AND user_id = $3', [row.id, root.id, userId]);
  const task = await ensureTask(userId, {
    title: `Fix root cause: ${root.label}`, kind: 'gap', source: 'gap', conceptId: root.id, subjectId: root.subject_id,
    minutes: 30, priority: 1,
  });
  const xp = await awardXp(userId, 'gap_traced', row.id);
  return { done: true, path: w.path, question: null, root: { conceptId: root.id, label: root.label }, task, xp };
}

export async function healQuestion(userId, gapId) {
  const { row, g } = await getGap(userId, gapId);
  const label = g.byId.get(row.concept_id)?.row.label || 'this topic';
  const q = await questionForConcept(userId, row.concept_id, { unseenOnly: true, origin: 'generated' });
  if (!q) {
    throw new HttpError(409, `There are no practice questions about "${label}" yet and AI generation is not available.`, { code: 'no_question' });
  }
  return q;
}

// ---------------------------------------------------------------------------------------------------------------
// Remediation plan
// ---------------------------------------------------------------------------------------------------------------

/** Next `count` study days from today (server-local dates, like the planner), skipping the user's busy weekdays. */
async function studyDays(userId, count) {
  const r = (await query('SELECT busy_weekdays FROM users WHERE id = $1', [userId])).rows[0];
  const busy = new Set(r?.busy_weekdays || []);
  const out = [];
  const d = new Date();
  for (let i = 0; out.length < count && i < 21; i++, d.setDate(d.getDate() + 1)) {
    if (busy.size >= 7 || !busy.has(d.getDay())) out.push(localIso(d));
  }
  return out;
}

export async function plan(userId, gapId) {
  const { row, g } = await getGap(userId, gapId);
  const targetId = row.root_concept_id && g.byId.has(row.root_concept_id) ? row.root_concept_id : row.concept_id;
  const c = g.byId.get(targetId).row;
  const priority = row.severity === 'medium' ? 2 : 1;

  let passage = (await query(
    `SELECT ch.material_id, ch.page, m.name FROM chunk_concepts cc JOIN chunks ch ON ch.id = cc.chunk_id
       JOIN materials m ON m.id = ch.material_id
      WHERE cc.concept_id = $1 AND ch.user_id = $2 ORDER BY ch.material_id, ch.chunk_index LIMIT 1`, [targetId, userId])).rows[0];
  if (!passage) {
    const hit = (await retrieve({ userId, query: `${c.label} ${c.description || ''}`.trim(), k: 3 })).find(h => h.materialId);
    if (hit) passage = { material_id: hit.materialId, page: hit.page, name: hit.materialName };
  }
  const cards = (await query('SELECT count(*)::int AS n FROM flashcards WHERE user_id = $1 AND concept_id = $2', [userId, targetId])).rows[0].n;

  const steps = [];
  steps.push(passage
    ? { title: `Read: ${passage.name}${passage.page ? ` p.${passage.page}` : ''} (${c.label})`, kind: 'reading', minutes: 20, materialId: passage.material_id }
    : { title: `Re-learn ${c.label} and summarise it in your own words`, kind: 'reading', minutes: 20 });
  if (cards) steps.push({ title: `Review flashcards: ${c.label}`, kind: 'review', minutes: Math.max(10, Math.ceil(cards * 0.5)) });
  steps.push({ title: `Practise: ${c.label} (heal quiz)`, kind: 'practice', minutes: 20 });

  const days = await studyDays(userId, steps.length);
  const tasks = [];
  for (let i = 0; i < steps.length; i++) {
    tasks.push(await ensureTask(userId, {
      ...steps[i], source: 'gap', conceptId: targetId, subjectId: c.subject_id, priority, date: days[i] || days[days.length - 1],
    }));
  }
  return tasks;
}
