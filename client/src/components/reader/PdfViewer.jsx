// PDF rendering with pdf.js: continuous pages, lazy canvas + selectable text layer, zoom, page tracking and passage marks.
import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { materials as materialsApi } from '../../services/api';
import { ErrorState, Skeleton } from '../ui';
import { findPassage } from './passage';
import './pdfReader.css';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const PAGE_GAP = 16;

/** Mark text-layer spans that cover each mark's text. Returns the first span of the passage mark, if any. */
function applyMarks(items, divs, marks) {
  divs.forEach(d => d.classList.remove('so-mark-highlight', 'so-mark-passage'));
  if (!marks?.length || !divs.length) return null;
  let full = '';
  const starts = items.map(it => {
    const s = full.length;
    full += it.str;
    if (it.hasEOL) full += ' ';
    return s;
  });
  let firstPassage = null;
  for (const mark of marks) {
    const r = findPassage(full, mark.text);
    if (!r) continue;
    const cls = mark.kind === 'passage' ? 'so-mark-passage' : 'so-mark-highlight';
    items.forEach((it, i) => {
      const s = starts[i];
      const e = s + it.str.length;
      if (e > r.start && s < r.end && it.str.trim() && divs[i]) {
        divs[i].classList.add(cls);
        if (mark.kind === 'passage' && !firstPassage) firstPassage = divs[i];
      }
    });
  }
  return firstPassage;
}

const PdfPage = memo(function PdfPage({ pdf, pageNumber, scale, defaultSize, marks, registerRef, onPassageEl }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const textRef = useRef(null);
  const textState = useRef({ items: [], divs: [] });
  const [near, setNear] = useState(false);
  const [size, setSize] = useState(null); // unscaled {width, height}
  const [rendered, setRendered] = useState(false);
  const marksRef = useRef(marks);
  marksRef.current = marks;

  useEffect(() => {
    registerRef(pageNumber, wrapRef.current);
    return () => registerRef(pageNumber, null);
  }, [pageNumber, registerRef]);

  // Render only pages near the viewport
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '150% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) {
      // Free memory for far-away pages
      const c = canvasRef.current;
      if (c) { c.width = 0; c.height = 0; }
      textRef.current?.replaceChildren();
      textState.current = { items: [], divs: [] };
      setRendered(false);
      return undefined;
    }
    let cancelled = false;
    let renderTask = null;
    let textLayer = null;
    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        setSize(s => (s && s.width === base.width && s.height === base.height ? s : { width: base.width, height: base.height }));
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        renderTask = page.render({ canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
        await renderTask.promise;
        if (cancelled) return;
        const content = await page.getTextContent();
        if (cancelled) return;
        const container = textRef.current;
        container.replaceChildren();
        textLayer = new pdfjsLib.TextLayer({ textContentSource: content, container, viewport });
        await textLayer.render();
        if (cancelled) return;
        // Explicit size (the library uses CSS round(), which older browsers ignore)
        const { pageWidth, pageHeight } = viewport.rawDims;
        container.style.width = `${pageWidth * scale}px`;
        container.style.height = `${pageHeight * scale}px`;
        textState.current = { items: content.items.filter(it => it.str !== undefined), divs: textLayer.textDivs };
        setRendered(true);
      } catch (err) {
        if (!cancelled && err?.name !== 'RenderingCancelledException' && err?.name !== 'AbortException') {
          console.warn(`PDF page ${pageNumber} failed to render`, err);
        }
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
      setRendered(false);
    };
  }, [near, pdf, pageNumber, scale]);

  // (Re)apply highlight / passage marks whenever they change or the text layer is rebuilt
  useEffect(() => {
    if (!rendered) return;
    const first = applyMarks(textState.current.items, textState.current.divs, marks);
    if (first) onPassageEl?.(pageNumber, first);
  }, [rendered, marks, pageNumber, onPassageEl]);

  const s = size || defaultSize;
  return (
    <div ref={wrapRef} data-page={pageNumber} className="so-pdf-page mx-auto shadow-sm rounded-sm scroll-mt-32"
      style={{ width: s.width * scale, height: s.height * scale, '--scale-factor': scale, marginBottom: PAGE_GAP }}
      aria-label={`Page ${pageNumber}`} role="group">
      <canvas ref={canvasRef} aria-hidden />
      <div ref={textRef} className="textLayer" />
      {!rendered && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300 select-none" aria-hidden>
          {pageNumber}
        </div>
      )}
    </div>
  );
});

/**
 * Props: materialId, zoom ('fit' | number), onScale(scale), onLoaded({numPages}), onPageChange(page, inView),
 * marksByPage: Map<page, {text, kind:'highlight'|'passage', id}[]>, onPassageEl(page, element)
 * Ref: { scrollToPage(page) }
 */
const PdfViewer = forwardRef(function PdfViewer({ materialId, zoom, onScale, onLoaded, onPageChange, marksByPage, onPassageEl }, ref) {
  const containerRef = useRef(null);
  const pageEls = useRef(new Map());
  const ratios = useRef(new Map());
  const pageObserver = useRef(null);
  const [doc, setDoc] = useState(null); // {pdf, numPages, base: {width, height}}
  const [error, setError] = useState(null);
  const [width, setWidth] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const cbRef = useRef({ onPageChange, onLoaded, onScale });
  cbRef.current = { onPageChange, onLoaded, onScale };

  // Load the document
  useEffect(() => {
    let cancelled = false;
    let task = null;
    setDoc(null);
    setError(null);
    (async () => {
      try {
        const buf = await materialsApi.fetchFile(materialId);
        if (cancelled) return;
        task = pdfjsLib.getDocument({
          data: new Uint8Array(buf),
          // Copied into public/pdfjs by scripts/copy-pdfjs-assets.mjs
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
          wasmUrl: '/pdfjs/wasm/',
          iccUrl: '/pdfjs/iccs/',
        });
        const pdf = await task.promise;
        if (cancelled) { pdf.destroy(); return; }
        const first = await pdf.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        setDoc({ pdf, numPages: pdf.numPages, base: { width: vp.width, height: vp.height } });
      } catch (err) {
        if (!cancelled) setError(err?.name === 'PasswordException' ? new Error('This PDF is password protected.') : err);
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy();
    };
  }, [materialId, attempt]);

  useEffect(() => () => { doc?.pdf?.destroy(); }, [doc]);
  // After the pages are in the DOM, so the parent can scroll to one
  useEffect(() => { if (doc) cbRef.current.onLoaded?.({ numPages: doc.numPages }); }, [doc]);

  // Track available width for fit-to-width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  const fitScale = doc && width ? Math.max(0.3, Math.min(2.5, (width - 8) / doc.base.width)) : 1;
  const scale = zoom === 'fit' ? fitScale : zoom;
  useEffect(() => { if (doc) cbRef.current.onScale?.(scale); }, [scale, doc]);

  // Current page = the page with the largest visible share
  useEffect(() => {
    if (!doc) return undefined;
    const io = new IntersectionObserver(entries => {
      for (const e of entries) ratios.current.set(Number(e.target.dataset.page), e.intersectionRatio);
      let best = 0;
      let bestRatio = 0;
      for (const [p, r] of ratios.current) if (r > bestRatio || (r === bestRatio && r > 0 && p < best)) { best = p; bestRatio = r; }
      cbRef.current.onPageChange?.(best || null, bestRatio > 0);
    }, { threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
    pageObserver.current = io;
    pageEls.current.forEach(el => el && io.observe(el));
    return () => { io.disconnect(); pageObserver.current = null; ratios.current.clear(); };
  }, [doc]);

  const registerRef = useCallback((page, el) => {
    const prev = pageEls.current.get(page);
    if (prev && pageObserver.current) pageObserver.current.unobserve(prev);
    if (el) {
      pageEls.current.set(page, el);
      pageObserver.current?.observe(el);
    } else {
      pageEls.current.delete(page);
    }
  }, []);

  useImperativeHandle(ref, () => ({
    scrollToPage(page, opts = {}) {
      const el = pageEls.current.get(page);
      el?.scrollIntoView({ block: 'start', behavior: opts.smooth ? 'smooth' : 'auto' });
    },
  }), []);

  if (error) {
    return <ErrorState error={error.message ? error : new Error('Could not open this PDF.')} onRetry={() => setAttempt(a => a + 1)} />;
  }

  return (
    <div ref={containerRef} className="w-full overflow-x-auto">
      {!doc ? (
        <div className="space-y-4" role="status" aria-label="Loading PDF">
          <Skeleton className="w-full max-w-2xl mx-auto aspect-[3/4] rounded-sm" />
        </div>
      ) : (
        <div className="min-w-fit">
          {Array.from({ length: doc.numPages }, (_, i) => i + 1).map(n => (
            <PdfPage key={n} pdf={doc.pdf} pageNumber={n} scale={scale} defaultSize={doc.base}
              marks={marksByPage?.get(n)} registerRef={registerRef} onPassageEl={onPassageEl} />
          ))}
        </div>
      )}
    </div>
  );
});

export default PdfViewer;
