// Row -> DTO mapping for tasks and exams, plus the local-date helpers used by planner, forecast,
// analytics and dashboard. Dates are 'YYYY-MM-DD' strings in the server's local time zone.

const pad = n => String(n).padStart(2, '0');

/** Local calendar date of a Date (default: now) as 'YYYY-MM-DD'. */
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Local midnight of an ISO date. */
export const parseDate = iso => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (iso, n) => {
  const d = parseDate(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};
/** Whole days from a to b (b − a); DST-safe. */
export const diffDays = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
/** 0 = Sunday .. 6 = Saturday (same convention as users.busy_weekdays). */
export const weekday = iso => parseDate(iso).getDay();
export const mondayOf = iso => addDays(iso, -((weekday(iso) + 6) % 7));
export const todayIso = () => isoDate(new Date());
/** Inclusive list of ISO dates from..to. */
export function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
export const isValidIsoDate = s => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return isoDate(parseDate(s)) === s;
};

const ts = v => (v == null ? null : new Date(v).toISOString());

/** SELECT list + FROM clause producing rows that toTaskDto understands. Alias the tasks table as t. */
export const TASK_SELECT = `SELECT t.*, s.name AS subject_name, c.label AS concept_label
  FROM tasks t
  LEFT JOIN subjects s ON s.id = t.subject_id
  LEFT JOIN concepts c ON c.id = t.concept_id`;

export function toTaskDto(r) {
  return {
    id: r.id,
    title: r.title,
    minutes: r.minutes,
    status: r.status,
    priority: r.priority,
    kind: r.kind,
    source: r.source,
    subjectId: r.subject_id ?? null,
    subjectName: r.subject_name ?? null,
    conceptId: r.concept_id ?? null,
    conceptLabel: r.concept_label ?? null,
    examId: r.exam_id ?? null,
    materialId: r.material_id ?? null,
    dueDate: r.due_date ?? null,
    scheduledDate: r.scheduled_date ?? null,
    completedAt: ts(r.completed_at),
    createdAt: ts(r.created_at),
  };
}

/** SELECT for exams with their subject ids (alias e). */
export const EXAM_SELECT = `SELECT e.*,
    COALESCE(ARRAY(SELECT es.subject_id FROM exam_subjects es WHERE es.exam_id = e.id ORDER BY es.subject_id), '{}') AS subject_ids
  FROM exams e`;

export function toExamDto(r, today = todayIso()) {
  return {
    id: r.id,
    name: r.name,
    examDate: r.exam_date,
    daysLeft: diffDays(today, r.exam_date),
    notes: r.notes ?? null,
    subjectIds: (r.subject_ids || []).map(Number),
  };
}
