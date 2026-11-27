// "Check my understanding": one multiple-choice question generated from the current page, answered as a diagnostic attempt.
import React, { useCallback, useEffect, useId, useState } from 'react';
import { Brain, CheckCircle2, XCircle, X, RefreshCw } from 'lucide-react';
import { materials as materialsApi, quiz as quizApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import Markdown from '../Markdown';
import { Button, Card, IconButton, Skeleton, cx } from '../ui';

export default function CheckpointCard({ materialId, page, onClose, onCitation }) {
  const { applyXp } = useAuth();
  const [state, setState] = useState({ loading: true, error: null, question: null });
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [startedAt, setStartedAt] = useState(Date.now());
  const name = useId();

  const load = useCallback(async () => {
    setState({ loading: true, error: null, question: null });
    setSelected(null);
    setResult(null);
    try {
      const { question } = await materialsApi.checkpoint(materialId, page);
      setState({ loading: false, error: null, question });
      setStartedAt(Date.now());
    } catch (err) {
      setState({ loading: false, error: err, question: null });
    }
  }, [materialId, page]);

  useEffect(() => { load(); }, [load]);

  async function submit(e) {
    e.preventDefault();
    if (selected == null || !state.question) return;
    setSubmitting(true);
    try {
      const res = await quizApi.attempt({
        questionId: state.question.id, selectedIndex: selected, context: 'diagnostic', responseMs: Date.now() - startedAt,
      });
      setResult(res);
      applyXp(res.xp);
    } catch (err) {
      setState(s => ({ ...s, error: err }));
    } finally {
      setSubmitting(false);
    }
  }

  const q = state.question;
  const aiDown = state.error?.status === 503;

  return (
    <Card className="p-4 sm:p-5 shadow-xl border-[#3555F5]/30" role="region" aria-label="Check my understanding">
      <div className="flex items-start justify-between gap-2 mb-3">
        <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 text-sm">
          <Brain className="w-4 h-4 text-[#3555F5]" aria-hidden /> Check my understanding
          <span className="text-xs font-semibold text-slate-400">· page {page}</span>
        </h2>
        <IconButton icon={X} label="Close question" onClick={onClose} />
      </div>

      {state.loading ? (
        <div className="space-y-2" role="status" aria-label="Writing a question">
          <Skeleton className="h-4 w-3/4" />
          {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-10" />)}
        </div>
      ) : state.error && !q ? (
        <div className="text-sm text-slate-600 dark:text-slate-300 space-y-3" role="alert">
          <p>{aiDown ? 'The AI tutor is not available right now, so a question cannot be written for this page.' : state.error.message}</p>
          {!aiDown && <Button size="sm" variant="secondary" icon={RefreshCw} onClick={load}>Try again</Button>}
        </div>
      ) : q ? (
        <form onSubmit={submit} className="space-y-3">
          <fieldset>
            <legend className="text-sm font-semibold text-slate-800 dark:text-slate-100 mb-2">{q.question}</legend>
            <div className="space-y-2">
              {q.options.map((opt, i) => {
                const isCorrect = result && result.correctIndex === i;
                const isWrongPick = result && !result.isCorrect && selected === i;
                return (
                  <label key={i} className={cx('flex items-start gap-2.5 p-2.5 rounded-xl border text-sm cursor-pointer transition-colors',
                    isCorrect ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                      : isWrongPick ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40'
                      : selected === i ? 'border-[#3555F5] bg-blue-50 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
                    result && 'cursor-default')}>
                    <input type="radio" name={name} value={i} checked={selected === i} disabled={Boolean(result)}
                      onChange={() => setSelected(i)} className="mt-0.5 accent-[#3555F5]" />
                    <span className="flex-1 text-slate-700 dark:text-slate-200">{opt}</span>
                    {isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-label="Correct answer" />}
                    {isWrongPick && <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-label="Your answer" />}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {state.error && <p className="text-xs text-rose-600" role="alert">{state.error.message}</p>}

          {result ? (
            <div className="space-y-2" aria-live="polite">
              <p className={cx('text-sm font-bold', result.isCorrect ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
                {result.isCorrect ? 'Correct — nice work.' : `Not quite. The answer is “${q.options[result.correctIndex]}”.`}
              </p>
              {result.explanation && <Markdown text={result.explanation} citations={result.citation ? [result.citation] : []} onCitation={onCitation} />}
              {result.citation && (
                <button type="button" onClick={() => onCitation?.(result.citation)} className="text-xs font-semibold text-[#3555F5] hover:underline">
                  See source: {result.citation.label}
                </button>
              )}
              {result.mastery && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Mastery {Math.round(result.mastery.before)} → {Math.round(result.mastery.after)}
                </p>
              )}
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="secondary" icon={RefreshCw} onClick={load}>Another question</Button>
                <Button size="sm" variant="ghost" onClick={onClose}>Back to reading</Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={selected == null} loading={submitting}>Check answer</Button>
              <Button size="sm" variant="ghost" onClick={onClose}>Skip</Button>
            </div>
          )}
        </form>
      ) : null}
    </Card>
  );
}
