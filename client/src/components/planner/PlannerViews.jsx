// Week, month and board views of the planner. Pure presentation: data and handlers come from PlannerPage.
import React, { useRef, useState } from 'react';
import { Plus, GraduationCap, CalendarOff } from 'lucide-react';
import { cx } from '../ui';
import TaskCard from './TaskCard';
import {
  fmtDate, fmtMinutes, sortTasks, sameMonth, STATUSES, STATUS_META, todayISO,
} from './plannerUtils';

const BUSY_BG = 'bg-[repeating-linear-gradient(135deg,transparent,transparent_8px,rgba(148,163,184,0.14)_8px,rgba(148,163,184,0.14)_16px)]';

/** A drop target that is only active while a task is being dragged. */
export function DropZone({ as: Tag = 'div', active, onDropTask, className, overClassName, children, ...rest }) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const reset = () => { depth.current = 0; setOver(false); };
  const handlers = active ? {
    onDragOver: e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; },
    onDragEnter: e => { e.preventDefault(); depth.current += 1; setOver(true); },
    onDragLeave: () => { depth.current -= 1; if (depth.current <= 0) reset(); },
    onDrop: e => { e.preventDefault(); reset(); onDropTask(); },
  } : {};
  return (
    <Tag {...rest} {...handlers}
      className={cx(className, active && over && (overClassName || 'ring-2 ring-[#3555F5] ring-offset-2 ring-offset-white dark:ring-offset-slate-950'))}>
      {children}
    </Tag>
  );
}

export function CapacityBar({ planned = 0, capacity = 0, done = 0, compact = false }) {
  const over = planned > capacity;
  const pct = capacity > 0 ? Math.min(100, (planned / capacity) * 100) : planned > 0 ? 100 : 0;
  const donePct = capacity > 0 ? Math.min(100, (done / capacity) * 100) : 0;
  const label = capacity > 0
    ? `${fmtMinutes(planned)} planned of ${fmtMinutes(capacity)} capacity${over ? ' — over capacity' : ''}`
    : planned > 0 ? `${fmtMinutes(planned)} planned on a day with no capacity` : 'No study capacity';
  return (
    <div>
      <div className={cx('relative w-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800', compact ? 'h-1.5' : 'h-2')}
        role="meter" aria-valuemin={0} aria-valuemax={Math.max(capacity, 1)} aria-valuenow={planned} aria-label={label} title={label}>
        <div className={cx('absolute inset-y-0 left-0 rounded-full', over ? 'bg-rose-500' : 'bg-[#3555F5]/35 dark:bg-[#6d86ff]/40')} style={{ width: `${pct}%` }} />
        {!over && donePct > 0 && <div className="absolute inset-y-0 left-0 rounded-full bg-[#3555F5] dark:bg-[#6d86ff]" style={{ width: `${donePct}%` }} />}
      </div>
      {!compact && (
        <p className={cx('mt-1 text-[11px] font-medium', over ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400')}>
          {fmtMinutes(planned)} / {fmtMinutes(capacity)}{over && ' · over'}
        </p>
      )}
    </div>
  );
}

function ExamMarker({ exam, compact }) {
  return (
    <span title={`Exam: ${exam.name}`}
      className={cx('inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 font-bold max-w-full',
        compact ? 'px-1 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]')}>
      <GraduationCap className="w-3 h-3 shrink-0" aria-hidden />
      <span className={cx('truncate', compact && 'hidden lg:inline')}>{exam.name}</span>
      {compact && <span className="sr-only lg:hidden">Exam: {exam.name}</span>}
    </span>
  );
}

function DayColumn({ day, exams, ctx }) {
  const today = todayISO();
  const isToday = day.date === today;
  const isPast = day.date < today;
  const tasks = sortTasks(day.tasks);
  return (
    <DropZone as="section" active={Boolean(ctx.dragTask)} onDropTask={() => ctx.dropOnDate(day.date)}
      aria-label={`${fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}${day.isBusy ? ', busy day' : ''}`}
      className={cx('rounded-3xl border p-3 flex flex-col gap-2 min-w-0 transition-colors',
        isToday ? 'border-[#3555F5]/60 bg-[#3555F5]/[0.04] dark:bg-[#3555F5]/10' : 'border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900',
        day.isBusy && BUSY_BG,
        isPast && !isToday && 'opacity-80')}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={cx('text-[11px] font-bold uppercase tracking-wide', isToday ? 'text-[#3555F5]' : 'text-slate-400')}>
            {fmtDate(day.date, { weekday: 'short' })}{isToday && ' · Today'}
          </p>
          <p className="text-lg font-bold text-slate-900 dark:text-white leading-tight">{fmtDate(day.date, { day: 'numeric', month: 'short' })}</p>
        </div>
        <button type="button" onClick={() => ctx.addOn(day.date)}
          aria-label={`Add task on ${fmtDate(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}`}
          className="p-1.5 rounded-xl text-slate-400 hover:text-[#3555F5] hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
          <Plus className="w-4 h-4" aria-hidden />
        </button>
      </header>
      {(exams.length > 0 || day.isBusy) && (
        <div className="flex flex-wrap gap-1">
          {exams.map(ex => <ExamMarker key={ex.id} exam={ex} />)}
          {day.isBusy && (
            <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <CalendarOff className="w-3 h-3" aria-hidden />Busy day
            </span>
          )}
        </div>
      )}
      <CapacityBar planned={day.plannedMinutes} capacity={day.capacityMinutes} done={day.doneMinutes} />
      <div className="flex flex-col gap-2 min-h-[3rem]">
        {tasks.map(t => <TaskCard key={t.id} task={t} {...ctx.cardProps(t)} />)}
        {tasks.length === 0 && (
          <p className="text-[11px] text-slate-400 dark:text-slate-500 py-2 text-center">
            {ctx.dragTask ? 'Drop here' : day.isBusy ? 'Rest day' : 'Nothing planned'}
          </p>
        )}
      </div>
    </DropZone>
  );
}

export function WeekView({ days, examsByDate, ctx }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
      {days.map(d => <DayColumn key={d.date} day={d} exams={examsByDate[d.date] || []} ctx={ctx} />)}
    </div>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function MonthView({ days, anchor, examsByDate, ctx, onPickDay }) {
  const today = todayISO();
  return (
    <div className="rounded-3xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 sm:p-3">
      <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-1" aria-hidden>
        {WEEKDAYS.map(w => <div key={w} className="text-center text-[10px] sm:text-[11px] font-bold uppercase text-slate-400">{w}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {days.map(d => {
          const inMonth = sameMonth(d.date, anchor);
          const exams = examsByDate[d.date] || [];
          const open = d.tasks.filter(t => t.status !== 'done');
          const label = `${fmtDate(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${d.tasks.length} task${d.tasks.length === 1 ? '' : 's'}, ${fmtMinutes(d.plannedMinutes)} planned of ${fmtMinutes(d.capacityMinutes)}${exams.length ? `, exam: ${exams.map(e => e.name).join(', ')}` : ''}${d.isBusy ? ', busy day' : ''}. Open week.`;
          return (
            <DropZone key={d.date} active={Boolean(ctx.dragTask)} onDropTask={() => ctx.dropOnDate(d.date)}
              className={cx('rounded-xl sm:rounded-2xl border min-w-0',
                d.date === today ? 'border-[#3555F5]/70' : 'border-slate-100 dark:border-slate-800',
                d.isBusy && BUSY_BG, !inMonth && 'opacity-45')}>
              <button type="button" onClick={() => onPickDay(d.date)} aria-label={label}
                className="w-full h-full min-h-[4.25rem] sm:min-h-[6.5rem] text-left p-1 sm:p-2 flex flex-col gap-1 rounded-xl sm:rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
                <span className="flex items-center justify-between gap-1">
                  <span className={cx('text-xs sm:text-sm font-bold', d.date === today ? 'text-[#3555F5]' : 'text-slate-700 dark:text-slate-200')}>
                    {Number(d.date.slice(8, 10))}
                  </span>
                  {d.tasks.length > 0 && (
                    <span className="text-[10px] font-semibold text-slate-400 hidden sm:inline">{open.length}/{d.tasks.length}</span>
                  )}
                </span>
                {exams.slice(0, 1).map(ex => <ExamMarker key={ex.id} exam={ex} compact />)}
                <span className="mt-auto block">
                  <CapacityBar planned={d.plannedMinutes} capacity={d.capacityMinutes} done={d.doneMinutes} compact />
                </span>
                <span className="hidden lg:flex flex-col gap-0.5">
                  {sortTasks(d.tasks).slice(0, 2).map(t => (
                    <span key={t.id} className={cx('text-[10px] leading-tight truncate text-slate-500 dark:text-slate-400', t.status === 'done' && 'line-through')}>{t.title}</span>
                  ))}
                  {d.tasks.length > 2 && <span className="text-[10px] text-slate-400">+{d.tasks.length - 2} more</span>}
                </span>
              </button>
            </DropZone>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-slate-400 px-1">Bars show planned minutes against daily capacity (red = over). Select a day to open its week; drag a task onto a day to move it.</p>
    </div>
  );
}

const BOARD_TONE = {
  todo: 'bg-slate-400',
  in_progress: 'bg-[#3555F5]',
  done: 'bg-emerald-500',
};

export function BoardView({ tasks, ctx }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {STATUSES.map(status => {
        const col = tasks.filter(t => t.status === status)
          .sort((a, b) => String(a.scheduledDate || '').localeCompare(String(b.scheduledDate || '')) || (a.priority || 2) - (b.priority || 2));
        const minutes = col.reduce((s, t) => s + (Number(t.minutes) || 0), 0);
        return (
          <DropZone key={status} as="section" active={Boolean(ctx.dragTask)} onDropTask={() => ctx.dropOnStatus(status)}
            aria-label={`${STATUS_META[status].label}: ${col.length} task${col.length === 1 ? "" : "s"}`}
            className="rounded-3xl border border-slate-200/70 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 flex flex-col gap-2 min-h-[10rem]">
            <header className="flex items-center justify-between gap-2 px-1">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
                <span className={cx('w-2 h-2 rounded-full', BOARD_TONE[status])} aria-hidden />
                {STATUS_META[status].label}
                <span className="text-xs font-semibold text-slate-400">{col.length}</span>
              </h3>
              <span className="text-[11px] text-slate-400">{fmtMinutes(minutes)}</span>
            </header>
            {col.map(t => <TaskCard key={t.id} task={t} showDate {...ctx.cardProps(t)} />)}
            {col.length === 0 && (
              <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">
                {ctx.dragTask ? 'Drop here' : 'No tasks'}
              </p>
            )}
          </DropZone>
        );
      })}
    </div>
  );
}
