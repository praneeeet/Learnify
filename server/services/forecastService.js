// Score forecast: project each exam-relevant concept's mastery to exam day (forgetting + planned study)
// and combine with past-paper weights.
import { query } from '../config/db.js';
import { effectiveMastery, studyGain } from './learningMath.js';
import { estimateMinutes, loadTopics, resolveExam } from './schedulerService.js';
import { diffDays, parseDate, todayIso } from './taskDto.js';

const round1 = x => Math.round(x * 10) / 10;

/**
 * Mastery on `at` starting from `mastery` last updated at `updatedAt`, applying study sessions
 * ({date, minutes}, sorted) with decay between them.
 */
export function projectMastery(mastery, updatedAt, sessions, at) {
  let m = mastery || 0;
  let t = updatedAt ? new Date(updatedAt) : null;
  for (const s of sessions) {
    const when = parseDate(s.date);
    if (t) m = effectiveMastery(m, t, when);
    m = Math.min(100, m + studyGain(m, s.minutes));
    if (!t || when > t) t = when;
  }
  return t ? effectiveMastery(m, t, at) : m;
}

const weightedAverage = (rows, key) => {
  const total = rows.reduce((s, r) => s + r.weight, 0);
  return total > 0 ? rows.reduce((s, r) => s + r.weight * r[key], 0) / total : 0;
};

export const emptyForecast = () => ({
  examId: null, examName: null, examDate: null, daysLeft: null,
  today: 0, examDay: 0, examDayNoStudy: 0, actions: [], byConcept: [],
});

export async function getForecast(userId, examId = null) {
  const today = todayIso();
  const now = new Date();
  const exam = await resolveExam(userId, examId, today);
  if (!exam) return emptyForecast();
  const examAt = parseDate(exam.exam_date);
  const head = { examId: exam.id, examName: exam.name, examDate: exam.exam_date, daysLeft: diffDays(today, exam.exam_date) };

  const [{ topics }, planned] = await Promise.all([
    loadTopics(userId, exam, now),
    query(
      `SELECT concept_id, scheduled_date, minutes FROM tasks
        WHERE user_id = $1 AND status <> 'done' AND concept_id IS NOT NULL
          AND scheduled_date >= $2 AND scheduled_date < $3
        ORDER BY scheduled_date, id`,
      [userId, today, exam.exam_date]
    ),
  ]);
  if (!topics.length) return { ...head, today: 0, examDay: 0, examDayNoStudy: 0, actions: [], byConcept: [] };

  const sessionsBy = new Map();
  for (const t of planned.rows) {
    if (!sessionsBy.has(t.concept_id)) sessionsBy.set(t.concept_id, []);
    sessionsBy.get(t.concept_id).push({ date: t.scheduled_date, minutes: t.minutes });
  }

  const rows = topics.map(t => {
    const sessions = sessionsBy.get(t.conceptId) || [];
    return {
      t, sessions,
      weight: t.weight,
      now: t.mastery,
      onExamDay: projectMastery(t.storedMastery, t.updatedAt, sessions, examAt),
      noStudy: effectiveMastery(t.storedMastery, t.updatedAt, examAt),
    };
  });
  const totalWeight = rows.reduce((s, r) => s + r.weight, 0);

  // What one extra session today would add to the exam-day score, per minute of study
  const actions = head.daysLeft < 0 || totalWeight <= 0 ? [] : rows
    .map(r => {
      const minutes = estimateMinutes(r.now);
      const extra = projectMastery(r.t.storedMastery, r.t.updatedAt, [{ date: today, minutes }, ...r.sessions], examAt) - r.onExamDay;
      const gain = (r.weight / totalWeight) * extra;
      return { r, minutes, gain, perMinute: gain / minutes };
    })
    .filter(a => a.gain >= 0.05)
    .sort((a, b) => b.perMinute - a.perMinute || a.r.t.label.localeCompare(b.r.t.label))
    .slice(0, 3)
    .map(a => ({
      label: `Study ${a.r.t.label} for ${a.minutes} min (+${round1(a.gain)}%)`,
      conceptId: a.r.t.conceptId,
      gain: round1(a.gain),
      minutes: a.minutes,
    }));

  return {
    ...head,
    today: round1(weightedAverage(rows, 'now')),
    examDay: round1(weightedAverage(rows, 'onExamDay')),
    examDayNoStudy: round1(weightedAverage(rows, 'noStudy')),
    actions,
    byConcept: rows
      .map(r => ({
        conceptId: r.t.conceptId,
        label: r.t.label,
        now: round1(r.now),
        onExamDay: round1(r.onExamDay),
        weight: Math.round(r.weight * 1000) / 1000,
      }))
      .sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label)),
  };
}
