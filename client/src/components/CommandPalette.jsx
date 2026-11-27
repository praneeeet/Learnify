import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search, Bot, NotebookPen, Upload, FolderOpen, FileText, Lightbulb, Layers, Quote, CornerDownLeft, Loader2, AlertTriangle,
} from 'lucide-react';
import { search as searchApi, notes as notesApi, materials as materialsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from './Toast';
import { NAV_ITEMS } from './layout/Sidebar';
import { cx, masteryTone } from './ui';

const DEBOUNCE_MS = 220;
const MIN_QUERY = 2;
const UPLOAD_ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.markdown,.csv,.json,.html,.htm,.rtf,.tex,.py,.js,.ts,.java,.c,.cpp,.cs,.go,.rb,.sql,text/plain,text/markdown';

const enc = encodeURIComponent;
export const OPEN_PALETTE_EVENT = 'studyos:command-palette';

/** Open the palette from anywhere (the app shell listens for this event). */
export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
}

function Highlight({ text = '', query }) {
  const q = query.trim();
  if (!q || q.length < MIN_QUERY) return <>{text}</>;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts = [];
  let i = 0;
  for (let at = lower.indexOf(needle); at >= 0 && parts.length < 20; at = lower.indexOf(needle, i)) {
    if (at > i) parts.push(text.slice(i, at));
    parts.push(<mark key={at} className="bg-amber-100 text-inherit dark:bg-amber-500/30 rounded-sm">{text.slice(at, at + needle.length)}</mark>);
    i = at + needle.length;
  }
  parts.push(text.slice(i));
  return <>{parts}</>;
}

function passageLink(p) {
  if (p.link && p.link.startsWith('/')) return p.link;
  if (p.materialId) {
    const params = new URLSearchParams();
    if (p.page) params.set('page', p.page);
    if (p.chunkId) params.set('chunk', p.chunkId);
    const s = params.toString();
    return `/materials/${p.materialId}${s ? `?${s}` : ''}`;
  }
  if (p.noteId) return `/notes?id=${p.noteId}`;
  return null;
}

/**
 * Ctrl/Cmd+K palette: searches materials, notes, concepts, flashcards and passages (GET /search),
 * plus quick actions and page navigation. Fully keyboard driven.
 */
export default function CommandPalette({ open, onClose }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { applyXp } = useAuth();
  const listId = useId();
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const seq = useRef(0);
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(null);

  // Reset + focus when opened; restore focus and scrolling when closed
  useEffect(() => {
    if (!open) return undefined;
    const prevFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setQ(''); setResults(null); setError(null); setActive(0); setLoading(false);
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  // Debounced search
  useEffect(() => {
    if (!open) return undefined;
    const query = q.trim();
    if (query.length < MIN_QUERY) {
      seq.current++;
      setResults(null); setLoading(false); setError(null);
      return undefined;
    }
    setLoading(true);
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const res = await searchApi(query);
        if (id === seq.current) { setResults(res || {}); setError(null); }
      } catch (err) {
        if (id === seq.current) setError(err);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, open]);

  const go = useCallback(path => {
    onClose();
    navigate(path);
  }, [navigate, onClose]);

  const createNote = useCallback(async () => {
    const title = q.trim() || 'Untitled note';
    setBusy('new-note');
    try {
      const res = await notesApi.create({ title });
      applyXp(res?.xp);
      go(`/notes?id=${res.note.id}`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  }, [q, applyXp, go, toast]);

  const onFile = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('upload');
    try {
      const res = await materialsApi.upload(file);
      toast.success(`Uploaded “${res?.material?.name || file.name}”. It's being processed in the background.`);
      go('/materials');
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
    }
  };

  const sections = useMemo(() => {
    const query = q.trim();
    const out = [];
    if (results) {
      const r = results;
      if (r.materials?.length) out.push({ id: 'materials', label: 'Materials', items: r.materials.map(m => ({
        id: `m-${m.id}`, icon: FolderOpen, title: m.name, meta: [m.type, m.subjectName].filter(Boolean).join(' · '),
        run: () => go(`/materials/${m.id}`),
      })) });
      if (r.passages?.length) out.push({ id: 'passages', label: 'Passages', items: r.passages.map((p, i) => ({
        id: `p-${p.chunkId ?? i}`, icon: Quote, title: p.label || 'Passage', meta: p.page ? `Page ${p.page}` : '', snippet: p.snippet,
        run: () => { const to = passageLink(p); if (to) go(to); },
      })) });
      if (r.notes?.length) out.push({ id: 'notes', label: 'Notes', items: r.notes.map(n => ({
        id: `n-${n.id}`, icon: FileText, title: n.title || 'Untitled note', meta: n.subjectName || '', snippet: n.preview,
        run: () => go(`/notes?id=${n.id}`),
      })) });
      if (r.concepts?.length) out.push({ id: 'concepts', label: 'Concepts', items: r.concepts.map(c => ({
        id: `c-${c.id}`, icon: Lightbulb, title: c.label, meta: c.subjectName || '',
        badge: typeof c.mastery === 'number' ? masteryTone(c.mastery, c.evidenceCount ?? 1) : null,
        run: () => go(`/graph?concept=${c.id}`),
      })) });
      if (r.flashcards?.length) out.push({ id: 'flashcards', label: 'Flashcards', items: r.flashcards.map(f => ({
        id: `f-${f.id}`, icon: Layers, title: f.front, meta: f.conceptLabel || f.subjectName || '',
        run: () => go(`/practice?tab=flashcards${f.conceptId ? `&concept=${f.conceptId}` : ''}`),
      })) });
    }

    const actions = [];
    if (query) actions.push({ id: 'ask', icon: Bot, title: `Ask the tutor: “${query}”`, run: () => go(`/chat?q=${enc(query)}`) });
    actions.push({ id: 'new-note', icon: NotebookPen, title: query ? `New note “${query}”` : 'New note', run: createNote });
    actions.push({ id: 'upload', icon: Upload, title: 'Upload material', meta: 'PDF, DOCX, PPTX, text', run: () => fileRef.current?.click() });
    out.push({ id: 'actions', label: 'Quick actions', items: actions });

    const lower = query.toLowerCase();
    const pages = NAV_ITEMS.filter(n => !query || n.name.toLowerCase().includes(lower) || n.path.includes(lower));
    if (pages.length) out.push({ id: 'pages', label: 'Go to', items: pages.map(n => ({
      id: `go-${n.path}`, icon: n.icon, title: n.name, run: () => go(n.path),
    })) });
    return out;
  }, [results, q, go, createNote]);

  const flat = useMemo(() => sections.flatMap(s => s.items), [sections]);
  useEffect(() => { setActive(0); }, [results, q]);

  const activeItem = flat[Math.min(active, flat.length - 1)];
  const optionId = item => `${listId}-${item.id}`;

  useEffect(() => {
    if (!activeItem) return;
    document.getElementById(optionId(activeItem))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeItem?.id]);

  const run = item => {
    if (!item || busy) return;
    item.run();
  };

  const onKeyDown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % Math.max(1, flat.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + flat.length) % Math.max(1, flat.length)); }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); setActive(0); }
    else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); setActive(flat.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); run(activeItem); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'Tab') { e.preventDefault(); } // keep focus in the palette; arrows move the selection
  };

  if (!open) return null;

  const query = q.trim();
  const noResults = results && !loading && !['materials', 'notes', 'concepts', 'flashcards', 'passages'].some(k => results[k]?.length);

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/50 backdrop-blur-sm flex items-start justify-center px-3 pt-[8vh] sm:pt-[12vh]"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Search and commands"
        className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-800 overflow-hidden flex flex-col max-h-[80vh] animate-pop-in">
        <div className="flex items-center gap-3 px-4 border-b border-slate-100 dark:border-slate-800">
          {loading ? <Loader2 className="w-4 h-4 animate-spin text-[#3555F5] shrink-0" aria-hidden /> : <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />}
          <input ref={inputRef} value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKeyDown}
            role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={activeItem ? optionId(activeItem) : undefined} aria-label="Search Learnify"
            placeholder="Search materials, notes, concepts… or type a question"
            className="flex-1 min-w-0 bg-transparent py-4 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none" />
          <kbd className="hidden sm:inline-block text-[10px] font-semibold text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-0.5">Esc</kbd>
        </div>

        <div id={listId} role="listbox" aria-label="Results" className="flex-1 overflow-y-auto py-2">
          {error && (
            <div className="mx-3 mb-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2" role="alert">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden /> Search failed: {error.message}
            </div>
          )}
          {noResults && (
            <p className="px-5 py-3 text-xs text-slate-400">No matches for “{query}” in your materials, notes, concepts or flashcards.</p>
          )}
          {query.length > 0 && query.length < MIN_QUERY && (
            <p className="px-5 py-2 text-xs text-slate-400">Type at least {MIN_QUERY} characters to search.</p>
          )}

          {sections.map(section => (
            <div key={section.id} role="group" aria-labelledby={`${listId}-${section.id}`} className="mb-1">
              <p id={`${listId}-${section.id}`} className="px-5 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                {section.label}
              </p>
              {section.items.map(item => {
                const selected = activeItem?.id === item.id;
                const isBusy = busy === item.id;
                return (
                  <div key={item.id} id={optionId(item)} role="option" aria-selected={selected}
                    onMouseMove={() => { const i = flat.indexOf(item); if (i !== active) setActive(i); }}
                    onClick={() => run(item)}
                    className={cx('mx-2 px-3 py-2 rounded-xl flex items-start gap-3 cursor-pointer',
                      selected ? 'bg-[#EEF2FF] dark:bg-[#3555F5]/15' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60')}>
                    <span className={cx('w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                      selected ? 'bg-white text-[#3555F5] dark:bg-slate-900 dark:text-[#8EA2FF]' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400')}>
                      {isBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <item.icon className="w-4 h-4" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={cx('text-sm truncate', selected ? 'font-semibold text-slate-900 dark:text-white' : 'font-medium text-slate-700 dark:text-slate-200')}>
                          <Highlight text={item.title} query={q} />
                        </span>
                        {item.badge && (
                          <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{ color: item.badge.color, backgroundColor: `${item.badge.color}1A` }}>
                            {item.badge.label}
                          </span>
                        )}
                      </span>
                      {item.meta && <span className="block text-[11px] text-slate-400 truncate">{item.meta}</span>}
                      {item.snippet && (
                        <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                          <Highlight text={item.snippet} query={q} />
                        </span>
                      )}
                    </span>
                    {selected && <CornerDownLeft className="w-3.5 h-3.5 text-slate-400 mt-2 shrink-0" aria-hidden />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="hidden sm:flex items-center gap-4 px-4 py-2.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
          <span><kbd className="font-semibold">↑↓</kbd> to move</span>
          <span><kbd className="font-semibold">Enter</kbd> to open</span>
          <span><kbd className="font-semibold">Esc</kbd> to close</span>
        </div>
        <input ref={fileRef} type="file" accept={UPLOAD_ACCEPT} className="hidden" onChange={onFile} tabIndex={-1} aria-hidden />
      </div>
    </div>
  );
}
