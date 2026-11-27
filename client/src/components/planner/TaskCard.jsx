import React from 'react';
import { Circle, CheckCircle2, Play, ArrowRightLeft, GripVertical, CircleDot } from 'lucide-react';
import { cx } from '../ui';
import { kindMeta, PRIORITY_META, fmtMinutes, fmtDate, FALLBACK_SUBJECT_COLOR } from './plannerUtils';

const PRIORITY_CLS = {
  1: 'text-rose-700 bg-rose-100 dark:text-rose-300 dark:bg-rose-950',
  2: 'text-amber-800 bg-amber-100 dark:text-amber-300 dark:bg-amber-950',
  3: 'text-slate-600 bg-slate-100 dark:text-slate-300 dark:bg-slate-800',
};

/**
 * Draggable task chip used in week / month / board / side panels.
 * dnd: { onDragStart(task), onDragEnd() } — HTML5 drag and drop.
 */
export default function TaskCard({ task, color, onOpen, onToggleDone, onMove, onStartFocus, dnd, showDate = false, dragging = false }) {
  const done = task.status === 'done';
  const inProgress = task.status === 'in_progress';
  const { icon: KindIcon, label: kindLabel } = kindMeta(task.kind);
  const pr = PRIORITY_META[task.priority] || PRIORITY_META[2];
  const subjectColor = color || FALLBACK_SUBJECT_COLOR;

  return (
    <div
      draggable={Boolean(dnd)}
      onDragStart={dnd ? e => {
        e.dataTransfer.setData('text/plain', String(task.id));
        e.dataTransfer.effectAllowed = 'move';
        dnd.onDragStart(task);
      } : undefined}
      onDragEnd={dnd ? () => dnd.onDragEnd() : undefined}
      className={cx(
        'group relative rounded-2xl border bg-white dark:bg-slate-900 pl-3 pr-2 py-2 shadow-sm transition',
        'border-slate-200/80 dark:border-slate-700/80 hover:border-slate-300 dark:hover:border-slate-600',
        dnd && 'cursor-grab active:cursor-grabbing',
        dragging && 'opacity-40',
        done && 'opacity-70',
      )}
    >
      <span aria-hidden className="absolute left-0 top-2 bottom-2 w-1 rounded-full" style={{ backgroundColor: subjectColor }} />
      <div className="flex items-start gap-1.5">
        {onToggleDone && (
          <button type="button" onClick={() => onToggleDone(task)}
            aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
            className="mt-0.5 shrink-0 rounded-full text-slate-400 hover:text-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
            {done ? <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden />
              : inProgress ? <CircleDot className="w-4 h-4 text-[#3555F5]" aria-hidden />
                : <Circle className="w-4 h-4" aria-hidden />}
          </button>
        )}
        <button type="button" onClick={() => onOpen?.(task)}
          className="flex-1 min-w-0 text-left rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
          <span className={cx('block text-xs font-semibold leading-snug text-slate-800 dark:text-slate-100 line-clamp-2 break-words',
            done && 'line-through text-slate-400 dark:text-slate-500')}>
            {task.title}
          </span>
          {task.conceptLabel && (
            <span className="block text-[11px] text-violet-700 dark:text-violet-300 truncate mt-0.5" title={task.conceptLabel}>
              {task.conceptLabel}
            </span>
          )}
        </button>
        {dnd && <GripVertical className="w-3.5 h-3.5 mt-0.5 text-slate-300 dark:text-slate-600 shrink-0 hidden sm:block" aria-hidden />}
      </div>
      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400" title={kindLabel}>
          <KindIcon className="w-3.5 h-3.5" aria-hidden />
          <span className="sr-only">{kindLabel},</span>
          {fmtMinutes(task.minutes)}
        </span>
        <span className={cx('text-[10px] font-bold px-1.5 rounded-full', PRIORITY_CLS[task.priority] || PRIORITY_CLS[2])} title={`${pr.label} priority`}>
          {pr.short}<span className="sr-only"> {pr.label} priority</span>
        </span>
        {showDate && (
          <span className="text-[11px] text-slate-400 dark:text-slate-500">{task.scheduledDate ? fmtDate(task.scheduledDate, { day: 'numeric', month: 'short' }) : 'No date'}</span>
        )}
        {task.subjectName && (
          <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate max-w-[8rem]" title={task.subjectName}>{task.subjectName}</span>
        )}
        <span className="ml-auto flex items-center">
          {onStartFocus && !done && (
            <button type="button" onClick={() => onStartFocus(task)} aria-label={`Start focus on "${task.title}"`} title="Start focus"
              className="p-1 rounded-lg text-slate-400 hover:text-[#3555F5] hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
              <Play className="w-3.5 h-3.5" aria-hidden />
            </button>
          )}
          {onMove && (
            <button type="button" onClick={() => onMove(task)} aria-label={`Move "${task.title}" to another day or status`} title="Move to…"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
              <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden />
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
