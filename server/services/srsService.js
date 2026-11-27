// Spaced repetition: an SM-2 variant with four ratings (1 again, 2 hard, 3 good, 4 easy).
// Intervals are in days and may be fractional ("again" is 10 minutes ≈ 0.007 d). Pure functions + the Card mapper.
import { effectiveMastery } from './learningMath.js';

export const MIN_EASE = 1.3;
export const MAX_EASE = 3.0;
export const DEFAULT_EASE = 2.5;
const MAX_INTERVAL = 3650;
const MINUTE = 1 / 1440;
const AGAIN_INTERVAL = 10 * MINUTE;
const SURE_WRONG_INTERVAL = 5 * MINUTE;
const EASY_BONUS = 1.3;
const HARD_FACTOR = 1.2;

const clampEase = e => Math.min(MAX_EASE, Math.max(MIN_EASE, Math.round(e * 100) / 100));
const days = d => Math.min(MAX_INTERVAL, Math.max(1, Math.round(d)));

/**
 * Next scheduling state for a card after a rating.
 * @param {{repetitions?:number, intervalDays?:number, easeFactor?:number, lapses?:number}} card
 * @param {1|2|3|4} rating
 * @param {number|null} confidence 1 guess, 2 unsure, 3 sure. Sure + "again" is a confident error: shorter interval, bigger ease drop.
 * @returns {{repetitions:number, intervalDays:number, easeFactor:number, lapses:number, dueAt:Date, sureButWrong:boolean}}
 */
export function schedule(card, rating, confidence = null, now = new Date()) {
  const reps = card.repetitions || 0;
  const interval = Number(card.intervalDays) || 0;
  const ease = clampEase(Number(card.easeFactor) || DEFAULT_EASE);
  let lapses = card.lapses || 0;
  const sureButWrong = rating === 1 && confidence === 3;

  let next;
  let nextEase = ease;
  let nextReps;
  if (rating === 1) {
    if (reps > 0) lapses += 1;
    next = sureButWrong ? SURE_WRONG_INTERVAL : AGAIN_INTERVAL;
    nextEase = ease - (sureButWrong ? 0.35 : 0.2);
    nextReps = 0;
  } else {
    const { hard, good, easy } = intervalsFor(reps, interval, ease);
    next = rating === 2 ? hard : rating === 3 ? good : easy;
    if (rating === 2) nextEase = ease - 0.15;
    if (rating === 4) nextEase = ease + 0.15;
    nextReps = reps + 1;
  }
  return {
    repetitions: nextReps,
    intervalDays: Math.round(next * 10000) / 10000,
    easeFactor: clampEase(nextEase),
    lapses,
    dueAt: new Date(now.getTime() + next * 86400000),
    sureButWrong,
  };
}

/** Day intervals for the passing ratings, using the current ease. */
function intervalsFor(reps, interval, ease) {
  if (reps === 0 || interval < 1) {
    // New or relearning card: fixed first steps; easy jumps ahead by the ease factor.
    return { hard: 1, good: 3, easy: days(3 * ease) };
  }
  const hard = days(Math.max(interval + 1, interval * HARD_FACTOR));
  const good = days(Math.max(hard + 1, interval * ease));
  const easy = days(Math.max(good + 1, interval * ease * EASY_BONUS));
  return { hard, good, easy };
}

/** Human-readable interval: 10m, 3h, 4d, 2mo, 1.5y. */
export function formatInterval(d) {
  const minutes = d * 1440;
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}m`;
  if (d < 1) return `${Math.round(minutes / 60)}h`;
  if (d < 30) return `${Math.round(d)}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  const y = Math.round((d / 365) * 10) / 10;
  return `${y}y`;
}

/** Interval each rating would give right now, e.g. { 1: '10m', 2: '1d', 3: '3d', 4: '8d' }. */
export function preview(card) {
  const out = {};
  for (const r of [1, 2, 3, 4]) out[r] = formatInterval(schedule(card, r).intervalDays);
  return out;
}

/** Mastery evidence score for a rating (0..1). */
export const ratingScore = rating => ({ 1: 0, 2: 0.6, 3: 0.85, 4: 1 })[rating] ?? 0;

/** DB row (with optional subject_name / concept_label joins) → Card. */
export function cardOut(row, now = new Date()) {
  const state = {
    repetitions: row.repetitions,
    intervalDays: Number(row.interval_days),
    easeFactor: Number(row.ease_factor),
    lapses: row.lapses,
  };
  const dueAt = new Date(row.due_at);
  return {
    id: row.id,
    front: row.front,
    back: row.back,
    subjectId: row.subject_id,
    subjectName: row.subject_name ?? null,
    conceptId: row.concept_id,
    conceptLabel: row.concept_label ?? null,
    conceptMastery: row.concept_mastery != null
      ? Math.round(effectiveMastery(Number(row.concept_mastery), row.concept_mastery_updated_at, now))
      : null,
    materialId: row.material_id,
    sourcePage: row.source_page,
    dueAt: dueAt.toISOString(),
    isDue: dueAt <= now,
    intervalDays: state.intervalDays,
    repetitions: state.repetitions,
    easeFactor: state.easeFactor,
    lapses: state.lapses,
    lastReviewedAt: row.last_reviewed_at ? new Date(row.last_reviewed_at).toISOString() : null,
    preview: preview(state),
  };
}
