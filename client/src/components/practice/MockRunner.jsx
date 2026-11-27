// Timed mock exam run: countdown, question navigator, flag for review, auto-submit at 0.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flag, ChevronLeft, ChevronRight, Clock, Send } from 'lucide-react';
import Markdown from '../Markdown';
import { Button, ConfirmDialog, cx } from '../ui';
import { ConfidencePicker, formatDuration, isTypingTarget, useStableCallback, useWindowKeydown } from './shared';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

export default function MockRunner({ mock, onSubmit, submitting }) {
  const questions = mock.questions || [];
  const [current, setCurrent] = useState(0);
  const [picks, setPicks] = useState({}); // questionId -> {selectedIndex, confidence}
  const [flags, setFlags] = useState(() => new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const deadline = useRef(Date.now() + (mock.timeLimitS || 0) * 1000);
  const [left, setLeft] = useState(mock.timeLimitS || 0);
  const [announce, setAnnounce] = useState('');
  const submitted = useRef(false);
  const picksRef = useRef(picks);
  picksRef.current = picks;

  const doSubmit = useCallback(() => {
    if (submitted.current) return;
    submitted.current = true;
    setConfirmOpen(false);
    const answers = Object.entries(picksRef.current)
      .filter(([, v]) => v.selectedIndex != null)
      .map(([questionId, v]) => ({ questionId: Number(questionId), selectedIndex: v.selectedIndex, ...(v.confidence ? { confidence: v.confidence } : {}) }));
    Promise.resolve(onSubmit(answers)).then(ok => { if (ok === false) submitted.current = false; });
  }, [onSubmit]);

  // Countdown; auto-submit at zero
  useEffect(() => {
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((deadline.current - Date.now()) / 1000));
      setLeft(s);
      if (s === 300) setAnnounce('5 minutes left');
      if (s === 60) setAnnounce('1 minute left');
      if (s === 0) { clearInterval(t); setAnnounce('Time is up. Submitting your answers.'); doSubmit(); }
    }, 1000);
    return () => clearInterval(t);
  }, [doSubmit]);

  // Warn before leaving the page mid-exam
  useEffect(() => {
    const onBeforeUnload = e => { if (!submitted.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const q = questions[current];
  const pick = q ? picks[q.id] || {} : {};
  const setPick = patch => setPicks(p => ({ ...p, [q.id]: { ...p[q.id], ...patch } }));
  const toggleFlag = () => setFlags(f => { const n = new Set(f); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; });
  const answeredCount = Object.values(picks).filter(p => p.selectedIndex != null).length;

  useWindowKeydown(e => {
    if (!q || confirmOpen || isTypingTarget(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const n = Number.parseInt(e.key, 10);
    if (n >= 1 && n <= (q.options?.length || 0)) setPick({ selectedIndex: n - 1 });
    else if (e.key === 'ArrowRight') setCurrent(c => Math.min(questions.length - 1, c + 1));
    else if (e.key === 'ArrowLeft') setCurrent(c => Math.max(0, c - 1));
    else if (e.key.toLowerCase() === 'f') toggleFlag();
  });

  const low = left <= 60;
  const cancelConfirm = useStableCallback(() => setConfirmOpen(false));

  return (
    <div className="fixed inset-0 z-40 bg-[#F4F6FB] dark:bg-slate-950 overflow-y-auto" role="region" aria-label="Mock exam in progress">
      <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-bold text-slate-900 dark:text-white text-sm">Mock exam</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{answeredCount} of {questions.length} answered{flags.size ? ` · ${flags.size} flagged` : ''}</p>
          </div>
          <div role="timer" aria-label={`Time left ${formatDuration(left)}`}
            className={cx('flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono font-bold text-sm', low ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 animate-pulse' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200')}>
            <Clock className="w-4 h-4" aria-hidden /> {formatDuration(left)}
          </div>
          <Button icon={Send} onClick={() => setConfirmOpen(true)} loading={submitting}>Submit</Button>
        </div>
        <span className="sr-only" aria-live="assertive">{announce}</span>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-5 grid gap-5 lg:grid-cols-[1fr_240px]">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-3xl shadow-sm p-5 sm:p-6 space-y-4 order-2 lg:order-1">
          {q && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Question {current + 1} of {questions.length}</span>
                <Button size="sm" variant={flags.has(q.id) ? 'primary' : 'secondary'} icon={Flag} onClick={toggleFlag} aria-pressed={flags.has(q.id)}>
                  {flags.has(q.id) ? 'Flagged' : 'Flag for review'}
                </Button>
              </div>
              <Markdown text={q.question} className="!text-base font-semibold !text-slate-900 dark:!text-white" />
              <div role="radiogroup" aria-label={`Options for question ${current + 1}`} className="space-y-2">
                {(q.options || []).map((opt, i) => {
                  const sel = pick.selectedIndex === i;
                  return (
                    <button key={i} type="button" role="radio" aria-checked={sel} onClick={() => setPick({ selectedIndex: i })}
                      className={cx('w-full text-left flex items-start gap-3 p-3 rounded-2xl border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50',
                        sel ? 'border-[#3555F5] bg-blue-50 dark:bg-blue-950/40' : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800')}>
                      <span className={cx('w-6 h-6 shrink-0 rounded-lg flex items-center justify-center text-xs font-bold', sel ? 'bg-[#3555F5] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500')}>{LETTERS[i] || i + 1}</span>
                      <span className="flex-1 text-slate-800 dark:text-slate-100 break-words">{opt}</span>
                    </button>
                  );
                })}
              </div>
              <ConfidencePicker value={pick.confidence ?? null} onChange={v => setPick({ confidence: v })} label="Confidence (optional)" />
              <div className="flex justify-between gap-2 pt-2">
                <Button variant="secondary" icon={ChevronLeft} disabled={current === 0} onClick={() => setCurrent(c => c - 1)}>Previous</Button>
                {current + 1 < questions.length
                  ? <Button variant="secondary" onClick={() => setCurrent(c => c + 1)}>Next <ChevronRight className="w-4 h-4" aria-hidden /></Button>
                  : <Button icon={Send} onClick={() => setConfirmOpen(true)}>Finish</Button>}
              </div>
            </>
          )}
        </div>

        <nav aria-label="Question navigator" className="order-1 lg:order-2">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-3xl shadow-sm p-4 lg:sticky lg:top-20">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">Questions</p>
            <ol className="grid grid-cols-8 sm:grid-cols-10 lg:grid-cols-5 gap-1.5">
              {questions.map((qq, i) => {
                const answered = picks[qq.id]?.selectedIndex != null;
                const flagged = flags.has(qq.id);
                return (
                  <li key={qq.id}>
                    <button type="button" onClick={() => setCurrent(i)} aria-current={i === current ? 'step' : undefined}
                      aria-label={`Question ${i + 1}${answered ? ', answered' : ', not answered'}${flagged ? ', flagged' : ''}`}
                      className={cx('relative w-full aspect-square rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]',
                        answered ? 'bg-[#3555F5] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
                        i === current && 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white dark:ring-offset-slate-900')}>
                      {i + 1}
                      {flagged && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border border-white dark:border-slate-900" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-[#3555F5]" aria-hidden /> Answered</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" aria-hidden /> Flagged</span>
            </div>
            <p className="hidden lg:block text-[11px] text-slate-400 mt-3">Keys: 1–4 answer · ← → move · F flag</p>
          </div>
        </nav>
      </div>

      <ConfirmDialog open={confirmOpen} title="Submit the mock exam?" variant="primary" confirmLabel="Submit answers" loading={submitting}
        message={`${answeredCount} of ${questions.length} answered${questions.length - answeredCount ? ` — ${questions.length - answeredCount} left blank` : ''}${flags.size ? `, ${flags.size} still flagged` : ''}. ${formatDuration(left)} left.`}
        onConfirm={doSubmit} onCancel={cancelConfirm} />
    </div>
  );
}
