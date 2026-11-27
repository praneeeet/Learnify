// Date helpers, task metadata and optimistic-update helpers shared by the planner and dashboard.
import { ListTodo, Layers, Target, BookOpen, PenLine, RotateCcw, FileText, Timer } from 'lucide-react';
import { isoDate } from '../ui';

// ---------------------------------------------------------------- dates (all local, YYYY-MM-DD)
export const parseISO = iso => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const todayISO = () => isoDate(new Date());
export const addDays = (iso, n) => {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};
/** Monday of the week containing iso. */
export const startOfWeek = iso => {
  const d = parseISO(iso);
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return isoDate(d);
};
export const startOfMonth = iso => {
  const d = parseISO(iso);
  return isoDate(new Date(d.getFullYear(), d.getMonth(), 1));
};
export const addMonths = (iso, n) => {
  const d = parseISO(iso);
  return isoDate(new Date(d.getFullYear(), d.getMonth() + n, 1));
};
/** Calendar grid for the month of iso: Monday before the 1st to the Sunday after the last day. */
export const monthGridRange = iso => {
  const first = parseISO(startOfMonth(iso));
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const from = startOfWeek(isoDate(first));
  const to = addDays(startOfWeek(isoDate(last)), 6);
  return { from, to };
};
export const dateRange = (from, to) => {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
export const daysUntil = iso => Math.round((parseISO(iso) - parseISO(todayISO())) / 86400000);
export const fmtDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  iso ? parseISO(iso).toLocaleDateString(undefined, opts) : '';
export const sameMonth = (a, b) => String(a).slice(0, 7) === String(b).slice(0, 7);

export const fmtMinutes = m => {
  const v = Math.max(0, Math.round(Number(m) || 0));
  if (v < 60) return `${v}m`;
  const h = Math.floor(v / 60);
  const r = v % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
};

// ---------------------------------------------------------------- task metadata
export const KIND_META = {
  custom: { label: 'Task', icon: ListTodo },
  review: { label: 'Card review', icon: Layers },
  gap: { label: 'Fix a gap', icon: Target },
  reading: { label: 'Reading', icon: BookOpen },
  practice: { label: 'Practice', icon: PenLine },
  revision: { label: 'Revision', icon: RotateCcw },
  past_paper: { label: 'Past paper', icon: FileText },
  mock: { label: 'Mock exam', icon: Timer },
};
export const KIND_OPTIONS = ['custom', 'reading', 'practice', 'review', 'revision', 'gap', 'past_paper'];
export const kindMeta = kind => KIND_META[kind] || KIND_META.custom;

export const PRIORITY_META = {
  1: { label: 'High', short: 'P1', tone: 'red' },
  2: { label: 'Medium', short: 'P2', tone: 'amber' },
  3: { label: 'Low', short: 'P3', tone: 'slate' },
};
export const STATUS_META = {
  todo: { label: 'To do' },
  in_progress: { label: 'In progress' },
  done: { label: 'Done' },
};
export const STATUSES = ['todo', 'in_progress', 'done'];

export const FALLBACK_SUBJECT_COLOR = '#94A3B8';

// ---------------------------------------------------------------- optimistic planner state
// Planner data shape: { days: [{date, capacityMinutes, plannedMinutes, doneMinutes, isBusy, tasks}], unscheduled, overdue, ... }

const mins = t => Number(t?.minutes) || 0;

export function findTask(data, id) {
  if (!data) return null;
  for (const d of data.days || []) {
    const t = d.tasks.find(x => x.id === id);
    if (t) return t;
  }
  return (data.overdue || []).find(t => t.id === id) || (data.unscheduled || []).find(t => t.id === id) || null;
}

export function removeTaskFrom(data, id) {
  if (!data) return data;
  const days = (data.days || []).map(d => {
    const had = d.tasks.find(t => t.id === id);
    if (!had) return d;
    return {
      ...d,
      tasks: d.tasks.filter(t => t.id !== id),
      plannedMinutes: Math.max(0, (d.plannedMinutes || 0) - mins(had)),
      doneMinutes: Math.max(0, (d.doneMinutes || 0) - (had.status === 'done' ? mins(had) : 0)),
    };
  });
  return {
    ...data,
    days,
    overdue: (data.overdue || []).filter(t => t.id !== id),
    unscheduled: (data.unscheduled || []).filter(t => t.id !== id),
  };
}

/** Put an (updated or new) task into the lists where the server would return it. */
export function placeTask(data, task, today = todayISO()) {
  if (!data) return data;
  const base = removeTaskFrom(data, task.id);
  const days = base.days.map(d => (d.date === task.scheduledDate
    ? {
      ...d,
      tasks: [...d.tasks, task],
      plannedMinutes: (d.plannedMinutes || 0) + mins(task),
      doneMinutes: (d.doneMinutes || 0) + (task.status === 'done' ? mins(task) : 0),
    }
    : d));
  const overdue = [...base.overdue];
  if (task.status !== 'done' && task.scheduledDate && task.scheduledDate < today) overdue.push(task);
  const unscheduled = [...base.unscheduled];
  if (!task.scheduledDate && task.status !== 'done') unscheduled.push(task);
  return { ...base, days, overdue, unscheduled };
}

/** Sort for display: unfinished first, then priority, then longest first. */
export const sortTasks = list => [...list].sort((a, b) =>
  (a.status === 'done') - (b.status === 'done') || (a.priority || 2) - (b.priority || 2) || mins(b) - mins(a));
