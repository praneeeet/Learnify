import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays, CalendarRange, SquareKanban, ChevronLeft, ChevronRight, Sparkles, Shuffle, CalendarPlus,
  Plus, AlertTriangle, Inbox, GraduationCap, X, Settings2,
} from 'lucide-react';
import { planner as plannerApi, tasks as tasksApi, exams as examsApi, subjects as subjectsApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import {
  PageHeader, Card, Button, Tabs, Select, Skeleton, ErrorState, EmptyState, ConfirmDialog, Badge, cx,
} from '../components/ui';
import TaskModal from '../components/planner/TaskModal';
import MoveDialog from '../components/planner/MoveDialog';
import ExamModal from '../components/planner/ExamModal';
import TaskCard from '../components/planner/TaskCard';
import PrioritiesPanel from '../components/planner/PrioritiesPanel';
import { WeekView, MonthView, BoardView, DropZone } from '../components/planner/PlannerViews';
import { useStartFocus } from '../components/planner/useStartFocus';
import {
  todayISO, addDays, startOfWeek, startOfMonth, addMonths, monthGridRange, fmtDate, fmtMinutes, parseISO,
  placeTask, removeTaskFrom, sortTasks, FALLBACK_SUBJECT_COLOR,
} from '../components/planner/plannerUtils';

const VIEWS = [
  { value: 'week', label: 'Week', icon: CalendarDays },
  { value: 'month', label: 'Month', icon: CalendarRange },
  { value: 'board', label: 'Board', icon: SquareKanban },
];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const isISO = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

function rangeFor(view, anchor, boardRange) {
  if (view === 'month') return monthGridRange(anchor);
  if (view === 'board' && boardRange === 'month') {
    const from = startOfMonth(anchor);
    return { from, to: addDays(addMonths(anchor, 1), -1) };
  }
  const from = startOfWeek(anchor);
  return { from, to: addDays(from, 6) };
}

function rangeLabel(view, anchor, boardRange, from, to) {
  if (view === 'month' || (view === 'board' && boardRange === 'month')) {
    return parseISO(anchor).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${fmtDate(from, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} – ${fmtDate(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export default function PlannerPage() {
  const toast = useToast();
  const { applyXp } = useAuth();
  const startFocus = useStartFocus();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(v => v.value === params.get('view')) ? params.get('view') : 'week';
  const anchor = isISO(params.get('date')) ? params.get('date') : todayISO();
  const [boardRange, setBoardRange] = useState('week');
  const { from, to } = rangeFor(view, anchor, boardRange);
  const key = `${from}_${to}`;

  const setNav = useCallback((nextView, nextDate) => {
    setParams(p => {
      const n = new URLSearchParams(p);
      n.set('view', nextView);
      if (nextDate && nextDate !== todayISO()) n.set('date', nextDate); else n.delete('date');
      return n;
    }, { replace: true });
  }, [setParams]);

  const plan = useAsync(async () => ({ ...(await plannerApi.get({ from, to })), key }), [from, to]);
  const subjectsQ = useAsync(() => subjectsApi.list(), []);
  const examsQ = useAsync(() => examsApi.list(), []);
  const subjects = subjectsQ.data?.subjects || [];
  const allExams = examsQ.data?.exams || [];

  const [examId, setExamId] = useState('');
  useEffect(() => {
    if (examId || !allExams.length) return;
    const today = todayISO();
    const next = allExams.find(e => e.examDate >= today) || allExams[allExams.length - 1];
    setExamId(String(next.id));
  }, [allExams, examId]);

  const data = plan.data?.key === key ? plan.data : null;
  const [dragTask, setDragTask] = useState(null);
  const [editing, setEditing] = useState(null); // { task, defaults }
  const [moving, setMoving] = useState(null);
  const [examModal, setExamModal] = useState(false);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [rebalancing, setRebalancing] = useState(false);
  const [notice, setNotice] = useState('');
  // Stable close handlers: the shared Modal re-focuses its first field whenever onClose changes identity
  const closeEditor = useCallback(() => setEditing(null), []);
  const closeMove = useCallback(() => setMoving(null), []);
  const closeExamModal = useCallback(() => setExamModal(false), []);
  const cancelGenerate = useCallback(() => setConfirmGenerate(false), []);

  const colorOf = useMemo(() => {
    const map = new Map(subjects.map(s => [s.id, s.color]));
    return id => map.get(id) || FALLBACK_SUBJECT_COLOR;
  }, [subjects]);

  const examsByDate = useMemo(() => {
    const byId = new Map();
    for (const e of [...allExams, ...(data?.exams || [])]) byId.set(e.id, e);
    const out = {};
    for (const e of byId.values()) (out[e.examDate] ||= []).push(e);
    return out;
  }, [allExams, data?.exams]);

  // ------------------------------------------------------------ task mutations (optimistic with rollback)
  const { setData: setPlanData, reload: refresh } = plan;

  const moveTask = useCallback(async (task, patch) => {
    const changed = Object.entries(patch).some(([k, v]) => (task[k] ?? null) !== (v ?? null));
    if (!changed) return;
    const optimistic = { ...task, ...patch };
    if (patch.status === 'done' && task.status !== 'done') optimistic.completedAt = new Date().toISOString();
    if (patch.status && patch.status !== 'done') optimistic.completedAt = null;
    setPlanData(d => placeTask(d, optimistic));
    try {
      const res = await tasksApi.update(task.id, patch);
      applyXp(res.xp);
      if (res.task) setPlanData(d => placeTask(d, res.task));
      refresh();
    } catch (err) {
      setPlanData(d => placeTask(d, task)); // roll back this task only
      toast.error(`Couldn't update "${task.title}": ${err.message}`);
    }
  }, [setPlanData, applyXp, refresh, toast]);

  const toggleDone = useCallback(task => moveTask(task, { status: task.status === 'done' ? 'todo' : 'done' }), [moveTask]);

  const dnd = useMemo(() => ({
    // Defer the state change so re-rendering doesn't cancel the native drag in some browsers
    onDragStart: t => setTimeout(() => setDragTask(t), 0),
    onDragEnd: () => setTimeout(() => setDragTask(null), 0),
  }), []);

  const ctx = {
    dragTask,
    dropOnDate: date => { if (dragTask) moveTask(dragTask, { scheduledDate: date }); setDragTask(null); },
    dropOnStatus: status => { if (dragTask) moveTask(dragTask, { status }); setDragTask(null); },
    addOn: date => setEditing({ task: null, defaults: { scheduledDate: date } }),
    cardProps: t => ({
      color: colorOf(t.subjectId),
      onOpen: task => setEditing({ task }),
      onToggleDone: toggleDone,
      onMove: setMoving,
      onStartFocus: startFocus,
      dnd,
      dragging: dragTask?.id === t.id,
    }),
  };

  // ------------------------------------------------------------ toolbar actions
  const generate = async () => {
    setGenerating(true);
    try {
      const res = await plannerApi.generate({ examId: examId ? Number(examId) : undefined });
      const msg = `Plan generated: ${res.created ?? 0} task${res.created === 1 ? '' : 's'} created, ${res.removed ?? 0} old auto-planned task${res.removed === 1 ? '' : 's'} removed.`;
      toast.success(msg);
      setNotice(msg);
      setConfirmGenerate(false);
      refresh();
    } catch (err) {
      toast.error(err);
    } finally {
      setGenerating(false);
    }
  };

  const rebalance = async () => {
    setRebalancing(true);
    try {
      const { moved = 0 } = await plannerApi.rebalance();
      const msg = moved
        ? `Moved ${moved} missed task${moved === 1 ? '' : 's'} to the next days with free time.`
        : 'Nothing to rebalance — no missed tasks.';
      toast.success(msg);
      setNotice(msg);
      refresh();
    } catch (err) {
      toast.error(err);
    } finally {
      setRebalancing(false);
    }
  };

  const step = dir => {
    if (view === 'month' || (view === 'board' && boardRange === 'month')) setNav(view, addMonths(anchor, dir));
    else setNav(view, addDays(anchor, dir * 7));
  };

  // ------------------------------------------------------------ derived
  const days = data?.days || [];
  const rangeTasks = useMemo(() => {
    const seen = new Map();
    for (const d of days) for (const t of d.tasks) seen.set(t.id, t);
    return [...seen.values()];
  }, [days]);
  const visibleDays = view === 'month' ? days.filter(d => d.date.slice(0, 7) === anchor.slice(0, 7)) : days;
  const totals = visibleDays.reduce((a, d) => ({
    planned: a.planned + (d.plannedMinutes || 0),
    capacity: a.capacity + (d.capacityMinutes || 0),
    done: a.done + (d.doneMinutes || 0),
    over: a.over + ((d.plannedMinutes || 0) > (d.capacityMinutes || 0) ? 1 : 0),
  }), { planned: 0, capacity: 0, done: 0, over: 0 });
  const overdue = sortTasks(data?.overdue || []);
  const unscheduled = sortTasks(data?.unscheduled || []);
  const settings = data?.settings;
  const selectedExam = allExams.find(e => String(e.id) === String(examId));
  const nothingPlanned = data && rangeTasks.length === 0 && overdue.length === 0 && unscheduled.length === 0;

  return (
    <div className="space-y-5 pb-12">
      <PageHeader title="Planner" icon={CalendarDays}
        subtitle={selectedExam
          ? `Working towards ${selectedExam.name} on ${fmtDate(selectedExam.examDate, { weekday: 'short', day: 'numeric', month: 'long' })}${selectedExam.daysLeft != null && selectedExam.daysLeft >= 0 ? ` · ${selectedExam.daysLeft} day${selectedExam.daysLeft === 1 ? '' : 's'} left` : ''}`
          : 'Plan your study days around your exams and daily capacity.'}
        actions={<>
          <Button variant="secondary" icon={GraduationCap} onClick={() => setExamModal(true)}>Add exam</Button>
          <Button icon={Plus} onClick={() => setEditing({ task: null, defaults: { scheduledDate: view === 'week' && anchor !== todayISO() ? from : todayISO() } })}>Add task</Button>
        </>} />

      {/* Toolbar */}
      <Card className="p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-end gap-3">
          <div className="flex-1 min-w-0">
            {allExams.length > 0
              ? <label htmlFor="planner-exam" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Exam</label>
              : <p className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Exam</p>}
            {examsQ.loading && !examsQ.data ? <Skeleton className="h-9" /> : allExams.length ? (
              <Select id="planner-exam" value={examId} onChange={e => setExamId(e.target.value)}>
                {allExams.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.name} — {fmtDate(e.examDate, { day: 'numeric', month: 'short', year: 'numeric' })}{e.daysLeft < 0 ? ' (past)' : ''}
                  </option>
                ))}
              </Select>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
                No exams yet. <button type="button" className="font-semibold text-[#3555F5] hover:underline" onClick={() => setExamModal(true)}>Add your first exam</button> to plan towards it.
              </p>
            )}
            {examsQ.error && <p className="text-xs text-rose-600 mt-1">Couldn't load exams: {examsQ.error.message} <button type="button" className="underline" onClick={examsQ.reload}>Retry</button></p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={Sparkles} onClick={() => setConfirmGenerate(true)} loading={generating}>Generate plan</Button>
            <Button variant="secondary" icon={Shuffle} onClick={rebalance} loading={rebalancing}>Rebalance missed tasks</Button>
            <a href={plannerApi.icsUrl()} download="learnify-plan.ics"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm rounded-xl font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 dark:border-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
              <CalendarPlus className="w-4 h-4" aria-hidden />Add to calendar
            </a>
          </div>
        </div>
        {notice && (
          <div role="status" className="flex items-start gap-2 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
            <span className="flex-1">{notice}</span>
            <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="opacity-70 hover:opacity-100"><X className="w-4 h-4" aria-hidden /></button>
          </div>
        )}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Tabs tabs={VIEWS} value={view} onChange={v => setNav(v, anchor)} />
            {view === 'board' && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Range
                <Select value={boardRange} onChange={e => setBoardRange(e.target.value)} className="!w-auto !py-1.5">
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </Select>
              </label>
            )}
          </div>
          <div className="flex items-center gap-1 sm:gap-2 md:pt-2">
            <Button size="sm" variant="secondary" icon={ChevronLeft} onClick={() => step(-1)} aria-label="Previous">
              <span className="sr-only sm:not-sr-only">Prev</span>
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setNav(view, todayISO())}>Today</Button>
            <Button size="sm" variant="secondary" onClick={() => step(1)} aria-label="Next">
              <span className="sr-only sm:not-sr-only">Next</span><ChevronRight className="w-4 h-4" aria-hidden />
            </Button>
            <h2 className="ml-1 text-sm sm:text-base font-bold text-slate-900 dark:text-white whitespace-nowrap" aria-live="polite">
              {rangeLabel(view, anchor, boardRange, from, to)}
            </h2>
          </div>
        </div>
        {data && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span><strong className="text-slate-800 dark:text-slate-100">{fmtMinutes(totals.planned)}</strong> planned of {fmtMinutes(totals.capacity)} capacity</span>
            <span><strong className="text-emerald-700 dark:text-emerald-400">{fmtMinutes(totals.done)}</strong> done</span>
            {totals.over > 0 && <Badge tone="red"><AlertTriangle className="w-3 h-3" aria-hidden />{totals.over} day{totals.over === 1 ? '' : 's'} over capacity</Badge>}
            {settings && (
              <span className="inline-flex items-center gap-1">
                {settings.dailyHours} h/day
                {settings.busyWeekdays?.length > 0 && ` · busy ${settings.busyWeekdays.map(d => WEEKDAY_NAMES[d] ?? d).join(', ')}`}
                <Link to="/settings" className="inline-flex items-center gap-0.5 text-[#3555F5] hover:underline ml-1"><Settings2 className="w-3 h-3" aria-hidden />Change</Link>
              </span>
            )}
            {plan.loading && <span className="text-slate-400" role="status">Updating…</span>}
          </div>
        )}
      </Card>

      {nothingPlanned && (
        <Card className="p-2">
          <EmptyState icon={Sparkles} title="Nothing planned here yet"
            description={allExams.length
              ? 'Generate a plan to fill your days with reviews, gap fixes and high-value topics up to your exam — or add your own tasks.'
              : 'Add an exam first, then generate a plan that fits your daily capacity. You can also add your own tasks.'}
            action={<div className="flex flex-wrap justify-center gap-2">
              {!allExams.length && <Button variant="secondary" icon={GraduationCap} onClick={() => setExamModal(true)}>Add exam</Button>}
              <Button icon={Sparkles} onClick={() => setConfirmGenerate(true)}>Generate plan</Button>
              <Button variant="secondary" icon={Plus} onClick={() => setEditing({ task: null, defaults: { scheduledDate: todayISO() } })}>Add task</Button>
            </div>} />
        </Card>
      )}

      {/* Main view */}
      {!data && plan.error ? (
        <ErrorState error={plan.error} onRetry={plan.reload} />
      ) : !data ? (
        <PlannerSkeleton view={view} />
      ) : (
        <>
          {plan.error && <ErrorState error={plan.error} onRetry={plan.reload} />}
          {view === 'week' && <WeekView days={days} examsByDate={examsByDate} ctx={ctx} />}
          {view === 'month' && <MonthView days={days} anchor={anchor} examsByDate={examsByDate} ctx={ctx} onPickDay={d => setNav('week', d)} />}
          {view === 'board' && <BoardView tasks={rangeTasks} ctx={ctx} />}
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            Tip: drag tasks between days or columns, or use the <span className="font-semibold">Move</span> button on a task.
          </p>
        </>
      )}

      {/* Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2 order-2 lg:order-1">
          <PrioritiesPanel examId={examId ? Number(examId) : null} subjects={subjects}
            onTaskCreated={task => { setPlanData(d => placeTask(d, task)); refresh(); }} />
        </div>
        <div className="space-y-5 order-1 lg:order-2">
          <TaskListPanel title="Overdue" icon={AlertTriangle} tone="text-rose-600" tasks={overdue} loading={!data && !plan.error}
            empty="No missed tasks. Nice." ctx={ctx}
            action={overdue.length > 0 && <Button size="xs" variant="secondary" icon={Shuffle} loading={rebalancing} onClick={rebalance}>Rebalance</Button>} />
          <DropZone active={Boolean(dragTask) && Boolean(dragTask?.scheduledDate)}
            onDropTask={() => { if (dragTask) moveTask(dragTask, { scheduledDate: null }); setDragTask(null); }}
            className="rounded-3xl">
            <TaskListPanel title="Unscheduled" icon={Inbox} tone="text-slate-500" tasks={unscheduled} loading={!data && !plan.error}
              empty={dragTask ? 'Drop here to unschedule' : 'Every task has a day.'} ctx={ctx} />
          </DropZone>
        </div>
      </div>

      <TaskModal open={Boolean(editing)} task={editing?.task} defaults={editing?.defaults} subjects={subjects}
        onClose={closeEditor} onStartFocus={startFocus}
        onSaved={task => { setPlanData(d => placeTask(d, task)); refresh(); }}
        onDeleted={id => { setPlanData(d => removeTaskFrom(d, id)); refresh(); }} />
      <MoveDialog open={Boolean(moving)} task={moving} onClose={closeMove} onMove={moveTask} />
      <ExamModal open={examModal} subjects={subjects} onClose={closeExamModal}
        onCreated={exam => { examsQ.setData(d => ({ exams: [...(d?.exams || []), exam].sort((a, b) => a.examDate.localeCompare(b.examDate)) })); setExamId(String(exam.id)); }} />
      <ConfirmDialog open={confirmGenerate} title="Generate a new plan?" variant="primary" confirmLabel="Generate plan"
        loading={generating} onCancel={cancelGenerate} onConfirm={generate}
        message={`Learnify will replace all future auto-planned tasks that aren't done yet and rebuild the plan${selectedExam ? ` up to ${selectedExam.name} (${fmtDate(selectedExam.examDate)})` : ''}. Tasks you added yourself stay where they are.`} />
    </div>
  );
}

function TaskListPanel({ title, icon: Icon, tone, tasks, loading, empty, ctx, action }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 text-sm">
          <Icon className={cx('w-4 h-4', tone)} aria-hidden />{title}
          {!loading && <span className="text-xs font-semibold text-slate-400">{tasks.length}</span>}
        </h2>
        {action}
      </div>
      {loading ? (
        <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
      ) : tasks.length === 0 ? (
        <p className="text-xs text-slate-400 dark:text-slate-500 py-2">{empty}</p>
      ) : (
        <div className="space-y-2 max-h-[22rem] overflow-y-auto pr-1">
          {tasks.map(t => <TaskCard key={t.id} task={t} showDate {...ctx.cardProps(t)} />)}
        </div>
      )}
    </Card>
  );
}

function PlannerSkeleton({ view }) {
  if (view === 'month') return <Skeleton className="h-[28rem] rounded-3xl" />;
  if (view === 'board') {
    return <div className="grid grid-cols-1 md:grid-cols-3 gap-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-64 rounded-3xl" />)}</div>;
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3" role="status" aria-label="Loading plan">
      {Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-56 rounded-3xl" />)}
    </div>
  );
}
