import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Clock, Layers, Target, Zap, GraduationCap, TrendingUp, ArrowRight } from 'lucide-react';
import { analytics as analyticsApi, forecast as forecastApi, exams as examsApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import {
  PageHeader, Card, Tabs, Select, Skeleton, ErrorState, EmptyState, StatCard, ProgressBar, masteryTone,
} from '../components/ui';
import {
  ChartCard, DailyBarChart, AccuracyLineChart, MasteryBarChart, CalibrationChart, shortDate, weekLabel, fmtNumber,
} from '../components/dashboard/charts';
import { addDays, todayISO, fmtDate, fmtMinutes } from '../components/planner/plannerUtils';

const RANGES = [{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }];

/** Fill a date series so days without activity show as 0 (the API may omit them). */
function fillDays(rows = [], key, from, count) {
  const map = new Map(rows.map(r => [String(r.date).slice(0, 10), Number(r[key]) || 0]));
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(from, i);
    return { date, [key]: map.get(date) ?? 0 };
  });
}

/** Accuracy may arrive as 0–1 or 0–100; normalise a whole series the same way. */
const toPercentScale = values => (values.every(v => v == null || Number(v) <= 1) ? 100 : 1);
const sum = (rows, key) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
const share = (a, b) => (b ? Math.round((a / b) * 100) : null);

function calibrationInsight(c) {
  const sure = c.sureCorrect + c.sureWrong;
  const unsure = c.unsureCorrect + c.unsureWrong;
  const guess = c.guessCorrect + c.guessWrong;
  const total = sure + unsure + guess;
  if (!total) return null;
  const parts = [];
  if (sure) {
    const wrong = share(c.sureWrong, sure);
    parts.push(wrong >= 15
      ? `You were sure but wrong on ${wrong}% of your confident answers — those are likely misconceptions worth reviewing on the Gaps page.`
      : `When you were sure, you were right ${100 - wrong}% of the time — your confidence is well calibrated.`);
  }
  if (unsure >= 5) {
    const right = share(c.unsureCorrect, unsure);
    if (right >= 70) parts.push(`You got ${right}% of "unsure" answers right, so you know more than you think.`);
    else if (right <= 40) parts.push(`Only ${right}% of "unsure" answers were right — revisit those topics before they turn into gaps.`);
  }
  if (guess >= 5) parts.push(`Your guesses were right ${share(c.guessCorrect, guess)}% of the time.`);
  if (!sure && !parts.length) parts.push('Rate your confidence when answering quizzes to see how well it matches your results.');
  return parts.join(' ');
}

export default function AnalyticsPage() {
  const [days, setDays] = useState(30);
  const stats = useAsync(async () => ({ ...(await analyticsApi({ days })), rangeDays: days }), [days]);
  const examsQ = useAsync(() => examsApi.list(), []);
  const allExams = examsQ.data?.exams || [];
  const [examId, setExamId] = useState('');
  useEffect(() => {
    if (examId || !allExams.length) return;
    const today = todayISO();
    setExamId(String((allExams.find(e => e.examDate >= today) || allExams[allExams.length - 1]).id));
  }, [allExams, examId]);

  const d = stats.data?.rangeDays === days ? stats.data : null;
  const today = todayISO();
  const series = useMemo(() => {
    if (!d) return null;
    const from = addDays(today, -(days - 1));
    const accRaw = d.accuracyByWeek || [];
    const scale = toPercentScale(accRaw.map(r => r.accuracy));
    const c = d.calibration || {};
    const cal = {
      sureCorrect: Number(c.sureCorrect) || 0, sureWrong: Number(c.sureWrong) || 0,
      unsureCorrect: Number(c.unsureCorrect) || 0, unsureWrong: Number(c.unsureWrong) || 0,
      guessCorrect: Number(c.guessCorrect) || 0, guessWrong: Number(c.guessWrong) || 0,
    };
    return {
      minutes: fillDays(d.studyMinutesByDay, 'minutes', from, days),
      reviews: fillDays(d.reviewsByDay, 'count', from, days),
      xp: fillDays(d.xpByDay, 'xp', from, days),
      due: fillDays(d.dueForecast, 'count', today, 14),
      accuracy: accRaw.filter(r => r.accuracy != null && (r.attempts == null || Number(r.attempts) > 0))
        .map(r => ({ week: r.week, accuracy: Number(r.accuracy) * scale, attempts: Number(r.attempts) || 0 })),
      mastery: (d.masteryBySubject || []).map(r => ({ ...r, mastery: Number(r.mastery) || 0 })),
      cal,
      calRows: [
        { level: 'Sure', correct: cal.sureCorrect, wrong: cal.sureWrong },
        { level: 'Unsure', correct: cal.unsureCorrect, wrong: cal.unsureWrong },
        { level: 'Guess', correct: cal.guessCorrect, wrong: cal.guessWrong },
      ],
    };
  }, [d, days, today]);

  const totals = d?.totals || {};
  const totalAccuracy = totals.accuracy == null ? null : Math.round(Number(totals.accuracy) <= 1 ? Number(totals.accuracy) * 100 : Number(totals.accuracy));
  const totalXp = series ? sum(series.xp, 'xp') : 0;
  const nothingYet = series && !totals.minutes && !totals.reviews && !totals.attempts && !totalXp;

  return (
    <div className="space-y-5 pb-12">
      <PageHeader title="Analytics" icon={BarChart3} subtitle="How you have been studying, and where it is taking you."
        actions={<Tabs tabs={RANGES} value={days} onChange={setDays} />} />

      {!d && stats.error ? (
        <ErrorState error={stats.error} onRetry={stats.reload} />
      ) : !series ? (
        <AnalyticsSkeleton />
      ) : (
        <>
          {stats.error && <ErrorState error={stats.error} onRetry={stats.reload} />}
          <section aria-label={`Totals for the last ${days} days`} className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatCard icon={Clock} tone="blue" label="Study time" value={fmtMinutes(totals.minutes ?? sum(series.minutes, 'minutes'))} hint={`last ${days} days`} />
            <StatCard icon={Layers} tone="violet" label="Card reviews" value={fmtNumber(totals.reviews ?? sum(series.reviews, 'count'))} />
            <StatCard icon={Target} tone="amber" label="Questions answered" value={fmtNumber(totals.attempts ?? 0)} />
            <StatCard icon={TrendingUp} tone="green" label="Quiz accuracy" value={totalAccuracy == null ? '–' : `${totalAccuracy}%`} />
            <StatCard icon={Zap} tone="slate" label="XP earned" value={fmtNumber(totalXp)} />
          </section>

          {nothingYet && (
            <Card className="p-2">
              <EmptyState icon={BarChart3} title={`No study activity in the last ${days} days`}
                description="Run a focus session, review flashcards or answer a quiz and your charts will fill in here."
                action={<div className="flex flex-wrap justify-center gap-3 text-sm font-semibold">
                  <Link to="/practice?tab=flashcards" className="text-[#3555F5] hover:underline">Review flashcards</Link>
                  <Link to="/practice?tab=quiz" className="text-[#3555F5] hover:underline">Take a quiz</Link>
                  <Link to="/planner" className="text-[#3555F5] hover:underline">Open planner</Link>
                </div>} />
            </Card>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <ChartCard title="Study minutes per day" subtitle="Focus sessions you logged"
              isEmpty={!sum(series.minutes, 'minutes')} emptyText="No focus sessions in this period. Start one from the planner or dashboard."
              table={{ columns: [{ key: 'date', label: 'Date', format: shortDate }, { key: 'minutes', label: 'Minutes', numeric: true }], rows: series.minutes }}>
              <DailyBarChart data={series.minutes} yKey="minutes" name="Minutes" format={v => fmtMinutes(v)} />
            </ChartCard>

            <ChartCard title="Flashcard reviews per day"
              isEmpty={!sum(series.reviews, 'count')} emptyText="No flashcard reviews in this period."
              table={{ columns: [{ key: 'date', label: 'Date', format: shortDate }, { key: 'count', label: 'Reviews', numeric: true }], rows: series.reviews }}>
              <DailyBarChart data={series.reviews} yKey="count" name="Reviews" />
            </ChartCard>

            <ChartCard title="Quiz accuracy by week" subtitle="Share of questions answered correctly"
              isEmpty={!series.accuracy.length} emptyText="Answer some quiz questions to see your accuracy trend."
              table={{
                columns: [{ key: 'week', label: 'Week', format: weekLabel }, { key: 'accuracy', label: 'Accuracy', numeric: true, format: v => `${Math.round(v)}%` }, { key: 'attempts', label: 'Questions', numeric: true }],
                rows: series.accuracy,
              }}>
              <AccuracyLineChart data={series.accuracy} />
            </ChartCard>

            <ChartCard title="Cards coming due" subtitle="Next 14 days"
              isEmpty={!sum(series.due, 'count')} emptyText="No flashcards are scheduled in the next two weeks."
              table={{ columns: [{ key: 'date', label: 'Date', format: shortDate }, { key: 'count', label: 'Cards due', numeric: true }], rows: series.due }}>
              <DailyBarChart data={series.due} yKey="count" name="Cards due" />
            </ChartCard>

            <ChartCard title="Mastery by subject" subtitle="Average mastery of each subject's concepts"
              height={Math.max(140, series.mastery.length * 40 + 30)}
              isEmpty={!series.mastery.length} emptyText="Add subjects and materials to track mastery."
              table={{
                columns: [{ key: 'subject', label: 'Subject' }, { key: 'mastery', label: 'Mastery', numeric: true, format: v => `${Math.round(v)}%` }, { key: 'concepts', label: 'Concepts', numeric: true }],
                rows: series.mastery,
              }}>
              <MasteryBarChart data={series.mastery} />
            </ChartCard>

            <CalibrationCard series={series} />

            <ChartCard title="XP per day" className="lg:col-span-2" height={200}
              isEmpty={!totalXp} emptyText="No XP earned in this period."
              table={{ columns: [{ key: 'date', label: 'Date', format: shortDate }, { key: 'xp', label: 'XP', numeric: true }], rows: series.xp }}>
              <DailyBarChart data={series.xp} yKey="xp" name="XP" />
            </ChartCard>
          </div>
        </>
      )}

      <ForecastCard exams={allExams} examsLoading={examsQ.loading && !examsQ.data} examsError={examsQ.error} onRetryExams={examsQ.reload}
        examId={examId} setExamId={setExamId} />
    </div>
  );
}

function CalibrationCard({ series }) {
  const c = series.cal;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const insight = calibrationInsight(c);
  return (
    <ChartCard title="Confidence calibration" subtitle="How often you were right at each confidence level"
      height={170} isEmpty={!total} emptyText="Rate your confidence (sure / unsure / guess) when answering quizzes to see this."
      table={{
        columns: [
          { key: 'level', label: 'Confidence' },
          { key: 'correct', label: 'Correct', numeric: true },
          { key: 'wrong', label: 'Wrong', numeric: true },
          { key: 'pct', label: '% correct', numeric: true, format: (_, r) => (r.correct + r.wrong ? `${share(r.correct, r.correct + r.wrong)}%` : '–') },
        ],
        rows: series.calRows,
      }}
      footer={insight && (
        <p className="mt-3 text-sm text-slate-700 dark:text-slate-200 rounded-2xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">{insight}</p>
      )}>
      <CalibrationChart data={series.calRows} />
    </ChartCard>
  );
}

function ForecastCard({ exams, examsLoading, examsError, onRetryExams, examId, setExamId }) {
  const q = useAsync(() => (examId ? forecastApi({ examId: Number(examId) }) : Promise.resolve(null)), [examId]);
  const [showAll, setShowAll] = useState(false);
  const f = q.data;
  const rows = useMemo(() => [...(f?.byConcept || [])].sort((a, b) => (Number(b.weight) || 0) - (Number(a.weight) || 0)), [f]);
  const weightScale = toPercentScale(rows.map(r => r.weight));
  const visible = showAll ? rows : rows.slice(0, 12);
  const sc = v => (v == null ? '–' : `${Math.round(Number(v))}%`);

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2"><GraduationCap className="w-4 h-4 text-[#3555F5]" aria-hidden />Exam forecast</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Projected score from your mastery, forgetting and the study you have planned.</p>
        </div>
        {exams.length > 0 && (
          <div className="sm:w-72">
            <label htmlFor="forecast-exam" className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Exam</label>
            <Select id="forecast-exam" value={examId} onChange={e => setExamId(e.target.value)}>
              {exams.map(e => <option key={e.id} value={e.id}>{e.name} — {fmtDate(e.examDate, { day: 'numeric', month: 'short', year: 'numeric' })}</option>)}
            </Select>
          </div>
        )}
      </div>

      {examsLoading ? (
        <Skeleton className="h-32" />
      ) : examsError ? (
        <ErrorState error={examsError} onRetry={onRetryExams} />
      ) : !exams.length ? (
        <EmptyState icon={GraduationCap} title="No exams yet" description="Add an exam in the planner to see how ready you will be on the day."
          action={<Link to="/planner" className="text-sm font-semibold text-[#3555F5] hover:underline">Go to planner</Link>} />
      ) : q.loading && !f ? (
        <div className="space-y-3"><div className="grid grid-cols-3 gap-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-20" />)}</div><Skeleton className="h-40" /></div>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={q.reload} />
      ) : !f ? null : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ScoreTile label="If the exam were today" value={sc(f.today)} />
            <ScoreTile label={`On exam day${f.daysLeft != null ? ` (in ${f.daysLeft} day${f.daysLeft === 1 ? '' : 's'})` : ''}, following your plan`} value={sc(f.examDay)} accent />
            <ScoreTile label="On exam day without more study" value={sc(f.examDayNoStudy)} muted />
          </div>

          {f.actions?.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">Biggest wins per minute</h3>
              <ul className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {f.actions.map(a => (
                  <li key={a.conceptId ?? a.label} className="rounded-2xl border border-slate-100 dark:border-slate-800 p-3 flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{a.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {a.gain != null && `+${Number(a.gain).toFixed(1)} pts`}{a.minutes != null && ` · ~${fmtMinutes(a.minutes)}`}
                      </p>
                    </div>
                    {a.conceptId && (
                      <Link to={`/practice?tab=quiz&concept=${a.conceptId}`} className="text-xs font-semibold text-[#3555F5] hover:underline inline-flex items-center gap-1 shrink-0">
                        Practise<ArrowRight className="w-3.5 h-3.5" aria-hidden />
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {rows.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No concepts are linked to this exam yet. Link subjects to the exam and upload materials to get a per-topic forecast.</p>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-100 dark:border-slate-800">
              <table className="w-full text-sm min-w-[32rem]">
                <caption className="sr-only">Forecast per concept</caption>
                <thead className="bg-slate-50 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="text-left px-3 py-2 font-semibold">Concept</th>
                    <th scope="col" className="text-right px-3 py-2 font-semibold">Weight</th>
                    <th scope="col" className="text-left px-3 py-2 font-semibold w-40">Mastery now</th>
                    <th scope="col" className="text-left px-3 py-2 font-semibold w-40">On exam day</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(r => {
                    const now = Number(r.now) || 0;
                    const later = Number(r.onExamDay) || 0;
                    return (
                      <tr key={r.conceptId} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="px-3 py-2">
                          <Link to={`/graph?concept=${r.conceptId}`} className="font-medium text-slate-800 dark:text-slate-100 hover:text-[#3555F5] hover:underline">{r.label}</Link>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {r.weight == null ? '–' : `${(Number(r.weight) * weightScale).toFixed(weightScale === 100 ? 0 : 1)}%`}
                        </td>
                        <td className="px-3 py-2"><MiniBar value={now} /></td>
                        <td className="px-3 py-2">
                          <MiniBar value={later} />
                          <span className="sr-only">{later >= now ? 'up' : 'down'} from now</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {rows.length > 12 && (
                <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800">
                  <button type="button" onClick={() => setShowAll(s => !s)} className="text-xs font-semibold text-[#3555F5] hover:underline">
                    {showAll ? 'Show fewer' : `Show all ${rows.length} concepts`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function ScoreTile({ label, value, accent, muted }) {
  return (
    <div className={`rounded-2xl p-4 ${accent ? 'bg-emerald-50 dark:bg-emerald-950/40' : 'bg-slate-50 dark:bg-slate-800/60'}`}>
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`text-3xl font-bold mt-1 ${accent ? 'text-emerald-700 dark:text-emerald-400' : muted ? 'text-slate-500 dark:text-slate-400' : 'text-slate-900 dark:text-white'}`}>{value}</p>
    </div>
  );
}

function MiniBar({ value }) {
  const tone = masteryTone(value, 1);
  return (
    <div className="flex items-center gap-2">
      <ProgressBar value={value} color={tone.color} className="!w-24" label={`${Math.round(value)}%`} />
      <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300 w-9 text-right">{Math.round(value)}%</span>
    </div>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-5" role="status" aria-label="Loading analytics">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-20 rounded-3xl" />)}</div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-72 rounded-3xl" />)}</div>
    </div>
  );
}
