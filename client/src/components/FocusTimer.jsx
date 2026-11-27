import React, { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, Pause, RotateCcw, SkipForward, X, Volume2, VolumeX, Coffee, Timer, Loader2 } from 'lucide-react';
import { useTimer } from '../context/TimerContext';
import { useDismiss } from './layout/useDismiss';
import { cx } from './ui';

function Ring({ progress, phase, size = 132, stroke = 10, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-slate-100 dark:stroke-slate-800" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          stroke={phase === 'break' ? '#10B981' : '#3555F5'} strokeDasharray={c} strokeDashoffset={c * (1 - progress)}
          style={{ transition: 'stroke-dashoffset 0.5s linear' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

/** Compact Pomodoro control for the top bar: play/pause + remaining time; clicking the time opens the full controls. */
export default function FocusTimer() {
  const t = useTimer();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, [wrapRef], triggerRef);

  const isBreak = t.phase === 'break';
  const phaseLabel = isBreak ? 'Break' : 'Focus';
  const primaryLabel = t.isRunning ? 'Pause' : t.isPaused ? 'Resume' : isBreak ? 'Start break' : 'Start focus';

  return (
    <div ref={wrapRef} className="relative">
      <div className={cx(
        'flex items-center gap-0.5 rounded-full pl-1 pr-1 py-1 border shadow-sm text-xs font-semibold',
        isBreak
          ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900'
          : 'bg-white border-slate-200/80 dark:bg-slate-900 dark:border-slate-700',
      )}>
        <button type="button" onClick={t.toggle} aria-label={`${primaryLabel} timer`} title={primaryLabel}
          className={cx('w-7 h-7 rounded-full flex items-center justify-center text-white shadow-sm transition-colors',
            t.isRunning ? 'bg-rose-500 hover:bg-rose-600' : isBreak ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#3555F5] hover:bg-[#2542D0]')}>
          {t.isRunning ? <Pause className="w-3.5 h-3.5" aria-hidden /> : <Play className="w-3.5 h-3.5 ml-0.5" aria-hidden />}
        </button>
        <button ref={triggerRef} type="button" onClick={() => setOpen(o => !o)} aria-haspopup="dialog" aria-expanded={open}
          aria-label={`${phaseLabel} timer, ${t.display} left${t.isPaused ? ', paused' : ''}. Open timer controls`}
          className="px-2 py-1 rounded-full flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
          {isBreak ? <Coffee className="w-3.5 h-3.5 text-emerald-600" aria-hidden /> : <Timer className="w-3.5 h-3.5 text-slate-400" aria-hidden />}
          <span className={cx('tabular-nums font-bold', t.isPaused ? 'text-slate-400' : 'text-slate-800 dark:text-slate-100')}>{t.display}</span>
          {t.saving && <Loader2 className="w-3 h-3 animate-spin text-slate-400" aria-label="Saving session" />}
        </button>
      </div>

      {open && (
        <div role="dialog" aria-label="Focus timer"
          className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 z-50 bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-100 dark:border-slate-800 p-5 animate-pop-in">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              {isBreak ? <Coffee className="w-4 h-4 text-emerald-600" aria-hidden /> : <Timer className="w-4 h-4 text-[#3555F5]" aria-hidden />}
              {phaseLabel}{t.isPaused ? ' · paused' : t.isIdle ? ' · ready' : ''}
            </p>
            <button type="button" onClick={() => t.setSound(!t.sound)} aria-pressed={t.sound}
              aria-label={t.sound ? 'Turn end-of-block sound off' : 'Turn end-of-block sound on'} title={t.sound ? 'Sound on' : 'Sound off'}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800">
              {t.sound ? <Volume2 className="w-4 h-4" aria-hidden /> : <VolumeX className="w-4 h-4" aria-hidden />}
            </button>
          </div>

          <Ring progress={t.progress} phase={t.phase}>
            <span className="text-3xl font-extrabold tabular-nums text-slate-900 dark:text-white" aria-live="off">{t.display}</span>
            <span className="text-[11px] text-slate-400 font-medium mt-0.5">
              of {Math.round(t.durationMs / 60000)} min
            </span>
          </Ring>

          {t.link?.title && (
            <div className="mt-4 flex items-center gap-2 rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/70 px-3 py-2">
              <p className="flex-1 min-w-0 text-xs text-slate-600 dark:text-slate-300">
                <span className="text-slate-400">Working on </span>
                <span className="font-semibold truncate">{t.link.title}</span>
              </p>
              <button type="button" onClick={t.clearLink} aria-label="Unlink task from timer"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white">
                <X className="w-3.5 h-3.5" aria-hidden />
              </button>
            </div>
          )}

          <div className="mt-4 grid grid-cols-3 gap-2">
            <button type="button" onClick={t.toggle}
              className={cx('col-span-3 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-semibold text-white shadow-sm',
                t.isRunning ? 'bg-rose-500 hover:bg-rose-600' : isBreak ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#3555F5] hover:bg-[#2542D0]')}>
              {t.isRunning ? <Pause className="w-4 h-4" aria-hidden /> : <Play className="w-4 h-4" aria-hidden />}
              {primaryLabel}
            </button>
            <button type="button" onClick={t.reset} disabled={t.isIdle && !isBreak}
              className="col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden /> Reset
            </button>
            <button type="button" onClick={t.skip}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
              <SkipForward className="w-3.5 h-3.5" aria-hidden /> {isBreak ? 'Skip break' : 'End focus, start break'}
            </button>
          </div>

          <p className="mt-4 text-[11px] text-slate-400 leading-relaxed">
            {t.focusMinutes} min focus · {t.breakMinutes} min break. Focus blocks of 10+ minutes earn XP.{' '}
            <Link to="/settings#preferences" onClick={close} className="font-semibold text-[#3555F5] hover:underline">Change lengths</Link>
          </p>
        </div>
      )}
    </div>
  );
}
