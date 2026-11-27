// Floating toolbar shown when text is selected inside the reader: Ask AI, Make flashcard, Clip to note, Highlight.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, Layers, Scissors, Highlighter } from 'lucide-react';
import { cx } from '../ui';

const MAX_TEXT = 4000;

function selectionInfo(container) {
  const sel = window.getSelection?.();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (text.length < 3) return null;
  const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  const pageEl = startEl?.closest?.('[data-page]');
  const rect = range.getBoundingClientRect();
  return { text: text.slice(0, MAX_TEXT), page: pageEl ? Number(pageEl.dataset.page) : null, rect };
}

/**
 * containerRef: element whose selections count. onAction(action, {text, page}) with action in ask|flashcard|clip|highlight.
 * busy: action currently running (shows spinner state).
 */
export default function SelectionToolbar({ containerRef, onAction, busy }) {
  const [info, setInfo] = useState(null);
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 639px)').matches);
  const barRef = useRef(null);
  const timer = useRef(null);

  const update = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    // Keep the bar while keyboard focus is inside it
    if (barRef.current?.contains(document.activeElement)) return;
    setInfo(selectionInfo(el));
  }, [containerRef]);

  useEffect(() => {
    const onSel = () => { clearTimeout(timer.current); timer.current = setTimeout(update, 120); };
    const onScroll = () => setInfo(i => (i ? selectionInfo(containerRef.current) || i : i));
    const mq = window.matchMedia?.('(max-width: 639px)');
    const onMq = e => setNarrow(e.matches);
    document.addEventListener('selectionchange', onSel);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    mq?.addEventListener?.('change', onMq);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('selectionchange', onSel);
      window.removeEventListener('scroll', onScroll, { capture: true });
      mq?.removeEventListener?.('change', onMq);
    };
  }, [update, containerRef]);

  if (!info) return null;

  const run = action => {
    const payload = { text: info.text, page: info.page };
    onAction(action, payload);
    window.getSelection?.()?.removeAllRanges();
    setInfo(null);
  };

  const W = 340;
  const style = narrow ? undefined : (() => {
    const top = info.rect.top > 70 ? info.rect.top - 52 : info.rect.bottom + 10;
    const left = Math.max(8, Math.min(window.innerWidth - W - 8, info.rect.left + info.rect.width / 2 - W / 2));
    return { top, left, width: W };
  })();

  const btn = 'flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-semibold text-white hover:bg-white/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-50';
  return (
    <div ref={barRef} role="toolbar" aria-label="Actions for selected text" style={style}
      onMouseDown={e => e.preventDefault()}
      onKeyDown={e => { if (e.key === 'Escape') { setInfo(null); window.getSelection?.()?.removeAllRanges(); } }}
      className={cx('z-40 flex items-center gap-0.5 p-1 rounded-2xl bg-slate-900 dark:bg-slate-700 shadow-2xl animate-fade-in',
        narrow ? 'fixed inset-x-3 bottom-4' : 'fixed')}>
      <button type="button" className={btn} onClick={() => run('ask')} disabled={Boolean(busy)} aria-label="Ask AI to explain">
        <Sparkles className="w-3.5 h-3.5" aria-hidden /> Ask AI
      </button>
      <button type="button" className={btn} onClick={() => run('flashcard')} disabled={Boolean(busy)} aria-label="Make flashcard">
        <Layers className="w-3.5 h-3.5" aria-hidden /> Flashcard
      </button>
      <button type="button" className={btn} onClick={() => run('clip')} disabled={Boolean(busy)} aria-label="Clip to note">
        <Scissors className="w-3.5 h-3.5" aria-hidden /> Clip
      </button>
      <button type="button" className={btn} onClick={() => run('highlight')} disabled={Boolean(busy)}>
        <Highlighter className="w-3.5 h-3.5" aria-hidden /> Highlight
      </button>
    </div>
  );
}
