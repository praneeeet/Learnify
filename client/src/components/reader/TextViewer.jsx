// Readable text view for non-PDF materials (DOCX, slides, text, web pages, video transcripts) built from /content pages.
import React, { forwardRef, memo, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { cx } from '../ui';
import { findPassage, segmentText } from './passage';

const SECTION_LABEL = { SLIDES: 'Slide', VIDEO: 'Part', PDF: 'Page' };

/** Drop the overlap that consecutive chunks of the same page usually share. */
function joinTexts(prev, next) {
  if (!prev) return next;
  const probe = next.slice(0, 80);
  if (probe.length >= 30) {
    const tailStart = Math.max(0, prev.length - 1200);
    const at = prev.indexOf(probe, tailStart);
    if (at >= 0 && next.startsWith(prev.slice(at))) return prev + next.slice(prev.length - at);
  }
  return `${prev}\n\n${next}`;
}

/** Group content entries by page number, keeping order. */
export function groupPages(pages = []) {
  const map = new Map();
  for (const p of pages) {
    const key = Number(p.page) || map.size + 1;
    const cur = map.get(key);
    if (cur) {
      cur.text = joinTexts(cur.text, p.text || '');
      if (!cur.heading && p.heading) cur.heading = p.heading;
    } else {
      map.set(key, { page: key, heading: p.heading || '', text: p.text || '' });
    }
  }
  return [...map.values()].sort((a, b) => a.page - b.page);
}

const Section = memo(function Section({ section, label, marks, mono, onPassageEl }) {
  const ref = useRef(null);
  const segments = useMemo(() => {
    const ranges = [];
    (marks || []).forEach(m => {
      const r = findPassage(section.text, m.text);
      if (r) ranges.push({ ...r, kind: m.kind, id: m.id });
    });
    // Passage on top of highlights
    ranges.sort((a, b) => (a.kind === 'passage') - (b.kind === 'passage'));
    return segmentText(section.text, ranges);
  }, [section.text, marks]);

  useEffect(() => {
    const el = ref.current?.querySelector('mark[data-kind="passage"]');
    if (el) onPassageEl?.(section.page, el);
  }, [segments, section.page, onPassageEl]);

  return (
    <section ref={ref} data-page={section.page} className="scroll-mt-32 py-5 border-b border-slate-100 dark:border-slate-800 last:border-0"
      aria-labelledby={`sec-${section.page}`}>
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1">{label} {section.page}</p>
      <h2 id={`sec-${section.page}`} className={cx('font-bold text-slate-900 dark:text-white mb-2', section.heading ? 'text-lg' : 'sr-only')}>
        {section.heading || `${label} ${section.page}`}
      </h2>
      <div className={cx('whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200',
        mono ? 'font-mono text-xs leading-relaxed bg-slate-50 dark:bg-slate-950 rounded-xl p-3 overflow-x-auto' : 'text-[15px] leading-7')}>
        {segments.map((s, i) => (s.kind ? (
          <mark key={i} data-kind={s.kind}
            className={cx('rounded px-0.5 text-inherit', s.kind === 'passage' ? 'bg-blue-100 dark:bg-blue-900/60 ring-1 ring-blue-300 dark:ring-blue-700' : 'bg-yellow-200/80 dark:bg-yellow-500/30')}>
            {s.text}
          </mark>
        ) : <React.Fragment key={i}>{s.text}</React.Fragment>))}
      </div>
    </section>
  );
});

/**
 * Props: sections (from groupPages), type, marksByPage, onPageChange(page, inView), onPassageEl(page, el)
 * Ref: { scrollToPage(page) }
 */
const TextViewer = forwardRef(function TextViewer({ sections, type, marksByPage, onPageChange, onPassageEl }, ref) {
  const rootRef = useRef(null);
  const cb = useRef(onPageChange);
  cb.current = onPageChange;
  const label = SECTION_LABEL[String(type).toUpperCase()] || 'Section';
  const mono = ['CODE', 'DATA'].includes(String(type).toUpperCase());

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const els = Array.from(root.querySelectorAll('section[data-page]'));
    let current = sections[0]?.page || null;
    const visible = new Set();
    // A thin "reading line" 30% down the viewport decides the current section
    const lineIo = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) current = Number(e.target.dataset.page); });
      cb.current?.(current, visible.size > 0);
    }, { rootMargin: '-30% 0px -69% 0px' });
    const viewIo = new IntersectionObserver(entries => {
      entries.forEach(e => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
      cb.current?.(current, visible.size > 0);
    });
    els.forEach(el => { lineIo.observe(el); viewIo.observe(el); });
    return () => { lineIo.disconnect(); viewIo.disconnect(); };
  }, [sections]);

  useImperativeHandle(ref, () => ({
    scrollToPage(page, opts = {}) {
      const els = Array.from(rootRef.current?.querySelectorAll('section[data-page]') || []);
      const el = els.find(e => Number(e.dataset.page) >= page) || els[els.length - 1];
      el?.scrollIntoView({ block: 'start', behavior: opts.smooth ? 'smooth' : 'auto' });
    },
  }), []);

  return (
    <article ref={rootRef} className="max-w-3xl mx-auto">
      {sections.map(s => (
        <Section key={s.page} section={s} label={label} mono={mono} marks={marksByPage?.get(s.page)} onPassageEl={onPassageEl} />
      ))}
    </article>
  );
});

export default TextViewer;
