import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, ArrowRight, Zap, LineChart } from 'lucide-react';
import { forecast as forecastApi } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { Card, Button, EmptyState, Skeleton, ProgressBar } from '../ui';
import { fmtDate, fmtMinutes, parseISO } from '../planner/plannerUtils';

const score = v => (v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));

/** Hours/minutes until local midnight at the start of the exam day, refreshed each minute. */
function useCountdown(examDate) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);
  if (!examDate) return null;
  const ms = parseISO(examDate).getTime() - now;
  if (ms <= 0) return null;
  const totalMin = Math.floor(ms / 60000);
  return { days: Math.floor(totalMin / 1440), hours: Math.floor((totalMin % 1440) / 60), minutes: totalMin % 60 };
}

export default function NextExamCard({ exam, forecast, onAddExam }) {
  const countdown = useCountdown(exam?.examDate);
  const full = useAsync(() => (exam ? forecastApi({ examId: exam.id }) : Promise.resolve(null)), [exam?.id]);

  if (!exam) {
    return (
      <Card className="p-2">
        <EmptyState icon={GraduationCap} title="No exam on the calendar"
          description="Add your next exam and Learnify will plan your days towards it and forecast your score."
          action={<Button icon={GraduationCap} onClick={onAddExam}>Add exam</Button>} />
      </Card>
    );
  }

  const today = score(full.data?.today ?? forecast?.today);
  const examDay = score(full.data?.examDay ?? forecast?.examDay);
  const noStudy = score(full.data?.examDayNoStudy);
  const actions = full.data?.actions || [];
  const daysLeft = exam.daysLeft ?? countdown?.days ?? 0;

  return (
    <Card className="p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <GraduationCap className="w-4 h-4 text-[#3555F5]" aria-hidden />Next exam
          </p>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">{exam.name}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{fmtDate(exam.examDate, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="text-right shrink-0" aria-label={daysLeft === 0 ? 'Exam is today' : `${daysLeft} days left`}>
          <p className="text-4xl font-extrabold text-[#3555F5] leading-none">{daysLeft <= 0 ? 'Today' : daysLeft}</p>
          {daysLeft > 0 && <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1">day{daysLeft === 1 ? '' : 's'} left</p>}
          {countdown && countdown.days < 2 && (
            <p className="text-[11px] text-slate-400 mt-0.5">{countdown.days * 24 + countdown.hours}h {countdown.minutes}m to go</p>
          )}
        </div>
      </div>

      {today != null || examDay != null ? (
        <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
          <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">Forecast score</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">If the exam were today</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white">{today ?? '–'}<span className="text-sm text-slate-400">%</span></p>
              <ProgressBar value={today ?? 0} color="#94A3B8" label="Forecast score today" />
            </div>
            <div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">On exam day, following the plan</p>
              <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">{examDay ?? '–'}<span className="text-sm text-slate-400">%</span></p>
              <ProgressBar value={examDay ?? 0} color="#10B981" label="Forecast score on exam day" />
            </div>
          </div>
          {noStudy != null && <p className="text-[11px] text-slate-500 dark:text-slate-400">Without more study: {noStudy}% (forgetting included).</p>}
        </div>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">Practise a few questions so Learnify can forecast your score.</p>
      )}

      <div>
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2 flex items-center gap-1.5">
          <Zap className="w-3.5 h-3.5 text-amber-500" aria-hidden />Best next moves
        </p>
        {full.loading && !full.data ? (
          <div className="space-y-2"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
        ) : full.error ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Couldn't load suggestions. <button type="button" className="font-semibold text-[#3555F5] hover:underline" onClick={full.reload}>Retry</button>
          </p>
        ) : actions.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">No suggestions yet — they appear once your materials have concepts.</p>
        ) : (
          <ul className="space-y-2">
            {actions.map(a => (
              <li key={a.conceptId ?? a.label} className="flex items-center gap-2 rounded-xl border border-slate-100 dark:border-slate-800 px-3 py-2">
                <div className="min-w-0 flex-1">
                  {a.conceptId
                    ? <Link to={`/graph?concept=${a.conceptId}`} className="text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-[#3555F5] hover:underline block truncate">{a.label}</Link>
                    : <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 block truncate">{a.label}</span>}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {a.gain != null && `+${Number(a.gain).toFixed(1)} pts`}{a.gain != null && a.minutes != null && ' in '}{a.minutes != null && `~${fmtMinutes(a.minutes)}`}
                  </p>
                </div>
                {a.conceptId && (
                  <Link to={`/practice?tab=quiz&concept=${a.conceptId}`}
                    className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#3555F5] hover:underline px-2 py-1 rounded-lg">
                    Practise<ArrowRight className="w-3.5 h-3.5" aria-hidden />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <Link to="/analytics" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3555F5] hover:underline">
        <LineChart className="w-3.5 h-3.5" aria-hidden />Full forecast and analytics
      </Link>
    </Card>
  );
}
