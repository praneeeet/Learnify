// Deterministic study planner: topic weighting (marks per hour), plan generation and rebalancing.
// No AI involved — everything is computed from the user's own data.
import { query, withTransaction } from '../config/db.js';
import { effectiveMastery, studyGain } from './learningMath.js';
import { awardXp } from './xpService.js';
import { notFound, badRequest } from '../middleware/errors.js';
import { EXAM_SELECT, addDays, dateRange, diffDays, parseDate, todayIso, weekday } from './taskDto.js';

export const NO_EXAM_HORIZON_DAYS = 14;
export const MAX_HORIZON_DAYS = 180;
export const REBALANCE_HORIZON_DAYS = 60;
const MINUTES_PER_CARD = 0.5;
const MIN_REVIEW_MINUTES = 10;
const MIN_BLOCK_MINUTES = 20;
const MAX_TOPIC_SESSIONS = 3;
const MASTERED = 80;
const READ_MINUTES_PER_PAGE = 3;
const PAGES_PER_READING_BLOCK = 15;
const MAX_READING_BLOCKS = 3;
const PAGE_READ_SECONDS = 20; // a page counts as read after 20 s (same rule as the reader's "skipped pages")
const REVISION_DAYS = 3;
const MOCK_MINUTES = 60;
const SEVERITY_RANK = { critical: 0, high: 1, medium: 2 };
const GAP_MINUTES = { critical: 40, high: 30, medium: 25 };
const ROOT_FIX_MINUTES = 40;
const GAP_FIT = { shrinkable: true, minMinutes: 25 };

const round1 = x => Math.round(x * 10) / 10;
/** Run query thunks one after another (a transaction client must not run queries concurrently). */
const inOrder = async thunks => {
  const out = [];
  for (const f of thunks) out.push(await f());
  return out;
};
const floor5 = x => Math.floor(x / 5) * 5;
const ceil5 = x => Math.ceil(x / 5) * 5;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const fmtMarks = x => (Number.isInteger(x) ? String(x) : String(round1(x)));
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const listJoin = xs => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const trimTitle = s => (s.length > 255 ? `${s.slice(0, 252)}...` : s);

// ---------------------------------------------------------------------------
// Settings, exams
// ---------------------------------------------------------------------------
export async function loadSettings(userId, db = { query }) {
  const r = await db.query('SELECT daily_hours, busy_weekdays FROM users WHERE id = $1', [userId]);
  if (!r.rowCount) throw notFound('User');
  return { dailyHours: Number(r.rows[0].daily_hours), busyWeekdays: (r.rows[0].busy_weekdays || []).map(Number) };
}

export const isBusyDay = (settings, iso) => settings.busyWeekdays.includes(weekday(iso));
export const dayCapacity = (settings, iso) => (isBusyDay(settings, iso) ? 0 : Math.round(settings.dailyHours * 60));

/** The given exam (404 if it isn't the user's) or the user's next exam on/after `onOrAfter`. */
export async function resolveExam(userId, examId, onOrAfter, db = { query }) {
  if (examId != null) {
    const r = await db.query(`${EXAM_SELECT} WHERE e.id = $1 AND e.user_id = $2`, [examId, userId]);
    if (!r.rowCount) throw notFound('Exam');
    return r.rows[0];
  }
  const r = await db.query(`${EXAM_SELECT} WHERE e.user_id = $1 AND e.exam_date >= $2 ORDER BY e.exam_date, e.id LIMIT 1`, [userId, onOrAfter]);
  return r.rows[0] || null;
}

const subjectFilterOf = exam => (exam && exam.subject_ids?.length ? exam.subject_ids.map(Number) : null);

// ---------------------------------------------------------------------------
// Topics: exam-relevant concepts with past-paper weights
// ---------------------------------------------------------------------------
/** Minutes for one focused study block on a concept at mastery m (20–60, weaker → longer). */
export const estimateMinutes = m => clamp(ceil5(20 + 40 * (1 - m / 100)), MIN_BLOCK_MINUTES, 60);

/**
 * Concepts relevant to the exam (its subjects; all concepts when there is no exam or it has no subjects), each with
 * effective mastery and examWeight. examWeight = the concept's share of past-paper marks among relevant concepts
 * (a question's marks are split equally between the concepts it maps to); equal weights when there are no marks.
 */
export async function loadTopics(userId, exam, at = new Date(), db = { query }) {
  const subjects = subjectFilterOf(exam);
  // Sequential on purpose: db may be a single transaction client
  const cRes = await db.query(
    `SELECT c.id, c.label, c.subject_id, s.name AS subject_name, c.mastery, c.mastery_updated_at, c.evidence_count
       FROM concepts c LEFT JOIN subjects s ON s.id = c.subject_id
      WHERE c.user_id = $1 AND ($2::int[] IS NULL OR c.subject_id = ANY($2::int[]))
      ORDER BY c.id`,
    [userId, subjects]
  );
  const qRes = await db.query(
    `SELECT qc.concept_id, pq.id AS question_id, pq.paper_id, pq.marks,
            (SELECT count(*) FROM question_concepts q2 WHERE q2.paper_question_id = pq.id)::int AS n
       FROM paper_questions pq JOIN question_concepts qc ON qc.paper_question_id = pq.id
      WHERE pq.user_id = $1`,
    [userId]
  );
  const marks = new Map();
  for (const q of qRes.rows) {
    const e = marks.get(q.concept_id) || { marks: 0, split: 0, questions: 0, papers: new Set() };
    e.marks += q.marks;
    e.split += q.marks / Math.max(1, q.n);
    e.questions += 1;
    e.papers.add(q.paper_id);
    marks.set(q.concept_id, e);
  }
  const topics = cRes.rows.map(c => {
    const m = marks.get(c.id);
    return {
      conceptId: c.id,
      label: c.label,
      subjectId: c.subject_id,
      subjectName: c.subject_name ?? null,
      storedMastery: Number(c.mastery) || 0,
      updatedAt: c.mastery_updated_at,
      evidenceCount: c.evidence_count,
      mastery: effectiveMastery(Number(c.mastery) || 0, c.mastery_updated_at, at),
      marks: m ? m.marks : 0,
      splitMarks: m ? m.split : 0,
      questions: m ? m.questions : 0,
      papers: m ? m.papers.size : 0,
      weight: 0,
    };
  });
  const total = topics.reduce((s, t) => s + t.splitMarks, 0);
  for (const t of topics) t.weight = total > 0 ? t.splitMarks / total : 1 / topics.length;
  return { topics, hasPaperData: total > 0 };
}

/** Exam marks (as % of the paper) still to be won per hour of study. */
export const marksPerHourOf = (weight, m, minutes) => (weight * 100 * (1 - m / 100)) / (minutes / 60);

function reasonFor(t, { hasPaperData, count, minutes, expectedGain }) {
  const m = Math.round(t.mastery);
  let weightPart;
  if (t.marks > 0) weightPart = `Worth ${fmtMarks(t.marks)} marks across ${plural(t.papers, 'past paper')} (${Math.round(t.weight * 100)}% of the marks)`;
  else if (hasPaperData) weightPart = 'Not seen in your past papers yet';
  else weightPart = `No past-paper data yet, so all ${plural(count, 'topic')} count equally`;
  if (t.evidenceCount > 0 && t.mastery >= MASTERED) return `${weightPart}; already strong at ${m}%, so flashcard reviews will keep it fresh.`;
  const masteryPart = t.evidenceCount > 0 ? `your mastery is ${m}%` : 'you have not practised it yet';
  return `${weightPart}; ${masteryPart}. ${minutes} min could add about ${Math.round(expectedGain)} mastery points.`;
}

/** Adds minutes, expectedGain (mastery points), marksPerHour and reason; sorted best first. */
export function rankTopics({ topics, hasPaperData }) {
  return topics
    .map(t => {
      const minutes = estimateMinutes(t.mastery);
      const expectedGain = studyGain(t.mastery, minutes);
      return {
        ...t, minutes, expectedGain,
        marksPerHour: marksPerHourOf(t.weight, t.mastery, minutes),
        reason: reasonFor(t, { hasPaperData, count: topics.length, minutes, expectedGain }),
      };
    })
    .sort((a, b) => b.marksPerHour - a.marksPerHour || a.mastery - b.mastery || a.label.localeCompare(b.label));
}

export async function getPriorities(userId, examId = null) {
  const exam = await resolveExam(userId, examId, todayIso());
  const ranked = rankTopics(await loadTopics(userId, exam));
  return {
    examId: exam?.id ?? null,
    topics: ranked.map(t => ({
      conceptId: t.conceptId,
      label: t.label,
      subjectId: t.subjectId ?? null,
      subjectName: t.subjectName,
      mastery: Math.round(t.mastery),
      examWeight: Math.round(t.weight * 1000) / 1000,
      expectedGain: round1(t.expectedGain),
      minutes: t.minutes,
      marksPerHour: round1(t.marksPerHour),
      reason: t.reason,
    })),
  };
}

// ---------------------------------------------------------------------------
// Plan generation
// ---------------------------------------------------------------------------
async function lockUser(client, userId) {
  await client.query('SELECT pg_advisory_xact_lock(4242, $1)', [userId]);
}

/** Days of the plan with their remaining free minutes. */
class Calendar {
  constructor(dates, settings, usedByDate) {
    this.days = dates.map(date => ({
      date,
      isBusy: isBusyDay(settings, date),
      free: Math.max(0, dayCapacity(settings, date) - (usedByDate.get(date) || 0)),
    }));
    this.items = [];
  }
  indexOf(date) { return this.days.findIndex(d => d.date === date); }
  put(idx, item) {
    const day = this.days[idx];
    day.free -= item.minutes;
    item.scheduledDate = day.date;
    this.items.push(item);
    return item;
  }
  /** Earliest day at/after fromIdx with room for `minutes`; otherwise (if shrinkable) the earliest with ≥ minMinutes, shrunk. */
  fit(item, fromIdx = 0, { shrinkable = false, minMinutes = MIN_BLOCK_MINUTES } = {}) {
    for (let i = Math.max(0, fromIdx); i < this.days.length; i++) {
      if (this.days[i].free >= item.minutes) return this.put(i, item);
    }
    if (!shrinkable) return null;
    for (let i = Math.max(0, fromIdx); i < this.days.length; i++) {
      const free = floor5(this.days[i].free);
      if (free >= minMinutes) return this.put(i, { ...item, minutes: free });
    }
    return null;
  }
}

function scheduleReviews(cal, cards) {
  let pool = [];
  let ci = 0;
  for (let i = 0; i < cal.days.length; i++) {
    const day = cal.days[i];
    const cutoff = parseDate(addDays(day.date, 1));
    while (ci < cards.length && new Date(cards[ci].due_at) < cutoff) pool.push(cards[ci++]);
    if (!pool.length || day.free < MIN_REVIEW_MINUTES) continue;
    const groups = new Map(); // subject -> cards, in order of the earliest due card
    for (const c of pool) {
      const key = c.subject_id ?? 0;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    }
    const left = [];
    for (const group of groups.values()) {
      let n = group.length;
      let minutes = Math.max(MIN_REVIEW_MINUTES, Math.ceil(n * MINUTES_PER_CARD));
      if (minutes > day.free) {
        if (day.free < MIN_REVIEW_MINUTES) { left.push(...group); continue; }
        n = Math.floor(day.free / MINUTES_PER_CARD);
        minutes = Math.max(MIN_REVIEW_MINUTES, Math.ceil(n * MINUTES_PER_CARD));
      }
      const subjectName = group[0].subject_name;
      cal.put(i, {
        title: `Review ${n} ${subjectName ? `${subjectName} ` : ''}${n === 1 ? 'flashcard' : 'flashcards'}`,
        minutes, kind: 'review', priority: 1,
        subjectId: group[0].subject_id ?? null, conceptId: null, materialId: null,
      });
      left.push(...group.slice(n));
    }
    pool = left;
  }
}

function scheduleExamRun(cal, exam, ranked) {
  const examDate = exam.exam_date;
  // Mock exam two days before (or the nearest earlier free day)
  for (const back of [2, 3, 4]) {
    const idx = cal.indexOf(addDays(examDate, -back));
    if (idx < 0) continue;
    const free = floor5(cal.days[idx].free);
    if (free < 30) continue;
    const minutes = Math.min(MOCK_MINUTES, free);
    cal.put(idx, {
      title: `Mock exam for ${exam.name} (timed, ${minutes} min)`,
      minutes, kind: 'practice', priority: 1, subjectId: exam.subject_ids?.[0] ?? null, conceptId: null, materialId: null,
    });
    break;
  }
  // Revision blocks in the last three days, cycling through the topics with the most marks at risk
  const atRisk = [...ranked].sort((a, b) => b.weight * (100 - b.mastery) - a.weight * (100 - a.mastery) || a.label.localeCompare(b.label));
  const revisionDays = [];
  for (let back = REVISION_DAYS; back >= 1; back--) {
    const idx = cal.indexOf(addDays(examDate, -back));
    if (idx >= 0 && !cal.days[idx].isBusy) revisionDays.push(idx);
  }
  revisionDays.forEach((idx, k) => {
    const free = floor5(cal.days[idx].free);
    if (free < 15) return;
    const picks = [];
    for (let j = 0; j < Math.min(3, atRisk.length); j++) {
      const t = atRisk[(3 * k + j) % atRisk.length];
      if (!picks.includes(t)) picks.push(t);
    }
    const title = picks.length ? `Revise ${listJoin(picks.map(t => t.label))}` : `Revise for ${exam.name}: notes and past answers`;
    cal.put(idx, {
      title, minutes: Math.min(60, free), kind: 'revision', priority: 1,
      subjectId: picks[0]?.subjectId ?? exam.subject_ids?.[0] ?? null, conceptId: picks[0]?.conceptId ?? null, materialId: null,
    });
  });
}

function scheduleGaps(cal, gaps, covered) {
  const seen = new Set(covered);
  for (const g of gaps) {
    if (g.root_concept_id && g.root_concept_id !== g.concept_id && !seen.has(g.root_concept_id)) {
      seen.add(g.root_concept_id);
      cal.fit({
        title: `Fix root cause: ${g.root_label}`,
        minutes: ROOT_FIX_MINUTES, kind: 'gap', priority: 1,
        subjectId: g.root_subject_id ?? null, conceptId: g.root_concept_id, materialId: null,
      }, 0, GAP_FIT);
    }
    if (seen.has(g.concept_id)) continue;
    seen.add(g.concept_id);
    cal.fit({
      title: `Close gap: ${g.label}`,
      minutes: GAP_MINUTES[g.severity] ?? 30, kind: 'gap', priority: 1,
      subjectId: g.subject_id ?? null, conceptId: g.concept_id, materialId: null,
    }, 0, GAP_FIT);
  }
  return seen;
}

/** Reading blocks for an unread / partly read material: up to 3 blocks of ≤ 15 unread pages, in page order. */
function scheduleReading(cal, m) {
  const name = m.name.length > 120 ? `${m.name.slice(0, 117)}...` : m.name;
  const pageCount = Number(m.page_count) || 0;
  const base = { kind: 'reading', priority: 3, subjectId: m.subject_id ?? null, conceptId: null, materialId: m.id };
  if (pageCount <= 0) {
    // Links / videos without pages: one block unless the user already spent 5+ minutes on it
    if (Number(m.total_seconds) < 300) {
      cal.fit({ ...base, title: `${m.type === 'VIDEO' ? 'Watch' : 'Read'} ${name}`, minutes: 30 }, 0, { shrinkable: true, minMinutes: 10 });
    }
    return;
  }
  const read = new Set((m.read_pages || []).map(Number));
  const unread = [];
  for (let p = 1; p <= pageCount; p++) if (!read.has(p)) unread.push(p);
  const block = pages => ({
    ...base,
    title: `Read ${name}, ${pages.length === 1 ? `page ${pages[0]}` : `pages ${pages[0]}–${pages[pages.length - 1]}`}`,
    minutes: clamp(ceil5(pages.length * READ_MINUTES_PER_PAGE), 10, 45),
  });
  let next = 0;
  let fromIdx = 0;
  for (let n = 0; n < MAX_READING_BLOCKS && next < unread.length; n++) {
    let pages = unread.slice(next, next + PAGES_PER_READING_BLOCK);
    let placed = cal.fit(block(pages), fromIdx);
    if (!placed) {
      // No day has room for the whole block: read fewer pages on the earliest day with ≥ 10 free minutes
      const idx = cal.days.findIndex((d, i) => i >= fromIdx && floor5(d.free) >= 10);
      if (idx < 0) return;
      pages = pages.slice(0, Math.max(1, Math.floor(floor5(cal.days[idx].free) / READ_MINUTES_PER_PAGE)));
      placed = cal.put(idx, block(pages));
    }
    next += pages.length;
    fromIdx = cal.indexOf(placed.scheduledDate);
  }
}

function topicTitle(t, session) {
  if (session > 1) return `Practise ${t.label} (session ${session})`;
  if (t.marks > 0) return `Study ${t.label} (${fmtMarks(t.marks)} marks in past papers)`;
  if (!t.evidenceCount) return `Study ${t.label} (new topic)`;
  return `Study ${t.label} (mastery ${Math.round(t.mastery)}%)`;
}

/**
 * Rebuild the user's plan from `from` (default today) up to the day before the target exam
 * (given exam, else the next one; 14 days when there is none). Keeps user tasks and done tasks.
 */
export async function generatePlan(userId, { examId = null, from = null } = {}) {
  const today = todayIso();
  const start = from && from > today ? from : today;
  const settings = await loadSettings(userId);

  const result = await withTransaction(async client => {
    await lockUser(client, userId);
    const exam = await resolveExam(userId, examId, addDays(start, 1), client);
    if (exam && exam.exam_date <= start) throw badRequest('That exam is today or already over, so there is nothing left to plan before it');
    let end = exam ? addDays(exam.exam_date, -1) : addDays(start, NO_EXAM_HORIZON_DAYS - 1);
    if (diffDays(start, end) >= MAX_HORIZON_DAYS) end = addDays(start, MAX_HORIZON_DAYS - 1);
    const subjects = subjectFilterOf(exam);

    const del = await client.query(
      `DELETE FROM tasks WHERE user_id = $1 AND source = 'planner' AND status <> 'done' AND scheduled_date >= $2`,
      [userId, start]
    );

    const [kept, cards, gaps, materials, topicData] = await inOrder([
      () => client.query(
        `SELECT scheduled_date, minutes, status, concept_id, material_id FROM tasks
          WHERE user_id = $1 AND scheduled_date BETWEEN $2 AND $3`,
        [userId, start, end]
      ),
      () => client.query(
        `SELECT f.id, f.subject_id, s.name AS subject_name, f.due_at
           FROM flashcards f LEFT JOIN subjects s ON s.id = f.subject_id
          WHERE f.user_id = $1 AND f.due_at < $2
          ORDER BY f.due_at, f.id`,
        [userId, parseDate(addDays(end, 1))]
      ),
      () => client.query(
        `SELECT g.id, g.concept_id, g.root_concept_id, g.severity, c.label, c.subject_id, c.mastery, c.mastery_updated_at,
                r.label AS root_label, r.subject_id AS root_subject_id
           FROM learning_gaps g
           JOIN concepts c ON c.id = g.concept_id AND c.user_id = g.user_id
           LEFT JOIN concepts r ON r.id = g.root_concept_id AND r.user_id = g.user_id
          WHERE g.user_id = $1 AND g.status <> 'healed'
            AND ($2::int[] IS NULL OR c.subject_id = ANY($2::int[]) OR r.subject_id = ANY($2::int[]))`,
        [userId, subjects]
      ),
      () => client.query(
        `SELECT m.id, m.name, m.type, m.subject_id, m.page_count,
                COALESCE(array_agg(rp.page ORDER BY rp.page) FILTER (WHERE rp.seconds_spent >= ${PAGE_READ_SECONDS}), '{}') AS read_pages,
                COALESCE(sum(rp.seconds_spent), 0)::int AS total_seconds
           FROM materials m
           LEFT JOIN reading_progress rp ON rp.material_id = m.id AND rp.user_id = m.user_id
          WHERE m.user_id = $1 AND m.kind = 'material' AND m.ingest_status <> 'failed'
            AND ($2::int[] IS NULL OR m.subject_id = ANY($2::int[]))
          GROUP BY m.id
          ORDER BY m.created_at, m.id`,
        [userId, subjects]
      ),
      () => loadTopics(userId, exam, new Date(), client),
    ]);

    // Tasks the user keeps in the window use up capacity; undone ones linked to a concept/material already cover it.
    const used = new Map();
    const coveredConcepts = new Set();
    const coveredMaterials = new Set();
    for (const t of kept.rows) {
      used.set(t.scheduled_date, (used.get(t.scheduled_date) || 0) + t.minutes);
      if (t.status !== 'done') {
        if (t.concept_id) coveredConcepts.add(t.concept_id);
        if (t.material_id) coveredMaterials.add(t.material_id);
      }
    }

    const cal = new Calendar(dateRange(start, end), settings, used);
    const ranked = rankTopics(topicData);

    // 1. Flashcard reviews (date-bound)
    scheduleReviews(cal, cards.rows);
    // 5. Exam run-up blocks are date-bound too, so they are reserved before the flexible items
    if (exam && end === addDays(exam.exam_date, -1)) scheduleExamRun(cal, exam, ranked);

    // 2. Open gaps, most severe and weakest first, traced root cause before the gap itself
    const now = new Date();
    const gapRows = gaps.rows
      .map(g => ({ ...g, eff: effectiveMastery(Number(g.mastery) || 0, g.mastery_updated_at, now) }))
      .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3) || a.eff - b.eff || a.id - b.id);
    const handled = scheduleGaps(cal, gapRows, coveredConcepts);

    // 3. Topics by marks per hour (first session each)
    const state = new Map();
    const topicItem = (t, session, minutes) => ({
      title: topicTitle(t, session), minutes, kind: 'practice',
      priority: t.weight === 0 ? 3 : session === 1 && state.size < 3 ? 1 : 2,
      subjectId: t.subjectId ?? null, conceptId: t.conceptId, materialId: null,
    });
    for (const t of ranked) {
      if (handled.has(t.conceptId) || (t.evidenceCount > 0 && t.mastery >= MASTERED)) continue;
      const placed = cal.fit(topicItem(t, 1, t.minutes), 0, { shrinkable: true });
      if (!placed) continue;
      state.set(t.conceptId, {
        t, sessions: 1,
        m: Math.min(100, t.mastery + studyGain(t.mastery, placed.minutes)),
        nextIdx: cal.indexOf(placed.scheduledDate) + 2,
      });
    }

    // 4. Unread / partly read materials
    for (const m of materials.rows) if (!coveredMaterials.has(m.id)) scheduleReading(cal, m);

    // 3b. Further spaced sessions for topics that still have the most marks to win
    for (;;) {
      let best = null;
      for (const s of state.values()) {
        if (s.done || s.sessions >= MAX_TOPIC_SESSIONS || s.m >= MASTERED || s.t.weight === 0) continue;
        const score = marksPerHourOf(s.t.weight, s.m, estimateMinutes(s.m));
        if (!best || score > best.score) best = { s, score };
      }
      if (!best) break;
      const s = best.s;
      const placed = cal.fit(topicItem(s.t, s.sessions + 1, estimateMinutes(s.m)), s.nextIdx, { shrinkable: true });
      if (!placed) { s.done = true; continue; }
      s.sessions += 1;
      s.m = Math.min(100, s.m + studyGain(s.m, placed.minutes));
      s.nextIdx = cal.indexOf(placed.scheduledDate) + 2;
    }

    const items = cal.items.map(it => ({
      title: trimTitle(it.title), minutes: it.minutes, kind: it.kind, priority: it.priority,
      subject_id: it.subjectId, concept_id: it.conceptId, material_id: it.materialId,
      exam_id: exam?.id ?? null, scheduled_date: it.scheduledDate,
    }));
    if (items.length) {
      await client.query(
        `INSERT INTO tasks (user_id, title, minutes, kind, priority, source, status, subject_id, concept_id, material_id, exam_id, scheduled_date)
         SELECT $1, x.title, x.minutes, x.kind, x.priority, 'planner', 'todo', x.subject_id, x.concept_id, x.material_id, x.exam_id, x.scheduled_date
           FROM json_to_recordset($2::json) AS x(title text, minutes int, kind text, priority smallint, subject_id int,
                                                 concept_id int, material_id int, exam_id int, scheduled_date date)`,
        [userId, JSON.stringify(items)]
      );
    }
    return { created: items.length, removed: del.rowCount, days: cal.days.length, from: start, to: end, examId: exam?.id ?? null };
  });

  const xp = await awardXp(userId, 'plan_generated', result.examId ? `exam-${result.examId}` : 'no-exam');
  return { ...result, xp };
}

// ---------------------------------------------------------------------------
// Rebalance
// ---------------------------------------------------------------------------
/** Move overdue undone tasks (priority order, oldest first) to the earliest day from today with room for them. */
export async function rebalance(userId) {
  const today = todayIso();
  const settings = await loadSettings(userId);
  const end = addDays(today, REBALANCE_HORIZON_DAYS - 1);
  return withTransaction(async client => {
    await lockUser(client, userId);
    const overdue = await client.query(
      `SELECT t.id, t.minutes, e.exam_date
         FROM tasks t LEFT JOIN exams e ON e.id = t.exam_id AND e.user_id = t.user_id
        WHERE t.user_id = $1 AND t.status <> 'done' AND t.scheduled_date < $2
        ORDER BY t.priority, t.scheduled_date, t.id`,
      [userId, today]
    );
    if (!overdue.rowCount) return { moved: 0, unplaced: 0 };
    const [usedRes, examRes] = await inOrder([
      () => client.query(
        `SELECT scheduled_date, sum(minutes)::int AS minutes FROM tasks
          WHERE user_id = $1 AND scheduled_date BETWEEN $2 AND $3 GROUP BY scheduled_date`,
        [userId, today, end]
      ),
      () => client.query('SELECT exam_date FROM exams WHERE user_id = $1 AND exam_date BETWEEN $2 AND $3', [userId, today, end]),
    ]);
    const used = new Map(usedRes.rows.map(r => [r.scheduled_date, r.minutes]));
    const examDays = new Set(examRes.rows.map(r => r.exam_date));
    const cal = new Calendar(dateRange(today, end), settings, used);
    for (const d of cal.days) if (examDays.has(d.date)) d.free = 0;

    const moves = [];
    for (const t of overdue.rows) {
      if (t.exam_date && t.exam_date <= today) continue; // its exam is over; moving it would not help
      const idx = cal.days.findIndex(d => d.free >= t.minutes && (!t.exam_date || d.date < t.exam_date));
      if (idx < 0) continue;
      cal.days[idx].free -= t.minutes;
      moves.push({ id: t.id, d: cal.days[idx].date });
    }
    if (moves.length) {
      await client.query(
        `UPDATE tasks t SET scheduled_date = x.d
           FROM json_to_recordset($2::json) AS x(id int, d date)
          WHERE t.id = x.id AND t.user_id = $1`,
        [userId, JSON.stringify(moves)]
      );
    }
    return { moved: moves.length, unplaced: overdue.rowCount - moves.length };
  });
}
