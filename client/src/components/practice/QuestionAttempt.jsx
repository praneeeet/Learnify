// One multiple-choice question: pick an option + confidence, submit to the server, show the server's verdict.
// Correctness always comes from POST /quiz/attempts (isCorrect + correctIndex) — never decided here.
import React, { useRef, useState } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, HeartPulse, ArrowRight } from 'lucide-react';
import { quiz } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import Markdown from '../Markdown';
import { Badge, Button, ErrorState, ProgressBar, cx } from '../ui';
import { ConfidencePicker, CONFIDENCE, CitationLink, MasteryChange, isTypingTarget, useWindowKeydown } from './shared';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

/**
 * Props:
 *  question   Question (no answer)
 *  context    'practice' | 'diagnostic' | 'heal'
 *  onResult(result, { selectedIndex, confidence })  called once the server graded it
 *  onNext()   shown as a button after grading
 *  nextLabel  label for that button
 *  header     optional node above the question (e.g. "Question 2 of 5")
 *  shortcuts  enable keyboard shortcuts (default true)
 */
export default function QuestionAttempt({ question, context = 'practice', onResult, onNext, nextLabel = 'Next question', header, shortcuts = true }) {
  const { applyXp } = useAuth();
  const toast = useToast();
  const [selected, setSelected] = useState(null);
  const [confidence, setConfidence] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const shownAt = useRef(Date.now());
  const nextRef = useRef(null);

  const options = question?.options || [];
  const canSubmit = selected != null && confidence != null && !submitting && !result;

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await quiz.attempt({
        questionId: question.id,
        selectedIndex: selected,
        confidence,
        responseMs: Date.now() - shownAt.current,
        context,
      });
      setResult(res);
      applyXp(res.xp);
      onResult?.(res, { selectedIndex: selected, confidence });
      setTimeout(() => nextRef.current?.focus(), 0);
    } catch (err) {
      setError(err);
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  };

  useWindowKeydown(e => {
    if (result || isTypingTarget(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const n = Number.parseInt(k, 10);
    if (n >= 1 && n <= options.length) { setSelected(n - 1); return; }
    const li = LETTERS.slice(0, options.length).map(l => l.toLowerCase()).indexOf(k);
    if (li >= 0 && !['g', 'u', 's'].includes(k)) { setSelected(li); return; }
    const conf = CONFIDENCE.find(c => c.key === k);
    if (conf) { setConfidence(conf.value); return; }
    if (k === 'enter' && e.target?.tagName !== 'BUTTON') { e.preventDefault(); submit(); }
  }, shortcuts);

  if (!question) return null;

  return (
    <div className="space-y-4">
      {header}
      <div className="flex flex-wrap items-center gap-2">
        {question.conceptLabel && <Badge tone="blue">{question.conceptLabel}</Badge>}
        {question.origin === 'outside' && <Badge tone="green">Outside materials</Badge>}
        {question.difficulty != null && <Badge>Difficulty {question.difficulty}</Badge>}
      </div>
      <div className="text-base font-semibold text-slate-900 dark:text-white">
        <Markdown text={question.question} className="!text-base !text-slate-900 dark:!text-white" />
      </div>

      <div role="radiogroup" aria-label="Answer options" className="space-y-2">
        {options.map((opt, i) => {
          const isSel = selected === i;
          const isCorrect = result && result.correctIndex === i;
          const isWrongPick = result && isSel && !result.isCorrect;
          return (
            <button key={i} type="button" role="radio" aria-checked={isSel} disabled={Boolean(result) || submitting}
              onClick={() => setSelected(i)}
              className={cx('w-full text-left flex items-start gap-3 p-3 rounded-2xl border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50',
                isCorrect ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-700'
                  : isWrongPick ? 'border-rose-400 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-700'
                    : isSel ? 'border-[#3555F5] bg-blue-50 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
                result && !isCorrect && !isWrongPick && 'opacity-60')}>
              <span className={cx('w-6 h-6 shrink-0 rounded-lg flex items-center justify-center text-xs font-bold',
                isCorrect ? 'bg-emerald-600 text-white' : isWrongPick ? 'bg-rose-600 text-white' : isSel ? 'bg-[#3555F5] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500')}>
                {LETTERS[i] || i + 1}
              </span>
              <span className="flex-1 text-slate-800 dark:text-slate-100 break-words">{opt}</span>
              {isCorrect && <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" aria-label="Correct answer" />}
              {isWrongPick && <XCircle className="w-5 h-5 text-rose-600 shrink-0" aria-label="Your answer (incorrect)" />}
            </button>
          );
        })}
      </div>

      {!result && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <ConfidencePicker value={confidence} onChange={setConfidence} disabled={submitting} />
          <Button onClick={submit} disabled={!canSubmit} loading={submitting}>Check answer</Button>
        </div>
      )}
      {!result && selected != null && confidence == null && (
        <p className="text-xs text-slate-400">Choose how confident you are before checking — it trains your calibration.</p>
      )}
      {error && !result && <ErrorState error={error} onRetry={submit} />}

      {result && <AttemptFeedback result={result} confidence={confidence} />}

      {result && onNext && (
        <div className="flex justify-end">
          <Button ref={nextRef} onClick={onNext} icon={ArrowRight}>{nextLabel}</Button>
        </div>
      )}
    </div>
  );
}

/** Server verdict: correct/incorrect, explanation, citation, mastery change, misconception, gap progress. */
export function AttemptFeedback({ result, confidence }) {
  const ok = result.isCorrect;
  return (
    <div className="space-y-3" aria-live="polite">
      <div className={cx('rounded-2xl p-4 border', ok
        ? 'bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-900'
        : 'bg-rose-50 border-rose-200 dark:bg-rose-950/40 dark:border-rose-900')}>
        <p className={cx('font-bold flex items-center gap-2', ok ? 'text-emerald-800 dark:text-emerald-200' : 'text-rose-800 dark:text-rose-200')}>
          {ok ? <CheckCircle2 className="w-5 h-5" aria-hidden /> : <XCircle className="w-5 h-5" aria-hidden />}
          {ok ? 'Correct' : 'Not quite'}
        </p>
        {!ok && confidence === 3 && (
          <p className="text-xs mt-1 text-rose-700 dark:text-rose-300">You were sure but wrong — that is the most useful kind of mistake to review.</p>
        )}
        {result.explanation && <Markdown text={result.explanation} className="mt-2" />}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {result.citation && <CitationLink citation={result.citation} />}
          <MasteryChange mastery={result.mastery} />
        </div>
      </div>

      {result.misconception && (
        <div className="rounded-2xl p-4 border bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-900">
          <p className="font-bold text-sm flex items-center gap-2 text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4" aria-hidden /> Possible misconception
            {result.misconception.title ? `: ${result.misconception.title}` : ''}
          </p>
          {result.misconception.wrongBelief && (
            <p className="text-xs mt-1 text-amber-900 dark:text-amber-100"><span className="font-semibold">Belief:</span> {result.misconception.wrongBelief}</p>
          )}
          {result.misconception.correction && (
            <p className="text-xs mt-1 text-amber-900 dark:text-amber-100"><span className="font-semibold">Correction:</span> {result.misconception.correction}</p>
          )}
          {result.misconception.occurrences > 1 && (
            <p className="text-[11px] mt-1 text-amber-700 dark:text-amber-300">Seen {result.misconception.occurrences} times — tracked on the Gaps page.</p>
          )}
        </div>
      )}

      {result.gap && <GapProgress gap={result.gap} />}
    </div>
  );
}

/** Healing progress toward 3 correct heal answers (on ≥ 2 different days, enforced server side). */
export function GapProgress({ gap, healDays }) {
  const streak = Math.min(3, gap.correctStreak ?? 0);
  const healed = gap.status === 'healed';
  return (
    <div className="rounded-2xl p-4 border bg-violet-50 border-violet-200 dark:bg-violet-950/40 dark:border-violet-900">
      <p className="font-bold text-sm flex items-center gap-2 text-violet-800 dark:text-violet-200">
        <HeartPulse className="w-4 h-4" aria-hidden />
        {healed ? 'Gap healed' : `Healing progress: ${streak} of 3 correct`}
      </p>
      <ProgressBar value={healed ? 3 : streak} max={3} color={healed ? '#10B981' : '#7C3AED'} className="mt-2" label="Healing progress" />
      <p className="text-[11px] mt-1.5 text-violet-700 dark:text-violet-300">
        {healed ? 'Nice work — this concept is no longer a gap.'
          : `A gap heals after 3 correct answers spread over at least 2 different days.${healDays != null ? ` Days so far: ${healDays}.` : ''}`}
      </p>
    </div>
  );
}
