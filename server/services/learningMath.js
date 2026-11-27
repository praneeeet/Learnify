// Shared learning maths used by practice, gaps, planner and forecast. Keep these pure.

export const MASTERY_HALF_LIFE_DAYS = 30;
const DAY = 86400000;

export const daysBetween = (a, b = new Date()) => Math.max(0, (new Date(b) - new Date(a)) / DAY);

/** Mastery after forgetting: stored mastery decays with a 30-day half-life since the last evidence. */
export function effectiveMastery(mastery, updatedAt, at = new Date()) {
  if (!updatedAt || !mastery) return mastery || 0;
  return mastery * Math.pow(0.5, daysBetween(updatedAt, at) / MASTERY_HALF_LIFE_DAYS);
}

/** 'new' | 'weak' | 'learning' | 'mastered' */
export function masteryStatus(mastery, evidenceCount) {
  if (!evidenceCount) return 'new';
  if (mastery >= 80) return 'mastered';
  if (mastery >= 50) return 'learning';
  return 'weak';
}

/**
 * Update mastery from one piece of evidence (score 0..1). Exponentially weighted: new evidence counts more
 * while there is little history. Confidence: 3 = sure, 2 = unsure, 1 = guess (guesses count less).
 */
export function updateMastery(current, evidenceCount, score, confidence = 2) {
  const base = evidenceCount === 0 ? 0.5 : Math.max(0.15, 1 / (evidenceCount + 1));
  const weight = confidence === 1 ? base * 0.6 : base;
  let target = score * 100;
  if (score < 0.5 && confidence === 3) target = Math.max(0, target - 10); // sure but wrong is worse
  return Math.max(0, Math.min(100, current + weight * (target - current)));
}

/** Expected mastery gain (points) from `minutes` of focused study on a concept at mastery m. */
export const studyGain = (m, minutes) => (100 - m) * (1 - Math.exp(-minutes / 60));
