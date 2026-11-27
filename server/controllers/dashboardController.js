import { query } from '../config/db.js';
import { effectiveMastery } from '../services/learningMath.js';
import { requireUserRow, toUserDto } from '../services/userService.js';
import { effectiveStreak } from '../services/streakService.js';
import { EXAM_SELECT, TASK_SELECT, mondayOf, parseDate, toExamDto, toTaskDto, todayIso } from '../services/taskDto.js';
import { getForecast } from '../services/forecastService.js';
import { getPriorities } from '../services/schedulerService.js';
import { listGaps, readiness as gapReadiness } from '../services/gapService.js';

const round1 = x => Math.round(x * 10) / 10;
const ts = v => (v == null ? null : new Date(v).toISOString());

function toMaterialDto(r) {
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
    createdAt: ts(r.created_at),
  };
}

export async function dashboard(req, res) {
  const userId = req.userId;
  const now = new Date();
  const today = todayIso();

  const [userRow, focus, todayTasks, cards, gaps, concepts, exam, subjects, materials] = await Promise.all([
    requireUserRow(userId),
    query(
      `SELECT COALESCE(sum(minutes), 0)::int AS week, COALESCE(sum(minutes) FILTER (WHERE started_at >= $3), 0)::int AS today
         FROM study_sessions WHERE user_id = $1 AND kind = 'focus' AND started_at >= $2`,
      [userId, parseDate(mondayOf(today)), parseDate(today)]
    ),
    query(`${TASK_SELECT} WHERE t.user_id = $1 AND t.scheduled_date = $2 ORDER BY (t.status = 'done'), t.priority, t.id`, [userId, today]),
    query('SELECT count(*)::int AS n FROM flashcards WHERE user_id = $1 AND due_at <= $2', [userId, now]),
    query(`SELECT count(*)::int AS n FROM learning_gaps WHERE user_id = $1 AND status <> 'healed'`, [userId]),
    query('SELECT subject_id, mastery, mastery_updated_at, evidence_count FROM concepts WHERE user_id = $1', [userId]),
    query(`${EXAM_SELECT} WHERE e.user_id = $1 AND e.exam_date >= $2 ORDER BY e.exam_date, e.id LIMIT 1`, [userId, today]),
    query(
      `SELECT s.*, (SELECT count(*) FROM materials m WHERE m.subject_id = s.id AND m.user_id = s.user_id)::int AS material_count
         FROM subjects s WHERE s.user_id = $1 ORDER BY lower(s.name), s.id`,
      [userId]
    ),
    query(
      `SELECT m.*, s.name AS subject_name,
              (SELECT count(*) FROM (
                 SELECT cc.concept_id FROM chunks ch JOIN chunk_concepts cc ON cc.chunk_id = ch.id WHERE ch.material_id = m.id
                 UNION SELECT c.id FROM concepts c WHERE c.source_material_id = m.id AND c.user_id = m.user_id) x)::int AS concept_count
         FROM materials m LEFT JOIN subjects s ON s.id = m.subject_id
        WHERE m.user_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 4`,
      [userId]
    ),
  ]);

  // Mastery per subject (all concepts) and readiness (concepts with evidence only), both after forgetting
  const bySubject = new Map();
  let evidenceSum = 0;
  let evidenceN = 0;
  for (const c of concepts.rows) {
    const m = effectiveMastery(Number(c.mastery) || 0, c.mastery_updated_at, now);
    if (c.subject_id != null) {
      const s = bySubject.get(c.subject_id) || { sum: 0, n: 0 };
      s.sum += m;
      s.n += 1;
      bySubject.set(c.subject_id, s);
    }
    if (c.evidence_count > 0) { evidenceSum += m; evidenceN += 1; }
  }

  const nextExam = exam.rows[0] ? toExamDto(exam.rows[0], today) : null;
  const [forecast, priorities] = await Promise.all([
    nextExam ? getForecast(userId, nextExam.id) : null,
    getPriorities(userId, nextExam?.id ?? null),
  ]);

  const tasks = todayTasks.rows.map(toTaskDto);
  res.json({
    user: toUserDto(userRow),
    stats: {
      streakDays: effectiveStreak(userRow),
      hoursThisWeek: round1(focus.rows[0].week / 60),
      focusMinutesToday: focus.rows[0].today,
      tasksDoneToday: tasks.filter(t => t.status === 'done').length,
      tasksToday: tasks.length,
      cardsDue: cards.rows[0].n,
      openGaps: gaps.rows[0].n,
      // Same exam-weighted readiness as the Gaps page; falls back to the plain average if that fails
      readiness: await (async () => {
        try { return (await gapReadiness(userId, await listGaps(userId))).overall; } catch { return evidenceN ? Math.round(evidenceSum / evidenceN) : 0; }
      })(),
    },
    today: tasks,
    nextExam,
    subjects: subjects.rows.map(s => {
      const agg = bySubject.get(s.id);
      return {
        id: s.id,
        name: s.name,
        category: s.category,
        color: s.color,
        progress: agg ? Math.round(agg.sum / agg.n) : 0,
        conceptCount: agg ? agg.n : 0,
        materialCount: s.material_count,
      };
    }),
    recentMaterials: materials.rows.map(toMaterialDto),
    forecast: forecast ? { today: forecast.today, examDay: forecast.examDay } : null,
    priorities: priorities.topics
      .filter(t => t.mastery < 80)
      .slice(0, 3)
      .map(t => ({ conceptId: t.conceptId, label: t.label, reason: t.reason })),
  });
}
