// Spaced-repetition review session: due queue, flip, confidence, rating 1-4 with server-provided interval previews.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, Layers, PartyPopper, BookOpen, FastForward, RefreshCw } from 'lucide-react';
import { flashcards } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import Markdown from '../Markdown';
import { Badge, Button, Card, EmptyState, ErrorState, PageLoader, ProgressBar, cx } from '../ui';
import { ConfidencePicker, CONFIDENCE, isTypingTarget, formatDuration, useWindowKeydown } from './shared';

const RATINGS = [
  { value: 1, label: 'Again', cls: 'bg-rose-600 hover:bg-rose-700' },
  { value: 2, label: 'Hard', cls: 'bg-amber-500 hover:bg-amber-600' },
  { value: 3, label: 'Good', cls: 'bg-[#3555F5] hover:bg-[#2542D0]' },
  { value: 4, label: 'Easy', cls: 'bg-emerald-600 hover:bg-emerald-700' },
];

const emptyStats = () => ({ reviewed: 0, ratings: { 1: 0, 2: 0, 3: 0, 4: 0 }, sureWrong: 0, xp: 0, startedAt: Date.now() });

export default function FlashcardReview({ subjectId, conceptId, onManage, onCreate }) {
  const { applyXp } = useAuth();
  const toast = useToast();
  const [ahead, setAhead] = useState(false);
  const { data, error, loading, reload } = useAsync(
    () => flashcards.list({ due: ahead ? undefined : 1, subjectId, conceptId, limit: 100 }),
    [subjectId, conceptId, ahead],
  );

  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [confidence, setConfidence] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [stats, setStats] = useState(emptyStats);
  const shownAt = useRef(Date.now());

  const queue = useMemo(() => {
    const cards = data?.cards || [];
    return ahead ? cards : cards.filter(c => c.isDue !== false);
  }, [data, ahead]);

  // New queue → restart session
  useEffect(() => {
    setIdx(0); setFlipped(false); setConfidence(null); setStats(emptyStats());
    shownAt.current = Date.now();
  }, [data]);

  const card = queue[idx];

  const rate = useCallback(async rating => {
    if (!card || !flipped || confidence == null || submitting) return;
    setSubmitting(true);
    try {
      const res = await flashcards.review(card.id, { rating, confidence, responseMs: Date.now() - shownAt.current });
      applyXp(res.xp);
      setStats(s => ({
        ...s,
        reviewed: s.reviewed + 1,
        ratings: { ...s.ratings, [rating]: s.ratings[rating] + 1 },
        sureWrong: s.sureWrong + (confidence === 3 && rating === 1 ? 1 : 0),
        xp: s.xp + (res.xp?.awarded || 0),
      }));
      setIdx(i => i + 1);
      setFlipped(false);
      setConfidence(null);
      shownAt.current = Date.now();
    } catch (err) {
      toast.error(err);
    } finally {
      setSubmitting(false);
    }
  }, [card, flipped, confidence, submitting, applyXp, toast]);

  useWindowKeydown(e => {
    if (!card || isTypingTarget(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ((k === ' ' || k === 'enter') && !flipped) {
      if (e.target?.tagName === 'BUTTON' && k === 'enter') return;
      e.preventDefault(); setFlipped(true); return;
    }
    const conf = CONFIDENCE.find(c => c.key === k);
    if (conf) { setConfidence(conf.value); return; }
    const n = Number.parseInt(k, 10);
    if (n >= 1 && n <= 4) rate(n);
  });

  if (loading && !data) return <PageLoader label="Loading your review queue…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const total = data?.total ?? 0;
  const dueCount = data?.dueCount ?? 0;

  if (!queue.length && stats.reviewed === 0) {
    if (!total) {
      return (
        <Card>
          <EmptyState icon={Layers} title="No flashcards yet"
            description="Cards are created automatically when you upload materials, or you can write your own."
            action={<div className="flex flex-wrap gap-2 justify-center">
              <Button onClick={onCreate}>Create a card</Button>
              <Link to="/materials" className="inline-flex items-center px-4 py-2 text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">Upload materials</Link>
            </div>} />
        </Card>
      );
    }
    return (
      <Card>
        <EmptyState icon={PartyPopper} title={ahead ? 'No cards match these filters' : 'All caught up'}
          description={ahead ? 'Try clearing the subject or concept filter.' : `Nothing is due right now. You have ${total} card${total === 1 ? '' : 's'} in total${subjectId || conceptId ? ' for this filter' : ''}.`}
          action={<div className="flex flex-wrap gap-2 justify-center">
            {!ahead && <Button variant="secondary" icon={FastForward} onClick={() => setAhead(true)}>Review ahead</Button>}
            <Button variant="secondary" icon={Layers} onClick={onManage}>Manage cards</Button>
          </div>} />
      </Card>
    );
  }

  if (!card) return <SessionSummary stats={stats} onAgain={() => { setAhead(false); reload(); }} onAhead={() => setAhead(true)} onManage={onManage} ahead={ahead} />;

  const sourceHref = card.materialId ? `/materials/${card.materialId}${card.sourcePage ? `?page=${card.sourcePage}` : ''}` : null;

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
        <span>{ahead ? 'Reviewing ahead' : `${dueCount} due`} · card {idx + 1} of {queue.length}</span>
        <span>{stats.reviewed} reviewed</span>
      </div>
      <ProgressBar value={idx} max={queue.length} label="Session progress" />

      <div className="[perspective:1200px]">
        <button type="button" onClick={() => setFlipped(f => !f)} aria-label={flipped ? 'Card back shown. Click to show the front.' : 'Card front shown. Click or press Space to reveal the answer.'}
          className="relative w-full min-h-[260px] sm:min-h-[300px] text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#3555F5]/30 rounded-3xl"
          style={{ transformStyle: 'preserve-3d', transition: 'transform .45s ease', transform: flipped ? 'rotateY(180deg)' : 'none' }}>
          <CardFace label="Question" hidden={flipped}>
            <Markdown text={card.front} className="!text-lg !text-slate-900 dark:!text-white" />
          </CardFace>
          <CardFace label="Answer" hidden={!flipped} back>
            <Markdown text={card.back} className="!text-base" />
          </CardFace>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {card.subjectName && <Badge>{card.subjectName}</Badge>}
        {card.conceptLabel && <Badge tone="blue">{card.conceptLabel}</Badge>}
        {card.lapses > 0 && <Badge tone="amber">{card.lapses} lapse{card.lapses === 1 ? '' : 's'}</Badge>}
        {sourceHref && (
          <Link to={sourceHref} className="inline-flex items-center gap-1 font-semibold text-[#3555F5] hover:underline">
            <BookOpen className="w-3.5 h-3.5" aria-hidden /> Source{card.sourcePage ? `, p. ${card.sourcePage}` : ''}
          </Link>
        )}
      </div>

      <Card className="p-4 space-y-3">
        <ConfidencePicker value={confidence} onChange={setConfidence} disabled={submitting} label="How sure were you?" />
        {!flipped ? (
          <Button className="w-full" variant="secondary" icon={RotateCcw} onClick={() => setFlipped(true)}>
            Show answer <kbd className="ml-1 text-[10px] text-slate-400">Space</kbd>
          </Button>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Rate how well you remembered">
              {RATINGS.map(r => (
                <button key={r.value} type="button" disabled={confidence == null || submitting} onClick={() => rate(r.value)}
                  className={cx('rounded-2xl px-3 py-2.5 text-white text-sm font-semibold flex flex-col items-center disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#3555F5]', r.cls)}>
                  <span>{r.label} <kbd className="text-[10px] opacity-70">{r.value}</kbd></span>
                  {card.preview?.[String(r.value)] && <span className="text-[11px] font-medium opacity-90">{card.preview[String(r.value)]}</span>}
                </button>
              ))}
            </div>
            {confidence == null && <p className="text-xs text-slate-400 text-center">Pick Guess, Unsure or Sure first.</p>}
          </>
        )}
      </Card>
    </div>
  );
}

function CardFace({ label, hidden, back, children }) {
  return (
    <div aria-hidden={hidden}
      className="absolute inset-0 rounded-3xl border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm p-6 sm:p-8 flex flex-col overflow-y-auto"
      style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden', transform: back ? 'rotateY(180deg)' : 'none' }}>
      <span className={cx('text-[11px] font-bold uppercase tracking-wide mb-3', back ? 'text-emerald-600' : 'text-[#3555F5]')}>{label}</span>
      <div className="flex-1 flex items-center">{children}</div>
      {!back && <span className="text-[11px] text-slate-400 mt-3">Click or press Space to flip</span>}
    </div>
  );
}

function SessionSummary({ stats, onAgain, onAhead, onManage, ahead }) {
  const { reviewed, ratings, sureWrong, xp, startedAt } = stats;
  const remembered = ratings[3] + ratings[4];
  return (
    <Card className="p-6 max-w-2xl mx-auto text-center space-y-5">
      <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center">
        <PartyPopper className="w-7 h-7 text-emerald-600" aria-hidden />
      </div>
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">Session complete</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {reviewed} card{reviewed === 1 ? '' : 's'} reviewed in {formatDuration((Date.now() - startedAt) / 1000)}
          {reviewed > 0 && ` · ${Math.round((remembered / reviewed) * 100)}% remembered well`}
          {xp > 0 && ` · +${xp} XP`}
        </p>
      </div>
      <dl className="grid grid-cols-4 gap-2">
        {RATINGS.map(r => (
          <div key={r.value} className="rounded-2xl bg-slate-50 dark:bg-slate-800 p-3">
            <dt className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{r.label}</dt>
            <dd className="text-lg font-bold text-slate-900 dark:text-white">{ratings[r.value]}</dd>
          </div>
        ))}
      </dl>
      {sureWrong > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 rounded-2xl p-3">
          {sureWrong} card{sureWrong === 1 ? ' was' : 's were'} rated "Again" while you felt sure. These come back sooner and are tracked as possible misconceptions.
        </p>
      )}
      <div className="flex flex-wrap gap-2 justify-center">
        <Button icon={RefreshCw} onClick={onAgain}>Check for due cards</Button>
        {!ahead && <Button variant="secondary" icon={FastForward} onClick={onAhead}>Review ahead</Button>}
        <Button variant="secondary" icon={Layers} onClick={onManage}>Manage cards</Button>
      </div>
    </Card>
  );
}
