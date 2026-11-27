// Learning analytics over the user's own activity. Timestamps are bucketed by the server's local calendar date,
// and every day/week in the window is present (zero-filled) so charts don't skip gaps.
import { query } from '../config/db.js';
import { effectiveMastery } from './learningMath.js';
import { addDays, dateRange, isoDate, mondayOf, parseDate, todayIso } from './taskDto.js';

const DUE_FORECAST_DAYS = 14;
const pct = (num, den) => (den > 0 ? Math.round((num / den) * 100) : null);

function bucket(dates, rows, dateOf, valueOf = () => 1) {
  const map = new Map(dates.map(d => [d, 0]));
  for (const r of rows) {
    const d = dateOf(r);
    if (map.has(d)) map.set(d, map.get(d) + valueOf(r));
  }
  return map;
}

export async function getAnalytics(userId, days = 30) {
  const now = new Date();
  const today = todayIso();
  const from = addDays(today, -(days - 1));
  const fromAt = parseDate(from);
  const dates = dateRange(from, today);
  const dueDates = dateRange(today, addDays(today, DUE_FORECAST_DAYS - 1));

  const [sessions, reviews, attempts, due, subjects, concepts, xp] = await Promise.all([
    query(`SELECT started_at, minutes FROM study_sessions WHERE user_id = $1 AND kind = 'focus' AND started_at >= $2`, [userId, fromAt]),
    query('SELECT reviewed_at FROM review_logs WHERE user_id = $1 AND reviewed_at >= $2', [userId, fromAt]),
    query('SELECT created_at, is_correct, confidence FROM quiz_attempts WHERE user_id = $1 AND created_at >= $2', [userId, fromAt]),
    query('SELECT due_at FROM flashcards WHERE user_id = $1 AND due_at < $2', [userId, parseDate(addDays(today, DUE_FORECAST_DAYS))]),
    query('SELECT id, name FROM subjects WHERE user_id = $1 ORDER BY lower(name), id', [userId]),
    query('SELECT subject_id, mastery, mastery_updated_at FROM concepts WHERE user_id = $1', [userId]),
    query('SELECT created_at, amount FROM xp_events WHERE user_id = $1 AND created_at >= $2', [userId, fromAt]),
  ]);

  const local = v => isoDate(new Date(v));

  const minutesMap = bucket(dates, sessions.rows, r => local(r.started_at), r => r.minutes);
  const reviewMap = bucket(dates, reviews.rows, r => local(r.reviewed_at));
  const xpMap = bucket(dates, xp.rows, r => local(r.created_at), r => r.amount);
  // Overdue cards count towards today
  const dueMap = bucket(dueDates, due.rows, r => (new Date(r.due_at) < parseDate(today) ? today : local(r.due_at)));

  const weeks = new Map();
  for (let w = mondayOf(from); w <= today; w = addDays(w, 7)) weeks.set(w, { correct: 0, attempts: 0 });
  const calibration = { sureCorrect: 0, sureWrong: 0, unsureCorrect: 0, unsureWrong: 0, guessCorrect: 0, guessWrong: 0 };
  let correct = 0;
  for (const a of attempts.rows) {
    const w = weeks.get(mondayOf(local(a.created_at)));
    if (w) { w.attempts += 1; if (a.is_correct) w.correct += 1; }
    if (a.is_correct) correct += 1;
    const level = a.confidence === 3 ? 'sure' : a.confidence === 2 ? 'unsure' : a.confidence === 1 ? 'guess' : null;
    if (level) calibration[`${level}${a.is_correct ? 'Correct' : 'Wrong'}`] += 1;
  }

  const bySubject = new Map(subjects.rows.map(s => [s.id, { subjectId: s.id, subject: s.name, sum: 0, concepts: 0 }]));
  for (const c of concepts.rows) {
    const key = c.subject_id ?? null;
    if (!bySubject.has(key)) bySubject.set(key, { subjectId: null, subject: 'No subject', sum: 0, concepts: 0 });
    const s = bySubject.get(key);
    s.sum += effectiveMastery(Number(c.mastery) || 0, c.mastery_updated_at, now);
    s.concepts += 1;
  }

  const totalMinutes = [...minutesMap.values()].reduce((a, b) => a + b, 0);
  return {
    studyMinutesByDay: dates.map(date => ({ date, minutes: minutesMap.get(date) })),
    reviewsByDay: dates.map(date => ({ date, count: reviewMap.get(date) })),
    accuracyByWeek: [...weeks].map(([week, w]) => ({ week, accuracy: pct(w.correct, w.attempts), attempts: w.attempts })),
    dueForecast: dueDates.map(date => ({ date, count: dueMap.get(date) })),
    masteryBySubject: [...bySubject.values()].map(s => ({
      subjectId: s.subjectId, subject: s.subject, mastery: s.concepts ? Math.round(s.sum / s.concepts) : 0, concepts: s.concepts,
    })),
    calibration,
    xpByDay: dates.map(date => ({ date, xp: xpMap.get(date) })),
    totals: {
      minutes: totalMinutes,
      reviews: reviews.rowCount,
      attempts: attempts.rowCount,
      accuracy: pct(correct, attempts.rowCount),
    },
  };
}
