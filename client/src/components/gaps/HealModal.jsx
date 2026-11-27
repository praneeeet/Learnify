// Heal a gap: answer heal questions (context 'heal'); the server tracks progress toward 3 correct on 2 different days.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PartyPopper } from 'lucide-react';
import { gaps as gapsApi } from '../../services/api';
import { Button, ErrorState, Modal, PageLoader } from '../ui';
import QuestionAttempt, { GapProgress } from '../practice/QuestionAttempt';
import { aiErrorMessage, useStableCallback } from '../practice/shared';

export default function HealModal({ gap, onClose, onChanged }) {
  const [question, setQuestion] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState({ id: gap.id, status: gap.status, correctStreak: gap.correctStreak ?? 0 });
  const [count, setCount] = useState(0);
  const changed = useRef(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await gapsApi.healQuestion(gap.id);
      setQuestion(res.question || null);
      if (res.question) setCount(n => n + 1);
    } catch (err) {
      setError(new Error(aiErrorMessage(err, 'Finding a heal question')));
    } finally {
      setLoading(false);
    }
  }, [gap.id]);

  useEffect(() => { load(); }, [load]);

  const onResult = r => {
    changed.current = true;
    if (r.gap) setProgress(r.gap);
  };

  const close = useStableCallback(() => {
    if (changed.current) onChanged?.();
    onClose();
  });

  const healed = progress.status === 'healed';

  return (
    <Modal open onClose={close} size="lg" title={`Heal: ${gap.concept}`}
      footer={<Button variant={healed ? 'primary' : 'secondary'} onClick={close}>{healed ? 'Done' : 'Close'}</Button>}>
      <div className="space-y-4">
        <GapProgress gap={progress} healDays={gap.healDays} />
        {healed ? (
          <div className="text-center py-6">
            <PartyPopper className="w-10 h-10 mx-auto text-emerald-500" aria-hidden />
            <p className="font-bold text-slate-900 dark:text-white mt-2">{gap.concept} is healed</p>
            <p className="text-sm text-slate-500 dark:text-slate-400">Keep it fresh with spaced flashcard reviews.</p>
          </div>
        ) : error ? <ErrorState error={error} onRetry={load} />
          : loading ? <PageLoader label="Finding a question you have not seen…" />
            : question ? (
              <div className="rounded-3xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
                <QuestionAttempt key={question.id} question={question} context="heal" onResult={onResult}
                  onNext={load} nextLabel="Another question"
                  header={<p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Heal question {count}</p>} />
              </div>
            ) : <p className="text-sm text-slate-500">No question is available for this concept yet.</p>}
      </div>
    </Modal>
  );
}
