import { query } from '../config/db.js';
import { EXAM_SELECT, TASK_SELECT, addDays, dateRange, mondayOf, toExamDto, toTaskDto, todayIso } from '../services/taskDto.js';
import { dayCapacity, generatePlan, getPriorities, isBusyDay, loadSettings, rebalance } from '../services/schedulerService.js';
import { planToIcs } from '../services/icsService.js';

/** Fill in a missing end of a {from, to} range; defaults to Monday of this week + (length − 1) days. */
export function resolveRange({ from, to } = {}, length = 7) {
  if (from && to) return { from, to };
  if (from) return { from, to: addDays(from, length - 1) };
  if (to) return { from: addDays(to, -(length - 1)), to };
  const monday = mondayOf(todayIso());
  return { from: monday, to: addDays(monday, length - 1) };
}

export async function getPlanner(req, res) {
  const userId = req.userId;
  const today = todayIso();
  const { from, to } = resolveRange(req.valid.query);
  const [settings, tasks, unscheduled, overdue, exams] = await Promise.all([
    loadSettings(userId),
    query(
      `${TASK_SELECT} WHERE t.user_id = $1 AND t.scheduled_date BETWEEN $2 AND $3
        ORDER BY t.scheduled_date, (t.status = 'done'), t.priority, t.id`,
      [userId, from, to]
    ),
    query(`${TASK_SELECT} WHERE t.user_id = $1 AND t.scheduled_date IS NULL AND t.status <> 'done' ORDER BY t.priority, t.created_at, t.id`, [userId]),
    query(`${TASK_SELECT} WHERE t.user_id = $1 AND t.scheduled_date < $2 AND t.status <> 'done' ORDER BY t.scheduled_date, t.priority, t.id`, [userId, today]),
    query(`${EXAM_SELECT} WHERE e.user_id = $1 AND e.exam_date >= $2 ORDER BY e.exam_date, e.id`, [userId, from]),
  ]);

  const byDate = new Map();
  for (const row of tasks.rows) {
    if (!byDate.has(row.scheduled_date)) byDate.set(row.scheduled_date, []);
    byDate.get(row.scheduled_date).push(toTaskDto(row));
  }
  const days = dateRange(from, to).map(date => {
    const dayTasks = byDate.get(date) || [];
    return {
      date,
      capacityMinutes: dayCapacity(settings, date),
      plannedMinutes: dayTasks.reduce((s, t) => s + t.minutes, 0),
      doneMinutes: dayTasks.filter(t => t.status === 'done').reduce((s, t) => s + t.minutes, 0),
      isBusy: isBusyDay(settings, date),
      tasks: dayTasks,
    };
  });

  res.json({
    days,
    unscheduled: unscheduled.rows.map(toTaskDto),
    overdue: overdue.rows.map(toTaskDto),
    exams: exams.rows.map(r => toExamDto(r, today)),
    settings: { dailyHours: settings.dailyHours, busyWeekdays: settings.busyWeekdays },
  });
}

export async function generate(req, res) {
  const { examId = null, from = null } = req.body || {};
  res.json(await generatePlan(req.userId, { examId, from }));
}

export async function rebalancePlan(req, res) {
  res.json(await rebalance(req.userId));
}

export async function priorities(req, res) {
  res.json(await getPriorities(req.userId, req.valid.query.examId ?? null));
}

export async function exportIcs(req, res) {
  const userId = req.userId;
  const today = todayIso();
  const { from, to } = resolveRange(req.valid.query, 62);
  const [tasks, exams] = await Promise.all([
    query(`${TASK_SELECT} WHERE t.user_id = $1 AND t.scheduled_date BETWEEN $2 AND $3 ORDER BY t.scheduled_date, t.priority, t.id`, [userId, from, to]),
    query(`${EXAM_SELECT} WHERE e.user_id = $1 AND e.exam_date BETWEEN $2 AND $3 ORDER BY e.exam_date, e.id`, [userId, from, to]),
  ]);
  const ics = planToIcs({ tasks: tasks.rows.map(toTaskDto), exams: exams.rows.map(r => toExamDto(r, today)) });
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="studyos-plan.ics"');
  res.set('Cache-Control', 'no-store');
  res.send(ics);
}
