// The ONLY place XP is awarded. Clients never send XP amounts.
import { query } from '../config/db.js';
import { touchActivity } from './streakService.js';

/** event -> { amount, dailyCap (max awards per day) } */
export const XP_RULES = {
  task_done:          { amount: 10, dailyCap: 20 },
  focus_session:      { amount: 20, dailyCap: 12 },
  flashcard_review:   { amount: 2,  dailyCap: 150 },
  quiz_correct:       { amount: 5,  dailyCap: 80 },
  quiz_attempt:       { amount: 1,  dailyCap: 80 },
  gap_healed:         { amount: 30, dailyCap: 10 },
  gap_traced:         { amount: 10, dailyCap: 10 },
  feynman:            { amount: 15, dailyCap: 6 },
  answer_graded:      { amount: 15, dailyCap: 10 },
  material_ready:     { amount: 10, dailyCap: 10 },
  note_created:       { amount: 5,  dailyCap: 10 },
  mock_exam:          { amount: 40, dailyCap: 3 },
  resource_completed: { amount: 10, dailyCap: 10 },
  plan_generated:     { amount: 5,  dailyCap: 2 },
  reading:            { amount: 5,  dailyCap: 10 },
};

export const levelFor = xp => {
  // Level n needs 100 * n * (n + 1) / 2 total XP (100, 300, 600, 1000, ...)
  let level = 1;
  while (100 * level * (level + 1) / 2 <= xp) level++;
  const prev = 100 * (level - 1) * level / 2;
  const next = 100 * level * (level + 1) / 2;
  return { level, levelXp: xp - prev, levelSpan: next - prev, nextLevelXp: next };
};

/**
 * Award XP for an event (respecting the daily cap) and mark the user active today.
 * @returns {Promise<{awarded:number, total:number, event:string}>}  (send as `xp` in API responses)
 */
export async function awardXp(userId, event, refId = null, db = { query }) {
  const rule = XP_RULES[event];
  if (!rule) throw new Error(`Unknown XP event: ${event}`);
  await touchActivity(userId, db);
  if (refId != null) {
    // Same event for the same object only counts once per day (e.g. toggling a task done/undone/done)
    const dup = await db.query(
      `SELECT 1 FROM xp_events WHERE user_id = $1 AND event = $2 AND ref_id = $3 AND created_at >= CURRENT_DATE LIMIT 1`,
      [userId, event, String(refId)]
    );
    if (dup.rowCount) return { awarded: 0, total: await currentXp(userId, db), event };
  }
  const count = await db.query(
    `SELECT count(*)::int AS n FROM xp_events WHERE user_id = $1 AND event = $2 AND created_at >= CURRENT_DATE`,
    [userId, event]
  );
  if (count.rows[0].n >= rule.dailyCap) return { awarded: 0, total: await currentXp(userId, db), event };
  await db.query('INSERT INTO xp_events (user_id, event, amount, ref_id) VALUES ($1, $2, $3, $4)', [userId, event, rule.amount, refId == null ? null : String(refId)]);
  const r = await db.query('UPDATE users SET xp = xp + $2 WHERE id = $1 RETURNING xp', [userId, rule.amount]);
  return { awarded: rule.amount, total: r.rows[0]?.xp ?? 0, event };
}

async function currentXp(userId, db) {
  const r = await db.query('SELECT xp FROM users WHERE id = $1', [userId]);
  return r.rows[0]?.xp ?? 0;
}
