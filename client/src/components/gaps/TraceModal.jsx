// Root-cause tracing: POST /gaps/:id/trace repeatedly, answering one diagnostic question per prerequisite.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, XCircle, CircleDot, GitBranch, CalendarCheck, ArrowRight } from 'lucide-react';
import { gaps as gapsApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { Badge, Button, ErrorState, Modal, PageLoader, cx } from '../ui';
import QuestionAttempt from '../practice/QuestionAttempt';
import { aiErrorMessage, useStableCallback } from '../practice/shared';

const RESULT = {
  pass: { icon: CheckCircle2, cls: 'text-emerald-600', label: 'Understood' },
  fail: { icon: XCircle, cls: 'text-rose-600', label: 'Struggling' },
  pending: { icon: CircleDot, cls: 'text-slate-400', label: 'Not tested yet' },
};

export default function TraceModal({ gap, onClose, onFinished }) {
  const { applyXp } = useAuth();
  const [state, setState] = useState(null); // trace response
  const [tested, setTested] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const lastResult = useRef(null);
  const finishedRef = useRef(false);

  const run = useCallback(async list => {
    setLoading(true); setError(null);
    try {
      const res = await gapsApi.trace(gap.id, list);
      setState(res);
      if (res.done && !finishedRef.current) {
        finishedRef.current = true;
        applyXp(res.xp);
      }
    } catch (err) {
      setError(new Error(aiErrorMessage(err, 'Root-cause tracing')));
    } finally {
      setLoading(false);
    }
  }, [gap.id, applyXp]);

  useEffect(() => { run([]); }, [run]);

  const question = state?.question;
  const pendingNode = state?.path?.find(p => p.result === 'pending');

  const onNext = () => {
    const r = lastResult.current;
    if (!r) return;
    const conceptId = question?.conceptId ?? pendingNode?.conceptId;
    const next = [...tested, { conceptId, correct: Boolean(r.isCorrect) }];
    lastResult.current = null;
    setTested(next);
    run(next);
  };

  const close = useStableCallback(() => {
    if (finishedRef.current) onFinished?.();
    onClose();
  });

  return (
    <Modal open onClose={close} size="lg" title={`Find the root cause: ${gap.concept}`}
      footer={state?.done ? <Button onClick={close}>Done</Button> : <Button variant="secondary" onClick={close}>Stop for now</Button>}>
      <div className="space-y-5">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          We test the prerequisites one at a time, weakest first. A wrong answer goes one level deeper — the deepest concept you struggle with is the root cause.
        </p>

        {state?.path?.length > 0 && (
          <ol aria-label="Tracing path" className="flex flex-wrap items-center gap-2">
            {state.path.map((p, i) => {
              const r = RESULT[p.result] || RESULT.pending;
              const Icon = r.icon;
              return (
                <li key={`${p.conceptId}-${i}`} className="flex items-center gap-2">
                  {i > 0 && <ArrowRight className="w-3.5 h-3.5 text-slate-300" aria-hidden />}
                  <span className={cx('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-semibold',
                    p.result === 'fail' ? 'border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900'
                      : p.result === 'pass' ? 'border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-900'
                        : 'border-slate-200 dark:border-slate-700')}>
                    <Icon className={cx('w-3.5 h-3.5', r.cls)} aria-hidden />
                    <span className="text-slate-800 dark:text-slate-100">{p.label}</span>
                    {p.mastery != null && <span className="text-slate-400">{Math.round(p.mastery)}%</span>}
                    <span className="sr-only">— {r.label}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {error ? <ErrorState error={error} onRetry={() => run(tested)} />
          : loading ? <PageLoader label={tested.length ? 'Choosing the next check…' : 'Preparing the first diagnostic question…'} />
            : state?.done ? <TraceResult state={state} />
              : question ? (
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
                  <QuestionAttempt key={question.id} question={question} context="diagnostic"
                    onResult={r => { lastResult.current = r; }} onNext={onNext} nextLabel="Continue tracing"
                    header={<p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Diagnostic check {tested.length + 1}{pendingNode ? ` · ${pendingNode.label}` : ''}</p>} />
                </div>
              ) : <p className="text-sm text-slate-500">No diagnostic question is available right now. Try again later.</p>}
      </div>
    </Modal>
  );
}

function TraceResult({ state }) {
  const { root, task } = state;
  return (
    <div className="space-y-3" aria-live="polite">
      <div className="rounded-2xl p-4 border bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900">
        <p className="text-sm font-bold flex items-center gap-2 text-rose-800 dark:text-rose-200">
          <GitBranch className="w-4 h-4" aria-hidden /> {root ? 'Root cause found' : 'Tracing complete'}
        </p>
        {root ? (
          <p className="text-sm mt-1 text-rose-900 dark:text-rose-100">
            The deepest concept you are struggling with is <Badge tone="red">{root.label}</Badge>. Fixing it first unblocks the topics that depend on it.
          </p>
        ) : (
          <p className="text-sm mt-1 text-rose-900 dark:text-rose-100">Your prerequisites look solid — the gap is in this concept itself.</p>
        )}
        {root && (
          <div className="flex flex-wrap gap-3 mt-2 text-xs font-semibold">
            <Link to={`/practice?tab=quiz&concept=${root.conceptId}`} className="text-[#3555F5] hover:underline">Practise {root.label}</Link>
            <Link to={`/graph?concept=${root.conceptId}`} className="text-[#3555F5] hover:underline">See it in the graph</Link>
          </div>
        )}
      </div>
      {task && (
        <div className="rounded-2xl p-4 border bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900 flex items-start gap-3">
          <CalendarCheck className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden />
          <div className="text-sm text-emerald-900 dark:text-emerald-100">
            <p className="font-semibold">Task added: {task.title}</p>
            <p className="text-xs mt-0.5">{task.minutes ? `${task.minutes} min` : ''}{task.scheduledDate ? ` · ${task.scheduledDate}` : ''}</p>
            <Link to="/planner" className="text-xs font-semibold underline mt-1 inline-block">Open planner</Link>
          </div>
        </div>
      )}
    </div>
  );
}
