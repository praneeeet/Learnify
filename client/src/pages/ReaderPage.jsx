// Reader for one material (/materials/:id?page&chunk): PDF via pdf.js or text sections, selection actions,
// highlights, reading tracker, understanding checkpoints and a side panel (bottom sheet on mobile).
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2, Brain, PanelRight, Download, ExternalLink,
  X, Quote, FileQuestion,
} from 'lucide-react';
import { materials as materialsApi, reader as readerApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, EmptyState, ErrorState, IconButton, PageLoader, ProgressBar, cx } from '../components/ui';
import TextViewer, { groupPages } from '../components/reader/TextViewer';
import SelectionToolbar from '../components/reader/SelectionToolbar';
import ReaderSidebar from '../components/reader/ReaderSidebar';
import CheckpointCard from '../components/reader/CheckpointCard';
import ActionNotice from '../components/reader/ActionNotice';
import useReadingTracker from '../components/reader/useReadingTracker';
import { cleanSnippet } from '../components/reader/passage';
import { STATUS_META, isProcessing, typeMeta, youtubeId } from '../components/materials/materialMeta';

// pdf.js is large: load it only when a PDF is opened
const PdfViewer = lazy(() => import('../components/reader/PdfViewer'));

const POLL_MS = 3000;
const CHECKPOINT_EVERY = 5;

export default function ReaderPage() {
  const { id } = useParams();
  // Remount for each material so no state leaks between documents
  return <Reader key={id} id={Number(id)} />;
}

function Reader({ id }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const viewerRef = useRef(null);
  const contentRef = useRef(null);

  const initialPage = Math.max(1, Number(params.get('page')) || 1);
  const chunkParam = params.get('chunk');
  const navSnippet = location.state?.snippet || params.get('snippet') || '';

  // ------------------------------------------------------------------ material + polling
  const [mat, setMat] = useState({ loading: true, error: null, material: null, concepts: [] });
  const loadMaterial = useCallback(async (silent = false) => {
    if (!silent) setMat(s => ({ ...s, loading: true, error: null }));
    try {
      const res = await materialsApi.get(id);
      setMat({ loading: false, error: null, material: res.material, concepts: res.concepts || [] });
    } catch (err) {
      if (!silent) setMat(s => ({ ...s, loading: false, error: err }));
    }
  }, [id]);
  useEffect(() => { loadMaterial(); }, [loadMaterial]);
  const material = mat.material;
  const processing = isProcessing(material);
  useEffect(() => {
    if (!processing) return undefined;
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadMaterial(true); }, POLL_MS);
    return () => clearInterval(t);
  }, [processing, loadMaterial]);

  const type = String(material?.type || '').toUpperCase();
  const isPdf = type === 'PDF' && material?.hasFile !== false;
  const meta = typeMeta(type);
  const pageLabel = isPdf ? 'Page' : type === 'SLIDES' ? 'Slide' : type === 'VIDEO' ? 'Part' : 'Section';
  const videoId = youtubeId(material?.sourceUrl);

  // ------------------------------------------------------------------ text content (non-PDF, or to resolve ?chunk)
  const ready = material?.ingestStatus === 'ready';
  const wantContent = Boolean(material) && ready && (!isPdf || (chunkParam && !navSnippet));
  const [content, setContent] = useState({ loading: false, error: null, raw: null, chunks: null });
  const loadContent = useCallback(async () => {
    setContent({ loading: true, error: null, raw: null, chunks: null });
    try {
      const res = await materialsApi.content(id);
      setContent({ loading: false, error: null, raw: res.pages || [], chunks: res.chunks || [] });
    } catch (err) {
      setContent({ loading: false, error: err, raw: null, chunks: null });
    }
  }, [id]);
  useEffect(() => { if (wantContent) loadContent(); }, [wantContent, loadContent]);
  const sections = useMemo(() => (content.raw ? groupPages(content.raw) : null), [content.raw]);

  // ------------------------------------------------------------------ passage (?chunk / citation) handling
  const [passage, setPassage] = useState(() => (chunkParam || navSnippet
    ? { page: initialPage, snippet: cleanSnippet(navSnippet), chunk: chunkParam, nonce: 1 } : null));
  const passageRef = useRef(passage);
  passageRef.current = passage;
  const scrolledNonce = useRef(null);

  // Snippet missing: look the chunk up in the content pages when they carry chunk ids
  useEffect(() => {
    if (!passage || passage.snippet || !passage.chunk || !content.raw) return;
    const exact = content.chunks?.find(c => String(c.id) === String(passage.chunk));
    if (exact) { setPassage(p => ({ ...p, page: Number(exact.page) || p.page, snippet: cleanSnippet(exact.snippet) })); return; }
    const hit = content.raw.find(p => String(p.chunkId) === String(passage.chunk)
      || (Array.isArray(p.chunkIds) && p.chunkIds.map(String).includes(String(passage.chunk))));
    if (hit?.text) setPassage(p => ({ ...p, page: Number(hit.page) || p.page, snippet: cleanSnippet(hit.text.slice(0, 400)) }));
  }, [content.raw, passage]);

  const onPassageEl = useCallback((page, el) => {
    const p = passageRef.current;
    if (!p || p.page !== page || scrolledNonce.current === p.nonce) return;
    scrolledNonce.current = p.nonce;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, []);

  // ------------------------------------------------------------------ navigation
  const [current, setCurrent] = useState({ page: initialPage, inView: true });
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState('fit');
  const [scale, setScale] = useState(1);
  const [pageInput, setPageInput] = useState(String(initialPage));
  const pageInputFocused = useRef(false);
  const initialScrollDone = useRef(false);

  const onPageChange = useCallback((page, inView) => {
    setCurrent(c => {
      const p = page ?? c.page;
      return c.page === p && c.inView === inView ? c : { page: p, inView };
    });
  }, []);
  useEffect(() => { if (!pageInputFocused.current) setPageInput(String(current.page)); }, [current.page]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [tab, setTab] = useState('about');

  const jump = useCallback((page, snippet) => {
    if (snippet !== undefined) {
      setPassage(snippet ? { page, snippet: cleanSnippet(snippet), nonce: Date.now() } : null);
    }
    viewerRef.current?.scrollToPage(page, { smooth: true });
    setSheetOpen(false);
  }, []);

  const doInitialScroll = useCallback(() => {
    if (initialScrollDone.current) return;
    initialScrollDone.current = true;
    if (initialPage > 1 || passageRef.current) viewerRef.current?.scrollToPage(passageRef.current?.page || initialPage);
  }, [initialPage]);

  const onPdfLoaded = useCallback(({ numPages }) => {
    setTotalPages(numPages);
    requestAnimationFrame(doInitialScroll);
  }, [doInitialScroll]);

  useEffect(() => {
    if (isPdf || !sections?.length) return;
    setTotalPages(sections[sections.length - 1].page);
    requestAnimationFrame(doInitialScroll);
  }, [sections, isPdf, doInitialScroll]);

  // Same material, new ?page / ?chunk (e.g. a search result clicked while reading)
  const lastKey = useRef(location.key);
  useEffect(() => {
    if (lastKey.current === location.key) return;
    lastKey.current = location.key;
    const page = Math.max(1, Number(params.get('page')) || 1);
    if (params.get('chunk') || navSnippet) setPassage({ page, snippet: cleanSnippet(navSnippet), chunk: params.get('chunk'), nonce: Date.now() });
    viewerRef.current?.scrollToPage(page, { smooth: true });
  }, [location.key, params, navSnippet]);

  const sectionPages = useMemo(() => (sections || []).map(s => s.page), [sections]);
  const step = dir => {
    if (isPdf) {
      const next = Math.min(Math.max(1, current.page + dir), totalPages || 1);
      viewerRef.current?.scrollToPage(next, { smooth: true });
    } else if (sectionPages.length) {
      const idx = Math.max(0, sectionPages.findIndex(p => p >= current.page));
      const next = sectionPages[Math.min(sectionPages.length - 1, Math.max(0, idx + dir))];
      viewerRef.current?.scrollToPage(next, { smooth: true });
    }
  };
  const submitPage = e => {
    e.preventDefault();
    const n = Math.round(Number(pageInput));
    if (!n || n < 1) { setPageInput(String(current.page)); return; }
    jump(Math.min(n, totalPages || n));
  };

  // ------------------------------------------------------------------ highlights, reading stats
  const highlights = useAsync(() => materialsApi.highlights(id).then(r => r.highlights || []), [id]);
  const reading = useAsync(() => materialsApi.reading(id), [id]);
  const reloadReading = reading.reload;
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') reloadReading(); }, 90000);
    return () => clearInterval(t);
  }, [reloadReading]);

  const marksByPage = useMemo(() => {
    const m = new Map();
    const add = (page, mark) => { if (!m.has(page)) m.set(page, []); m.get(page).push(mark); };
    (highlights.data || []).forEach(h => { if (h.page && h.text) add(h.page, { text: h.text, kind: 'highlight', id: h.id }); });
    if (passage?.snippet) add(passage.page, { text: passage.snippet, kind: 'passage', id: `p${passage.nonce}` });
    return m;
  }, [highlights.data, passage]);

  async function deleteHighlight(h) {
    highlights.setData(list => (list || []).filter(x => x.id !== h.id));
    try {
      await readerApi.removeHighlight(h.id);
    } catch (err) {
      highlights.setData(list => [...(list || []), h]);
      toast.error(err);
    }
  }

  // ------------------------------------------------------------------ checkpoints
  const [checkpoint, setCheckpoint] = useState(null); // {page, key}
  const [offer, setOffer] = useState(false);
  const readPages = useRef(new Set());
  const lastOffer = useRef(0);
  const openCheckpoint = useCallback(() => {
    setCheckpoint({ page: current.page, key: Date.now() });
    setOffer(false);
    lastOffer.current = readPages.current.size;
    setSheetOpen(false);
  }, [current.page]);
  const onPageRead = useCallback(page => {
    readPages.current.add(page);
    if (readPages.current.size - lastOffer.current >= CHECKPOINT_EVERY) setOffer(o => o || true);
  }, []);
  const dismissOffer = () => { setOffer(false); lastOffer.current = readPages.current.size; };

  const viewerReady = isPdf ? totalPages > 0 : Boolean(sections?.length);
  useReadingTracker({ materialId: id, page: current.page, inView: current.inView, enabled: viewerReady, onPageRead });

  // ------------------------------------------------------------------ selection actions
  const [ask, setAsk] = useState(null);
  const askSeq = useRef(0);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const aiMsg = err => (err?.status === 503 ? 'The AI tutor is not available right now (no AI key configured on the server).' : err);

  async function onSelectionAction(action, { text, page }) {
    const p = page || current.page;
    if (action === 'ask') {
      const seq = ++askSeq.current;
      setTab('ask');
      setSheetOpen(true);
      setAsk({ text, loading: true });
      try {
        const r = await readerApi.explain({ text, materialId: id, page: p });
        if (seq === askSeq.current) setAsk({ text, answer: r.answer, citations: r.citations || [] });
      } catch (err) {
        if (seq === askSeq.current) setAsk({ text, error: err });
      }
      return;
    }
    setBusy(action);
    try {
      if (action === 'flashcard') {
        const { card } = await readerApi.flashcard({ text, materialId: id, page: p });
        setNotice({ id: Date.now(), message: card?.front ? `Flashcard created: “${card.front.slice(0, 80)}”.` : 'Flashcard created.', link: { to: '/practice?tab=flashcards', label: 'Review cards' } });
      } else if (action === 'clip') {
        const { noteId } = await readerApi.clip({ text, materialId: id, page: p });
        setNotice({ id: Date.now(), message: 'Clipped to your notes.', link: noteId ? { to: `/notes?id=${noteId}`, label: 'Open note' } : null });
      } else if (action === 'highlight') {
        const { highlight } = await materialsApi.addHighlight(id, { page: p, text, color: 'yellow' });
        highlights.setData(list => [...(list || []), highlight]);
        toast.success(`Highlighted on ${pageLabel.toLowerCase()} ${p}`);
      }
    } catch (err) {
      toast.error(aiMsg(err));
    } finally {
      setBusy(null);
    }
  }

  const onCitation = useCallback(c => {
    if (!c) return;
    if (Number(c.materialId) === id && c.page) jump(Number(c.page), c.snippet || '');
    else if (c.link) navigate(c.link, { state: { snippet: c.snippet } });
  }, [id, jump, navigate]);

  async function retryIngest() {
    try {
      const { material: m } = await materialsApi.reingest(id);
      setMat(s => ({ ...s, material: m || { ...s.material, ingestStatus: 'pending', ingestProgress: 0, ingestError: null } }));
      toast.info('Processing again…');
    } catch (err) {
      toast.error(err);
    }
  }

  // Escape closes the mobile sheet
  useEffect(() => {
    if (!sheetOpen) return undefined;
    const onKey = e => { if (e.key === 'Escape') setSheetOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheetOpen]);

  // ------------------------------------------------------------------ render
  if (mat.loading && !material) return <PageLoader label="Opening material…" />;
  if (mat.error && !material) {
    return mat.error.status === 404 ? (
      <EmptyState icon={FileQuestion} title="Material not found" description="It may have been deleted."
        action={<Link to="/materials" className="text-sm font-semibold text-[#3555F5] hover:underline">Back to materials</Link>} />
    ) : <ErrorState error={mat.error} onRetry={() => loadMaterial()} />;
  }

  const status = STATUS_META[material.ingestStatus] || STATUS_META.pending;
  const TypeIcon = meta.icon;

  let body;
  if (isPdf) {
    body = (
      <Suspense fallback={<PageLoader label="Loading PDF viewer…" />}>
        <PdfViewer ref={viewerRef} materialId={id} zoom={zoom} onScale={setScale} onLoaded={onPdfLoaded}
          onPageChange={onPageChange} marksByPage={marksByPage} onPassageEl={onPassageEl} />
      </Suspense>
    );
  } else if (processing) {
    body = (
      <Card className="p-6 space-y-3 max-w-xl mx-auto" role="status">
        <p className="font-semibold text-slate-800 dark:text-slate-100">Learnify is still reading this material…</p>
        <ProgressBar value={material.ingestProgress || 0} label="Processing progress" />
        <p className="text-xs text-slate-500">{material.ingestProgress || 0}% — this page updates by itself.</p>
      </Card>
    );
  } else if (material.ingestStatus === 'failed') {
    body = (
      <ErrorState error={new Error(`Processing failed: ${material.ingestError || 'unknown error'}`)} onRetry={retryIngest} className="max-w-xl mx-auto" />
    );
  } else if (content.error) {
    body = <ErrorState error={content.error} onRetry={loadContent} />;
  } else if (!sections) {
    body = <PageLoader label="Loading text…" />;
  } else if (!sections.length) {
    body = <EmptyState icon={FileQuestion} title="No readable text" description="Learnify could not extract any text from this material." />;
  } else {
    body = (
      <Card className="px-4 sm:px-8 py-2">
        <TextViewer ref={viewerRef} sections={sections} type={type} marksByPage={marksByPage}
          onPageChange={onPageChange} onPassageEl={onPassageEl} />
      </Card>
    );
  }

  const sidebar = (
    <ReaderSidebar tab={tab} onTab={setTab} material={material} concepts={mat.concepts} reading={reading} highlights={highlights}
      ask={ask} onJump={p => jump(p)} onDeleteHighlight={deleteHighlight} onCheckpoint={openCheckpoint} onCitation={onCitation}
      onClose={() => setSheetOpen(false)} pageLabel={pageLabel} />
  );

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="mb-4 space-y-2">
        <Link to="/materials" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#3555F5]">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden /> Materials
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
          <div className={cx('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', meta.cls)} aria-hidden>
            <TypeIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white break-words">{material.name}</h1>
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              <Badge>{meta.label}</Badge>
              {material.subjectName && <Badge tone="blue">{material.subjectName}</Badge>}
              {material.ingestStatus !== 'ready' && <Badge tone={status.tone}>{status.label}{processing ? ` ${material.ingestProgress || 0}%` : ''}</Badge>}
              {material.pageCount ? <span className="text-[11px] text-slate-400">{material.pageCount} {pageLabel.toLowerCase()}s</span> : null}
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {material.sourceUrl && (
              <a href={material.sourceUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100">
                <ExternalLink className="w-3.5 h-3.5" aria-hidden /> Open original
              </a>
            )}
            {material.hasFile && (
              <a href={materialsApi.fileUrl(id)} download
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100">
                <Download className="w-3.5 h-3.5" aria-hidden /> Download
              </a>
            )}
          </div>
        </div>
        {isPdf && material.ingestStatus === 'failed' && (
          <ErrorState error={new Error(`Learnify couldn't process this PDF (${material.ingestError || 'unknown error'}). You can still read it; AI features need processing.`)} onRetry={retryIngest} />
        )}
      </div>

      {/* Toolbar */}
      <div className="sticky top-16 z-20 mb-4 flex flex-wrap items-center gap-1.5 sm:gap-2 px-2 py-1.5 rounded-2xl bg-white/90 dark:bg-slate-900/90 backdrop-blur border border-slate-200/70 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-1" role="group" aria-label={`${pageLabel} navigation`}>
          <IconButton icon={ChevronLeft} label={`Previous ${pageLabel.toLowerCase()}`} onClick={() => step(-1)} disabled={!viewerReady} />
          <form onSubmit={submitPage} className="flex items-center gap-1 text-xs text-slate-500">
            <label htmlFor="reader-page" className="sr-only">Go to {pageLabel.toLowerCase()}</label>
            <input id="reader-page" type="number" inputMode="numeric" min={1} max={totalPages || undefined} value={pageInput}
              onChange={e => setPageInput(e.target.value)} onFocus={() => { pageInputFocused.current = true; }}
              onBlur={() => { pageInputFocused.current = false; setPageInput(String(current.page)); }}
              className="w-12 text-center bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg py-1 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#3555F5]/30" />
            <span aria-hidden>/ {totalPages || '–'}</span>
          </form>
          <IconButton icon={ChevronRight} label={`Next ${pageLabel.toLowerCase()}`} onClick={() => step(1)} disabled={!viewerReady} />
        </div>
        {isPdf && (
          <div className="flex items-center gap-0.5 border-l border-slate-200 dark:border-slate-700 pl-1.5" role="group" aria-label="Zoom">
            <IconButton icon={ZoomOut} label="Zoom out" onClick={() => setZoom(Math.max(0.4, Math.round((scale / 1.2) * 100) / 100))} />
            <span className="text-xs font-semibold text-slate-500 w-10 text-center tabular-nums" aria-live="polite">{Math.round(scale * 100)}%</span>
            <IconButton icon={ZoomIn} label="Zoom in" onClick={() => setZoom(Math.min(3, Math.round(scale * 1.2 * 100) / 100))} />
            <IconButton icon={Maximize2} label="Fit to width" onClick={() => setZoom('fit')} className={zoom === 'fit' ? 'text-[#3555F5]' : ''} />
          </div>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="secondary" icon={Brain} onClick={openCheckpoint} disabled={!ready}
            title={ready ? 'A quick question about this page' : 'Available once processing has finished'}>
            <span className="hidden sm:inline">Check my understanding</span><span className="sm:hidden">Check</span>
          </Button>
          <IconButton icon={PanelRight} label="Document panel" className="lg:hidden" onClick={() => setSheetOpen(true)} aria-expanded={sheetOpen} />
        </div>
      </div>

      {passage && (
        <div className="mb-4 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 p-3 flex items-start gap-2" role="note">
          <Quote className="w-4 h-4 text-[#3555F5] shrink-0 mt-0.5" aria-hidden />
          <div className="flex-1 min-w-0 text-sm">
            <p className="font-semibold text-slate-800 dark:text-slate-100">Cited passage · {pageLabel.toLowerCase()} {passage.page}</p>
            {passage.snippet
              ? <p className="text-slate-600 dark:text-slate-300 line-clamp-3 mt-0.5">“{passage.snippet}”</p>
              : <p className="text-slate-500 mt-0.5">The passage is on this {pageLabel.toLowerCase()}.</p>}
          </div>
          <button type="button" onClick={() => (passage.snippet ? jump(passage.page, passage.snippet) : jump(passage.page))}
            className="text-xs font-semibold text-[#3555F5] hover:underline shrink-0">Show</button>
          <IconButton icon={X} label="Dismiss cited passage" onClick={() => setPassage(null)} className="-my-1" />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="min-w-0">
          {videoId && (
            <div className="mb-4 rounded-3xl overflow-hidden bg-black aspect-video shadow-sm">
              <iframe className="w-full h-full" src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`}
                title={`Video: ${material.name}`} loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
            </div>
          )}
          <div ref={contentRef}>{body}</div>
          <SelectionToolbar containerRef={contentRef} onAction={onSelectionAction} busy={busy} />

          {(checkpoint || offer) && (
            <div className="sticky bottom-4 z-20 mt-4 max-w-2xl mx-auto">
              {checkpoint ? (
                <CheckpointCard key={checkpoint.key} materialId={id} page={checkpoint.page} onClose={() => setCheckpoint(null)} onCitation={onCitation} />
              ) : (
                <Card className="p-4 shadow-xl flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label="Checkpoint suggestion">
                  <Brain className="w-5 h-5 text-[#3555F5] shrink-0" aria-hidden />
                  <p className="text-sm text-slate-700 dark:text-slate-200 flex-1">You've read a few {pageLabel.toLowerCase()}s — want a quick question to check it stuck?</p>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={openCheckpoint}>Check my understanding</Button>
                    <Button size="sm" variant="ghost" onClick={dismissOffer}>Not now</Button>
                  </div>
                </Card>
              )}
            </div>
          )}
        </div>

        {/* Side panel: column on desktop, bottom sheet on mobile */}
        {sheetOpen && <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={() => setSheetOpen(false)} aria-hidden />}
        <aside aria-label="Document panel"
          className={cx('bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 shadow-sm',
            'lg:block lg:sticky lg:top-32 lg:inset-auto lg:z-auto lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto lg:rounded-3xl lg:shadow-sm',
            sheetOpen ? 'fixed inset-x-0 bottom-0 z-50 max-h-[78vh] overflow-y-auto rounded-t-3xl shadow-2xl' : 'hidden')}>
          {sidebar}
        </aside>
      </div>

      <ActionNotice notice={notice} onDismiss={dismissNotice} />
      <span className="sr-only" aria-live="polite">{busy ? 'Working…' : ''}</span>
    </div>
  );
}
