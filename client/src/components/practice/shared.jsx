// Small building blocks shared by the practice, gaps, graph and past-paper pages.
import React, { useCallback, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ArrowRight } from 'lucide-react';
import { cx } from '../ui';

/** Confidence levels sent to the API as 1-3. */
export const CONFIDENCE = [
  { value: 1, label: 'Guess', key: 'g' },
  { value: 2, label: 'Unsure', key: 'u' },
  { value: 3, label: 'Sure', key: 's' },
];

/** Accessible segmented control for confidence. Keys G / U / S are wired by the parent. */
export function ConfidencePicker({ value, onChange, disabled, label = 'How confident are you?', className }) {
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      <span aria-hidden className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
        {CONFIDENCE.map(c => (
          <button key={c.value} type="button" role="radio" aria-checked={value === c.value} disabled={disabled}
            onClick={() => onChange(c.value)}
            className={cx('px-3 py-1 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50',
              value === c.value ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white')}>
            {c.label}
            <kbd className="ml-1 hidden sm:inline text-[10px] text-slate-400 uppercase">{c.key}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Turn an ApiError from an AI-backed endpoint into a message a student understands. */
export function aiErrorMessage(err, what = 'This feature') {
  if (!err) return '';
  if (err.code === 'ai_unavailable' || err.status === 503) {
    return `${what} needs the AI service, which is not configured on this server right now. The rest of Learnify keeps working.`;
  }
  if (err.status === 429) return 'The AI is busy (rate limit reached). Wait a minute and try again.';
  if (err.status === 502 || err.status === 504) return 'The AI service did not answer in time. Please try again.';
  return err.message || 'Something went wrong.';
}

/** Where a citation should open: the reader (material + page/chunk) or a note. */
export function citationHref(c) {
  if (!c) return null;
  if (typeof c.link === 'string' && c.link.startsWith('/')) return c.link;
  if (c.materialId) {
    const p = new URLSearchParams();
    if (c.page) p.set('page', c.page);
    if (c.chunkId) p.set('chunk', c.chunkId);
    const s = p.toString();
    return `/materials/${c.materialId}${s ? `?${s}` : ''}`;
  }
  if (c.noteId) return `/notes?id=${c.noteId}`;
  return null;
}

/** Server labels already end with "p.N" for paged sources; only add the page when it is missing. */
const withPage = c => {
  const label = c.label || 'Source';
  return c.page && !/p\.\s?\d+$/.test(label) ? `${label}, p. ${c.page}` : label;
};

export function CitationLink({ citation, className }) {
  const href = citationHref(citation);
  if (!citation) return null;
  const text = withPage(citation);
  if (!href) return <span className={cx('text-xs text-slate-500', className)}>{text}</span>;
  return (
    <Link to={href} className={cx('inline-flex items-center gap-1 text-xs font-semibold text-[#3555F5] hover:underline', className)}>
      <BookOpen className="w-3.5 h-3.5" aria-hidden /> {text}
    </Link>
  );
}

/** List of citations (passages) with snippet and a link to the reader. */
export function CitationList({ citations = [], title = 'Sources', emptyText }) {
  if (!citations?.length) return emptyText ? <p className="text-xs text-slate-400">{emptyText}</p> : null;
  return (
    <div>
      {title && <h4 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">{title}</h4>}
      <ul className="space-y-2">
        {citations.map((c, i) => {
          const href = citationHref(c);
          return (
            <li key={`${c.tag || ''}-${c.chunkId || i}`} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                {c.tag && <span className="px-1.5 rounded-md bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 text-[10px] font-bold">{c.tag}</span>}
                <span className="truncate">{withPage(c)}</span>
              </div>
              {c.snippet && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-3">{c.snippet}</p>}
              {href && (
                <Link to={href} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#3555F5] hover:underline">
                  Open in reader <ArrowRight className="w-3 h-3" aria-hidden />
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Circular score indicator. */
export function ScoreRing({ value = 0, max = 100, size = 104, label, sublabel }) {
  const pctVal = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const color = pctVal >= 0.8 ? '#10B981' : pctVal >= 0.5 ? '#F59E0B' : '#EF4444';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img"
      aria-label={label || `Score ${Math.round(value)} out of ${max}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-slate-100 dark:stroke-slate-800" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} stroke={color} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pctVal)} style={{ transition: 'stroke-dashoffset .6s ease' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl font-bold text-slate-900 dark:text-white leading-none">
          {Number.isInteger(value) ? value : Math.round(value * 10) / 10}
          {max !== 100 && <span className="text-xs text-slate-400 font-semibold">/{max}</span>}
          {max === 100 && <span className="text-xs text-slate-400 font-semibold">%</span>}
        </span>
        {sublabel && <span className="text-[10px] font-semibold text-slate-400 mt-0.5">{sublabel}</span>}
      </div>
    </div>
  );
}

/** "45% → 58%" mastery change chip. */
export function MasteryChange({ mastery, label }) {
  if (!mastery || mastery.before == null || mastery.after == null) return null;
  const before = Math.round(mastery.before);
  const after = Math.round(mastery.after);
  const up = after > before;
  const down = after < before;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
      {label && <span className="text-slate-400">{label}</span>}
      Mastery {before}%
      <ArrowRight className="w-3 h-3" aria-hidden />
      <span className={up ? 'text-emerald-600 dark:text-emerald-400' : down ? 'text-rose-600 dark:text-rose-400' : ''}>{after}%</span>
      <span className="sr-only">{up ? '(increased)' : down ? '(decreased)' : '(unchanged)'}</span>
    </span>
  );
}

/** Format a 0-100 number as a percentage. */
export const pct = v => (v == null || Number.isNaN(Number(v)) ? '—' : `${Math.round(Number(v))}%`);

/** Plain bullet list with an icon per row. */
export function IconList({ items = [], icon: Icon, iconClass, empty }) {
  if (!items?.length) return empty ? <p className="text-xs text-slate-400">{empty}</p> : null;
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
          {Icon && <Icon className={cx('w-4 h-4 mt-0.5 shrink-0', iconClass)} aria-hidden />}
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

/** True when a keyboard event comes from a text field (so page shortcuts should not fire). */
export function isTypingTarget(e) {
  const t = e.target;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

/** Parse an integer query param; undefined when absent/invalid. */
export const intParam = v => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** mm:ss or h:mm:ss */
export function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return h ? `${h}:${mm}:${String(sec).padStart(2, '0')}` : `${mm}:${String(sec).padStart(2, '0')}`;
}

/**
 * Stable function identity that always calls the latest `fn`.
 * The shared Modal re-runs its focus effect whenever `onClose` changes, so pass it stable callbacks.
 */
export function useStableCallback(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current?.(...args), []);
}

/** window keydown listener bound once; always calls the latest handler (no stale closures between render and effect). */
export function useWindowKeydown(handler, enabled = true) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!enabled) return undefined;
    const onKey = e => ref.current?.(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
