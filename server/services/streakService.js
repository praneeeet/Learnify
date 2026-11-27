import { query } from '../config/db.js';

/**
 * Record that the user studied today. Updates streak_days / longest_streak once per day.
 * A missed day resets the streak to 1. Returns { streakDays, longestStreak }.
 */
export async function touchActivity(userId, db = { query }) {
  const r = await db.query(
    `UPDATE users SET
       streak_days = CASE
         WHEN last_active_date = CURRENT_DATE THEN streak_days
         WHEN last_active_date = CURRENT_DATE - 1 THEN streak_days + 1
         ELSE 1 END,
       longest_streak = GREATEST(longest_streak, CASE
         WHEN last_active_date = CURRENT_DATE THEN streak_days
         WHEN last_active_date = CURRENT_DATE - 1 THEN streak_days + 1
         ELSE 1 END),
       last_active_date = CURRENT_DATE
     WHERE id = $1
     RETURNING streak_days, longest_streak`,
    [userId]
  );
  return { streakDays: r.rows[0]?.streak_days ?? 0, longestStreak: r.rows[0]?.longest_streak ?? 0 };
}

/** Streak as displayed: if the last activity was before yesterday, the streak is broken (0). */
export function effectiveStreak(userRow) {
  if (!userRow?.last_active_date) return 0;
  const last = new Date(userRow.last_active_date + 'T00:00:00');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diffDays = Math.round((today - last) / 86400000);
  return diffDays <= 1 ? userRow.streak_days : 0;
}
