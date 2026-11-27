// Mock exam: setup → timed run (MockRunner) → results with full review; past mocks list.
import React, { useState } from 'react';
import { Timer, Play, History, CheckCircle2, XCircle, MinusCircle, RotateCcw, Trophy } from 'lucide-react';
import { mockExams } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import Markdown from '../Markdown';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, ProgressBar, Select, Skeleton, cx, timeAgo } from '../ui';
import MockRunner from './MockRunner';
import { ScoreRing, aiErrorMessage, formatDuration, pct } from './shared';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export default function MockExamTab({ options, subjectId }) {
  const { applyXp } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState({ examId: '', subjectId: subjectId || '', count: 20, minutes: 30 });
  const [phase, setPhase] = useState('setup'); // setup | running | results
  const [mock, setMock] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [result, setResult] = useState(null);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const past = useAsync(() => mockExams.list(), []);

  const set = k => e => setSetup(s => ({ ...s, [k]: e.target.value }));

  const start = async e => {
    e.preventDefault();
    const count = clamp(Number(setup.count), 5, 50);
    const minutes = clamp(Number(setup.minutes), 5, 180);
    setStarting(true); setError(null);
    try {
      const res = await mockExams.start({
        examId: setup.examId ? Number(setup.examId) : undefined,
        subjectId: !setup.examId && setup.subjectId ? Number(setup.subjectId) : undefined,
        count, minutes,
      });
      if (!res.mockExam?.questions?.length) {
        setError(new Error('There are no questions for this selection yet. Generate some in the Quiz tab first.'));
        return;
      }
      setMock(res.mockExam); setResult(null); setPhase('running');
    } catch (err) {
      const msg = aiErrorMessage(err, 'Building a mock exam');
      setError(new Error(msg)); toast.error(msg);
    } finally {
      setStarting(false);
    }
  };

  const submit = async list => {
    setSubmitting(true);
    try {
      const res = await mockExams.submit(mock.id, list);
      setAnswers(list); setResult(res); setPhase('results');
      applyXp(res.xp);
      past.reload();
      return true;
    } catch (err) {
      toast.error(err);
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  if (phase === 'running' && mock) return <MockRunner mock={mock} onSubmit={submit} submitting={submitting} />;
  if (phase === 'results' && result) {
    return <MockResults mock={mock} answers={answers} result={result} onNew={() => { setPhase('setup'); setMock(null); }} />;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr] items-start">
      <Card as="form" onSubmit={start} className="p-5 space-y-4">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2"><Timer className="w-5 h-5 text-[#3555F5]" aria-hidden /> Timed mock exam</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Simulate exam conditions. Answers are revealed only after you submit.</p>
        </div>
        <Field label="Exam" hint="Questions are drawn from the exam's subjects.">
          <Select value={setup.examId} onChange={set('examId')}>
            <option value="">No specific exam</option>
            {options.exams.map(x => <option key={x.id} value={x.id}>{x.name}{x.examDate ? ` (${x.examDate})` : ''}</option>)}
          </Select>
        </Field>
        {!setup.examId && (
          <Field label="Subject">
            <Select value={setup.subjectId} onChange={set('subjectId')}>
              <option value="">All subjects</option>
              {options.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Questions" hint="5–50">
            <Input type="number" min={5} max={50} value={setup.count} onChange={set('count')} required />
          </Field>
          <Field label="Minutes" hint="5–180">
            <Input type="number" min={5} max={180} value={setup.minutes} onChange={set('minutes')} required />
          </Field>
        </div>
        {error && <ErrorState error={error} />}
        <Button type="submit" icon={Play} loading={starting}>Start mock exam</Button>
      </Card>

      <Card className="p-5">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-3"><History className="w-4 h-4" aria-hidden /> Past mock exams</h3>
        {past.error ? <ErrorState error={past.error} onRetry={past.reload} />
          : past.loading && !past.data ? <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-12" />)}</div>
            : !past.data?.mockExams?.length ? <EmptyState icon={History} title="No mock exams yet" description="Your results will appear here." className="py-6" />
              : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {past.data.mockExams.map(m => (
                    <li key={m.id} className="py-2.5 flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{new Date(m.startedAt).toLocaleString()}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {m.submittedAt ? `${m.score ?? 0}/${m.total ?? 0} correct · ${timeAgo(m.submittedAt)}` : 'Not submitted'}
                        </p>
                      </div>
                      {m.submittedAt
                        ? <Badge tone={m.percent >= 80 ? 'green' : m.percent >= 50 ? 'amber' : 'red'}>{pct(m.percent)}</Badge>
                        : <Badge>Incomplete</Badge>}
                    </li>
                  ))}
                </ul>
              )}
      </Card>
    </div>
  );
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? Math.round(n) : lo));

function MockResults({ mock, answers, result, onNew }) {
  const [filter, setFilter] = useState('all');
  const byId = new Map((result.results || []).map(r => [Number(r.questionId), r]));
  const picks = new Map(answers.map(a => [Number(a.questionId), a]));
  const questions = mock.questions || [];
  const shown = questions.filter(q => {
    const r = byId.get(Number(q.id));
    if (filter === 'wrong') return !r?.isCorrect;
    return true;
  });

  return (
    <div className="space-y-4">
      <Card className="p-6 flex flex-col sm:flex-row items-center gap-6">
        <ScoreRing value={Math.round(result.percent ?? 0)} sublabel={`${result.score}/${result.total}`} label={`Scored ${result.score} of ${result.total}`} />
        <div className="flex-1 text-center sm:text-left">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 justify-center sm:justify-start">
            <Trophy className="w-5 h-5 text-amber-500" aria-hidden /> Mock exam results
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {result.score} of {result.total} correct ({pct(result.percent)}) · time taken {formatDuration(result.timeTakenS)}
            {mock.timeLimitS ? ` of ${formatDuration(mock.timeLimitS)}` : ''}
          </p>
          <div className="flex flex-wrap gap-2 mt-4 justify-center sm:justify-start">
            <Button icon={RotateCcw} onClick={onNew}>New mock exam</Button>
          </div>
        </div>
      </Card>

      {result.byConcept?.length > 0 && (
        <Card className="p-5">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">By concept</h3>
          <ul className="space-y-2.5">
            {[...result.byConcept].sort((a, b) => a.correct / (a.total || 1) - b.correct / (b.total || 1)).map(c => {
              const ratio = c.total ? c.correct / c.total : 0;
              return (
                <li key={c.conceptId ?? c.label} className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[180px_1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                  <span className="truncate text-slate-700 dark:text-slate-200">{c.label || 'Unlinked questions'}</span>
                  <span className="text-xs font-semibold text-slate-500 text-right sm:order-3">{c.correct}/{c.total}</span>
                  <ProgressBar value={c.correct} max={c.total || 1} className="col-span-2 sm:col-span-1 sm:order-2"
                    color={ratio >= 0.8 ? '#10B981' : ratio >= 0.5 ? '#F59E0B' : '#EF4444'} label={`${c.label} score`} />
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">Review every question</h3>
          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={filter === 'wrong'} onChange={e => setFilter(e.target.checked ? 'wrong' : 'all')} className="rounded accent-[#3555F5]" />
            Only show mistakes
          </label>
        </div>
        {!shown.length ? <p className="text-sm text-slate-500">No mistakes — well done.</p> : (
          <ol className="space-y-4">
            {shown.map(q => {
              const r = byId.get(Number(q.id));
              const p = picks.get(Number(q.id));
              const n = questions.indexOf(q) + 1;
              const status = !p ? 'blank' : r?.isCorrect ? 'right' : 'wrong';
              return (
                <li key={q.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {status === 'right' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden />
                      : status === 'wrong' ? <XCircle className="w-4 h-4 text-rose-600" aria-hidden />
                        : <MinusCircle className="w-4 h-4 text-slate-400" aria-hidden />}
                    <span className="text-slate-500 dark:text-slate-400">Question {n} · {status === 'right' ? 'Correct' : status === 'wrong' ? 'Incorrect' : 'Not answered'}</span>
                    {q.conceptLabel && <Badge tone="blue">{q.conceptLabel}</Badge>}
                  </div>
                  <Markdown text={q.question} className="font-semibold !text-slate-900 dark:!text-white" />
                  <ul className="space-y-1">
                    {(q.options || []).map((opt, i) => {
                      const correct = r?.correctIndex === i;
                      const mine = p?.selectedIndex === i;
                      return (
                        <li key={i} className={cx('flex items-start gap-2 text-sm px-3 py-1.5 rounded-xl',
                          correct ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
                            : mine ? 'bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-100' : 'text-slate-600 dark:text-slate-300')}>
                          <span className="font-bold w-4 shrink-0">{LETTERS[i]}</span>
                          <span className="flex-1 break-words">{opt}</span>
                          {correct && <span className="text-[11px] font-bold shrink-0">Correct answer</span>}
                          {mine && !correct && <span className="text-[11px] font-bold shrink-0">Your answer</span>}
                          {mine && correct && <span className="sr-only">(your answer)</span>}
                        </li>
                      );
                    })}
                  </ul>
                  {r?.explanation && <Markdown text={r.explanation} className="text-xs" />}
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </div>
  );
}
