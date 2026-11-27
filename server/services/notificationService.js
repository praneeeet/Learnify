// In-app reminders. generateDaily() is idempotent: every reminder has a dedupe_key that is unique per user.
import { query } from '../config/db.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const duration = m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);

export const toNotificationDto = r => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  body: r.body,
  link: r.link,
  readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
  createdAt: new Date(r.created_at).toISOString(),
});

/** Build today's reminders from the user's current data (nothing is invented when there is nothing to remind about). */
async function collectReminders(userId) {
  const [day, cards, plan, exams, failed] = await Promise.all([
    query(`SELECT CURRENT_DATE::text AS today`),
    query(`SELECT count(*)::int AS n FROM flashcards WHERE user_id = $1 AND due_at <= NOW()`, [userId]),
    query(
      `SELECT count(*)::int AS n, COALESCE(sum(minutes), 0)::int AS minutes
         FROM tasks WHERE user_id = $1 AND scheduled_date = CURRENT_DATE AND status <> 'done'`, [userId]),
    query(
      `SELECT id, name, (exam_date - CURRENT_DATE)::int AS days_left
         FROM exams WHERE user_id = $1 AND exam_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 7
        ORDER BY exam_date, id`, [userId]),
    query(`SELECT id, name, ingest_error FROM materials WHERE user_id = $1 AND ingest_status = 'failed' ORDER BY id`, [userId]),
  ]);
  const today = day.rows[0].today;
  const out = [];

  const due = cards.rows[0].n;
  if (due > 0) {
    out.push({
      kind: 'cards_due', key: `due-cards:${today}`,
      title: `${plural(due, 'flashcard')} due for review`,
      body: 'A short review now keeps them from slipping out of memory.',
      link: '/practice?tab=flashcards',
    });
  }

  const { n: planned, minutes } = plan.rows[0];
  if (planned > 0) {
    out.push({
      kind: 'plan_today', key: `todays-plan:${today}`,
      title: `${plural(planned, 'task')} planned for today`,
      body: `About ${duration(minutes)} of study is scheduled.`,
      link: '/planner',
    });
  }

  for (const e of exams.rows) {
    const when = e.days_left === 0 ? 'is today' : e.days_left === 1 ? 'is tomorrow' : `is in ${e.days_left} days`;
    out.push({
      kind: 'exam_soon', key: `exam-soon:${e.id}:${today}`,
      title: clip(`${e.name} ${when}`, 200),
      body: 'Check your readiness and spend your time on the weakest topics first.',
      link: '/gaps',
    });
  }

  for (const m of failed.rows) {
    out.push({
      kind: 'material_failed', key: `material-failed:${m.id}`,
      title: clip(`Could not process “${m.name}”`, 200),
      body: m.ingest_error || 'Try processing it again or upload a different file.',
      link: `/materials/${m.id}`,
    });
  }
  return out;
}

/** Create today's reminders once (safe to call on every request). Returns how many new ones were created. */
export async function generateDaily(userId) {
  const items = await collectReminders(userId);
  if (!items.length) return 0;
  const cols = [];
  const params = [];
  items.forEach((it, i) => {
    const b = i * 6;
    cols.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6})`);
    params.push(userId, it.kind, it.title, it.body, it.link, it.key);
  });
  const r = await query(
    `INSERT INTO notifications (user_id, kind, title, body, link, dedupe_key) VALUES ${cols.join(', ')}
     ON CONFLICT (user_id, dedupe_key) DO NOTHING`, params);
  return r.rowCount;
}

export async function listNotifications(userId, limit = 50) {
  const [rows, unread] = await Promise.all([
    query(`SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2`, [userId, limit]),
    query(`SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL`, [userId]),
  ]);
  return { notifications: rows.rows.map(toNotificationDto), unread: unread.rows[0].n };
}

/** Mark one notification read. Returns false when it does not exist for this user. */
export async function markRead(userId, id) {
  const r = await query(
    `UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND user_id = $2`, [id, userId]);
  return r.rowCount > 0;
}

export async function markAllRead(userId) {
  await query(`UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`, [userId]);
}
